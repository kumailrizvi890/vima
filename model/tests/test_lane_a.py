"""Lane A tests: engine routes, manifest, training math, serve spec, judge.
Stdlib unittest, no GPU, no network. Run:
  python3 -m unittest discover -s model/tests -v
"""
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
MODEL = os.path.dirname(HERE)
ROOT = os.path.dirname(MODEL)
sys.path.insert(0, MODEL)

import vima_common as vc  # noqa: E402


class TestEngineRoutes(unittest.TestCase):
    def test_car_beats_landscape_words(self):
        # Snow and street must not send a car leg to Hunyuan first.
        r = vc.classify_route("porsche in snow on a street at night")
        self.assertEqual(r["task"], "car")
        self.assertEqual(r["order"][0], "wan")
        self.assertLess(r["order"].index("wan"), r["order"].index("hunyuan"))

    def test_landscape_and_product_go_hunyuan(self):
        self.assertEqual(vc.classify_route("mountain sunset aerial")["order"][0],
                         "hunyuan")
        self.assertEqual(vc.classify_route("perfume bottle product shot")["task"],
                         "product")

    def test_long_take_and_draft_overrides(self):
        r = vc.classify_route("walk through the city", duration=3)
        self.assertEqual(r["order"][0], "framepack")
        r = vc.classify_route("quick draft preview of a cat")
        self.assertEqual(r["order"][:2], ["ltxi2v", "ltx"])

    def test_chain_own_first_paid_never(self):
        c = vc.build_chain("rainy street", vima1_endpoint=True,
                           pollinations_key=True)
        self.assertEqual(c["chain"][:2], ["vima1", "pollinations"])
        self.assertEqual(c["chain"][-2:], ["flow", "ondevice"])
        self.assertNotIn("openrouter", c["chain"])
        self.assertNotIn("modal", c["chain"])
        self.assertNotIn("kaggle", c["chain"])

    def test_pollinations_skipped_for_gated_shots(self):
        c = vc.build_chain("car leg", pollinations_key=True, reference_gate=True)
        self.assertNotIn("pollinations", c["chain"])
        c = vc.build_chain("car leg", pollinations_key=True, chain_from_prev=True)
        self.assertNotIn("pollinations", c["chain"])

    def test_circuit_open_spaces_skipped(self):
        c = vc.build_chain("mountain sunset", circuit_open_ids=["hunyuan"])
        self.assertNotIn("hunyuan", c["chain"])

    def test_quota_error_stops_hf_chain(self):
        self.assertEqual(vc.next_action("wan", "GPU quota/rejected the job"),
                         "stop_chain_flow_handoff")
        self.assertEqual(vc.next_action("wan", "upload failed (500)"), "next")
        self.assertEqual(vc.next_action("vima1", "quota"), "next")

    def test_circuit_breaker_opens_after_two_fails(self):
        state = vc.gateway_record({}, "wan", False, now_ms=0)
        self.assertEqual(state["wan"]["open_until"], 0)
        state = vc.gateway_record(state, "wan", False, now_ms=1000)
        self.assertEqual(state["wan"]["open_until"], 1000 + 30 * 60 * 1000)
        state = vc.gateway_record(state, "wan", True, now_ms=2000)
        self.assertEqual(state["wan"]["fails"], 0)
        self.assertEqual(state["wan"]["calls"], 3)
        self.assertEqual(state["wan"]["quota_used"], 180)

    def test_every_engine_documented_and_no_card_in_free_chain(self):
        with open(os.path.join(MODEL, "ENGINE_ROUTES.md")) as f:
            doc = f.read()
        for e in vc.ENGINES:
            self.assertIn(e["id"], doc, f"{e['id']} missing from ENGINE_ROUTES.md")
        for eid in vc.HF_ORDER_DEFAULT + ["vima1", "pollinations", "flow"]:
            self.assertFalse(vc.ENGINE_BY_ID[eid]["card"], eid)


class TestManifest(unittest.TestCase):
    def test_repo_manifest_smoke_ready_not_full(self):
        rows, errors = vc.load_manifest(
            os.path.join(MODEL, "data", "manifest.jsonl"))
        self.assertEqual(errors, [])
        report = vc.validate_manifest(rows, root=ROOT)
        self.assertEqual(report["errors"], [])
        ready = report["readiness"]
        self.assertEqual(ready["trainable"], 15)
        self.assertEqual(ready["gold"], 0)
        self.assertEqual(ready["video_pairs"], 0)
        self.assertTrue(ready["smoke_ready"])
        self.assertFalse(ready["full_v0_ready"])
        self.assertEqual(report["tiers"]["teacher"], 24)

    def test_missing_file_and_gold_without_judge_fail(self):
        rows = [{"id": "x", "prompt": "a long enough prompt here",
                 "tier": "gold", "kind": "video", "category": "life",
                 "path": "nope/missing.mp4", "judge": None}]
        report = vc.validate_manifest(rows, root=ROOT)
        self.assertTrue(any("not found" in e for e in report["errors"]))
        self.assertTrue(any("judge" in e for e in report["errors"]))
        self.assertFalse(report["readiness"]["smoke_ready"])

    def test_risky_and_trigger_prompts_fail(self):
        self.assertTrue(vc.prompt_problems("car with license plate letters"))
        self.assertTrue(vc.prompt_problems("vima style, rainy street scene"))
        self.assertTrue(vc.prompt_problems("short"))
        self.assertEqual(vc.prompt_problems("rainy Seattle street, dolly in"), [])


class TestTrainingMath(unittest.TestCase):
    def test_shifted_timestep_endpoints_and_bias(self):
        self.assertEqual(vc.shifted_timestep(0.0), 0.0)
        self.assertGreater(vc.shifted_timestep(0.5, shift=3.0), 0.5)
        self.assertLess(vc.shifted_timestep(0.999), 1.0)
        vals = [vc.shifted_timestep(u / 10) for u in range(10)]
        self.assertEqual(vals, sorted(vals))

    def test_lr_warmup_then_decay(self):
        self.assertLess(vc.lr_at(0, 100, 1e-4), 1e-4)
        self.assertAlmostEqual(vc.lr_at(4, 100, 1e-4), 1e-4)
        self.assertLess(vc.lr_at(99, 100, 1e-4), 0.2e-4)
        self.assertGreater(vc.lr_at(99, 100, 1e-4), 0)

    def test_gold_sampled_double(self):
        rows = [{"tier": "gold"}, {"tier": "silver"}]
        self.assertEqual(vc.sample_weights(rows), [2.0, 1.0])


class TestServeSpec(unittest.TestCase):
    def test_app_body_maps_to_wan_call(self):
        spec = vc.serve_spec({"prompt": "rainy street", "duration": 3,
                              "aspect": "9:16"})
        self.assertEqual((spec["width"], spec["height"]), (480, 832))
        self.assertEqual(spec["num_frames"] % 4, 1)
        self.assertTrue(spec["prompt"].startswith("vima style, "))
        self.assertIn("watermark", spec["negative_prompt"])

    def test_clamps_and_bad_input(self):
        spec = vc.serve_spec({"prompt": "x" * 10, "duration": 99,
                              "aspect": "bogus", "seed": "nope", "steps": 999})
        self.assertEqual(spec["duration"], 5.0)
        self.assertEqual(spec["aspect"], "9:16")
        self.assertEqual(spec["seed"], 42)
        self.assertEqual(spec["num_inference_steps"], 50)
        with self.assertRaises(ValueError):
            vc.serve_spec({"prompt": "  "})
        with self.assertRaises(ValueError):
            vc.serve_spec({"prompt": "x" * 2001})

    def test_weights_gate(self):
        self.assertIsNotNone(vc.weights_problem(""))
        self.assertIsNotNone(vc.weights_problem("/nope/missing"))
        with tempfile.TemporaryDirectory() as d:
            self.assertIsNotNone(vc.weights_problem(d))
            open(os.path.join(d, "pytorch_lora_weights.safetensors"), "w").close()
            self.assertIsNone(vc.weights_problem(d))


class TestJudgeAndPan(unittest.TestCase):
    def test_frame_stats_black_vs_moving(self):
        from PIL import Image
        import judge_compare as jc
        black = [Image.new("RGB", (64, 64), (0, 0, 0)) for _ in range(4)]
        stats = jc.frame_stats(black)
        self.assertEqual(stats["luma"], 0.0)
        self.assertEqual(stats["frozen_share"], 1.0)
        moving = [Image.new("RGB", (64, 64), (i * 40, 100, 100))
                  for i in range(4)]
        stats = jc.frame_stats(moving)
        self.assertGreater(stats["motion"], 5)
        self.assertGreater(stats["luma"], 8)

    def test_cropped_car_caps_only_on_car_prompts(self):
        # Jan 2 compare: cropped one-taillight close-ups could win the
        # LoRA verdict because this judge had no crop term. Dark mass
        # pinned to the left edge band every frame must cap on a car
        # prompt, stay scene on a non-car prompt, and a centered car
        # with margin must not cap.
        from PIL import Image, ImageDraw
        import judge_compare as jc
        import random
        rng = random.Random(5)
        speck = [(rng.randrange(64), rng.randrange(64),
                  rng.randrange(90, 255)) for _ in range(300)]

        def clip(x0):
            out = []
            for i in range(6):
                im = Image.new("RGB", (64, 64), (70, 75, 90))
                d = ImageDraw.Draw(im)
                for x, y, c in speck:
                    d.point((x, y), fill=(c, c, c))
                d.rectangle([x0, 26, x0 + 34, 46], fill=(8, 8, 10))
                d.rectangle([x0 + 4 + i, 40, x0 + 12 + i, 44],
                            fill=(200, 30, 30))
                out.append(im)
            return jc.frame_stats(out)

        cropped, whole = clip(0), clip(15)
        car = "one matte black sports sedan, both red taillights"
        self.assertEqual(jc.crop_problem(cropped, car),
                         "car cropped at frame edge")
        self.assertLessEqual(jc.clip_score(cropped, car), 25.0)
        self.assertIsNone(jc.crop_problem(cropped, "Seattle skyline"))
        self.assertIsNone(jc.crop_problem(whole, car))

    def test_morph_chaos_loses_to_clean_motion(self):
        # Raw motion crowned morphing clips. Composite must not.
        from PIL import Image, ImageDraw
        import judge_compare as jc
        clean = []
        # Static textured background: a uniform bg plus translating
        # subject IS a global transform, which the stills gate rightly
        # flags; real footage has texture the subject moves against.
        import random
        rng = random.Random(3)
        speck = [(rng.randrange(64), rng.randrange(64), rng.randrange(80, 255))
                 for _ in range(400)]
        for i in range(6):
            im = Image.new("RGB", (64, 64), (40, 40, 60))
            d = ImageDraw.Draw(im)
            for x, y, c in speck:
                d.point((x, y), fill=(c, c, c))
            d.rectangle([8 + i * 3, 30, 40 + i * 3, 48], fill=(180, 30, 30))
            d.rectangle([8 + i * 3, 24, 34 + i * 3, 32], fill=(20, 20, 20))
            clean.append(im)
        chaos = [Image.new("RGB", (64, 64), (255, 255, 255) if i % 2
                           else (10, 10, 10)) for i in range(6)]
        cs, ks = jc.frame_stats(clean), jc.frame_stats(chaos)
        self.assertGreater(ks["motion"], cs["motion"])
        self.assertGreater(jc.clip_score(cs), jc.clip_score(ks))
        washed = jc.frame_stats([Image.new("RGB", (64, 64), (252, 252, 252))
                                 for _ in range(4)])
        self.assertEqual(jc.clip_score(washed), 0.0)

    def test_exposure_collapse_loses_to_clean(self):
        # v12 pattern: readable first frame, dies to near black, mean
        # luma passes and the dying reads as motion. Must reroll-lose.
        from PIL import Image, ImageDraw
        import judge_compare as jc

        def clip(levels):
            out = []
            for i, lv in enumerate(levels):
                im = Image.new("RGB", (64, 64), (lv, lv, lv + 10))
                d = ImageDraw.Draw(im)
                # Sky band + dark ground: real scenes carry contrast
                # (winners std 21+), a flat synthetic now caps at 25.
                d.rectangle([0, 0, 63, 14],
                            fill=(min(255, lv * 2), min(255, lv * 2 + 10), min(255, lv * 2 + 40)))
                d.rectangle([0, 50, 63, 63], fill=(10, 10, 14))
                # Moving textured blocks at mixed velocities: flat
                # shapes alone are a layered still (tile_ratio_local
                # 0.033) and per-frame speckle is now noise-overlay
                # (denoised tile gate), so real moving texture keeps
                # this test about collapse. Brightness scales with
                # level so the collapsed clip's texture dies too.
                import random
                rng = random.Random(7)
                for _ in range(120):
                    x, y = rng.randrange(50), rng.randrange(50)
                    s = rng.choice([4, 6, 9])
                    v = int(rng.randrange(40, 220) * lv / 60)
                    vx = rng.choice([-3, -2, -1, 1, 2, 3])
                    vy = rng.choice([-2, -1, 0, 1, 2])
                    d.rectangle([x + vx * i, y + vy * i,
                                 x + vx * i + s, y + vy * i + s],
                                fill=(v, v, v))
                d.rectangle([8 + i * 3, 30, 40 + i * 3, 48],
                            fill=(min(255, lv * 3),) * 3)
                out.append(im)
            return out
        collapsed = jc.frame_stats(clip([90, 85, 60, 30, 12, 8]))
        clean = jc.frame_stats(clip([60, 62, 58, 61, 59, 60]))
        self.assertLess(collapsed["collapse_ratio"], 0.55)
        self.assertLess(collapsed["late_luma"], 45)
        self.assertGreater(clean["collapse_ratio"], 0.55)
        self.assertLess(jc.clip_score(collapsed), jc.clip_score(clean))
        self.assertLessEqual(jc.clip_score(collapsed), 25.0)

    def test_color_cast_prompt_relative(self):
        # Judge was grayscale-blind: v10full warm 30.1 / VACE blue 35-41
        # scored like neutral. Cast caps at app thresholds, but a prompt
        # that asks for warm/blue earns a higher ceiling.
        from PIL import Image, ImageDraw
        import judge_compare as jc

        def clip(base):
            out = []
            for i in range(6):
                im = Image.new("RGB", (64, 64), base)
                d = ImageDraw.Draw(im)
                for x in range(0, 64, 8):
                    d.rectangle([x, 0, x + 3, 63],
                                fill=tuple(min(255, c + 70) for c in base))
                d.rectangle([8 + i * 3, 30, 28 + i * 3, 38], fill=(180, 30, 30))
                out.append(im)
            return jc.frame_stats(out)

        night = "matte black sports sedan wet night street handheld"
        neutral = clip((50, 55, 70))
        warm = clip((92, 70, 65))  # warm excess ~30, v10full leg1
        blue = clip((40, 58, 95))  # blue excess ~35, VACE v2
        self.assertGreater(warm["warm_excess"], 18)
        self.assertGreater(blue["blue_excess"], 26)
        self.assertIsNone(jc.cast_problem(neutral, night))
        self.assertEqual(jc.cast_problem(warm, night), "warm cast")
        self.assertEqual(jc.cast_problem(blue, night), "blue cast")
        # Synthetic motion is 0.5, under the handheld floor; set a
        # real handheld motion so these asserts isolate the cast cap.
        neutral = dict(neutral, motion=15.0, tile_ratio=0.65, flicker=20.0,
                       tile_ratio_norm=0.65, cv_range=0.3, edge_align=0.35,
                       edge_cv=0.9, delta_corr_aligned=0.0,
                       pc1_share_aligned=0.5, pc12_share_aligned=0.7,
                       pc1234_share_aligned=0.85)
        warm = dict(warm, motion=15.0, tile_ratio=0.65, flicker=20.0,
                       tile_ratio_norm=0.65, cv_range=0.3, edge_align=0.35,
                       edge_cv=0.9, delta_corr_aligned=0.0,
                       pc1_share_aligned=0.5, pc12_share_aligned=0.7,
                       pc1234_share_aligned=0.85)
        blue = dict(blue, motion=15.0, tile_ratio=0.65, flicker=20.0,
                       tile_ratio_norm=0.65, cv_range=0.3, edge_align=0.35,
                       edge_cv=0.9, delta_corr_aligned=0.0,
                       pc1_share_aligned=0.5, pc12_share_aligned=0.7,
                       pc1234_share_aligned=0.85)
        self.assertLessEqual(jc.clip_score(warm, night), 25.0)
        self.assertLessEqual(jc.clip_score(blue, night), 25.0)
        self.assertGreater(jc.clip_score(neutral, night),
                           jc.clip_score(warm, night))
        # Same pixels, prompt asked for it: no cap.
        self.assertIsNone(jc.cast_problem(warm, "golden sunset desert road"))
        self.assertIsNone(jc.cast_problem(blue, "neon blue underwater city"))
        self.assertGreater(jc.clip_score(warm, "golden sunset desert road"), 25.0)

    def test_nan_loss_aborts(self):
        import train_vima1_lora as tr
        self.assertEqual(tr.finite_or_abort(1.5, 3), 1.5)
        with self.assertRaises(SystemExit):
            tr.finite_or_abort(float("nan"), 3)
        with self.assertRaises(SystemExit):
            tr.finite_or_abort(float("inf"), 3)

    def test_zero_grad_norm_aborts(self):
        # Frozen base + checkpointing can starve LoRA of grads; the
        # smoke must abort on step 0, not save random init weights.
        import train_vima1_lora as tr
        self.assertEqual(tr.grad_norm_or_abort(0.42, 0), 0.42)
        for bad in (0.0, float("nan"), float("inf")):
            with self.assertRaises(SystemExit):
                tr.grad_norm_or_abort(bad, 0)

    def test_pan_frames_move_and_size(self):
        from PIL import Image
        import train_vima1_lora as tr
        img = Image.open(os.path.join(ROOT, "public/hero/seattle.jpg"))
        frames = tr.pan_frames(img.convert("RGB"))
        self.assertEqual(len(frames), vc.TRAIN_FRAMES)
        self.assertEqual(frames[0].size, (vc.TRAIN_W, vc.TRAIN_H))
        self.assertNotEqual(list(frames[0].getdata()),
                            list(frames[-1].getdata()))

    def test_flat_mush_loses_and_real_handheld_not_chaos(self):
        # Real calibration Dec 31: failed v12 leg1 std 6.9 scored 70,
        # beating Porsche winner edit 46, and winner motion at fps=3
        # sampling is 25-39, past the old 14 chaos ceiling.
        from PIL import Image, ImageDraw
        import judge_compare as jc

        def clip(flat):
            out = []
            for i in range(6):
                im = Image.new("RGB", (64, 64), (30, 32, 40))
                d = ImageDraw.Draw(im)
                if flat:  # mush: subject barely above background
                    d.rectangle([8 + i * 3, 30, 40 + i * 3, 48],
                                fill=(38, 40, 48))
                else:
                    # Static texture so subject motion is not a global
                    # transform (stills gate, see morph test).
                    import random
                    rng = random.Random(3)
                    for _ in range(400):
                        x, y = rng.randrange(64), rng.randrange(64)
                        c = rng.randrange(80, 255)
                        d.point((x, y), fill=(c, c, c))
                    d.rectangle([8 + i * 3, 30, 40 + i * 3, 48],
                                fill=(190, 30, 30))
                    d.rectangle([0, 0, 63, 12], fill=(120, 140, 180))
                out.append(im)
            return jc.frame_stats(out)

        mush, clean = clip(True), clip(False)
        self.assertLess(mush["contrast_std"], 12.0)
        self.assertGreater(clean["contrast_std"], 12.0)
        self.assertLessEqual(jc.clip_score(mush), 25.0)
        self.assertGreater(jc.clip_score(clean), jc.clip_score(mush))
        # Porsche bar motion 25.3 keeps full motion points, noise does not.
        bar = dict(clean, motion=25.3, luma=90.0, frozen_share=0.0,
                   flicker=20.0, collapse_ratio=0.9, late_luma=80.0,
                   warm_excess=3.0, blue_excess=1.0, edge_align=0.275,
                   edge_cv=0.913, pc1234_share_aligned=0.85)
        noise = dict(bar, motion=245.0)
        self.assertGreater(jc.clip_score(bar), jc.clip_score(noise) + 20)

    def test_animated_still_cannot_beat_real_clip(self):
        # Dec 31: python judge had no stills gate (app judge does). A
        # pan over the Porsche cover scored 90.1, above the Porsche
        # snow bar 81.3; a zoom still scored 68.3. Thirds-median
        # similarity ratio: stills 0.07/0.29, real takes 0.62+.
        import random
        from PIL import Image, ImageDraw
        import judge_compare as jc
        rng = random.Random(7)
        big = Image.new("RGB", (128, 128), (40, 45, 55))
        d = ImageDraw.Draw(big)
        for _ in range(300):
            x, y = rng.randrange(120), rng.randrange(120)
            c = (rng.randrange(256), rng.randrange(256), rng.randrange(256))
            d.rectangle([x, y, x + rng.randrange(3, 14), y + rng.randrange(3, 14)],
                        fill=c)
        pan = [big.crop((i * 4, 16, i * 4 + 64, 80)) for i in range(9)]
        stats = jc.frame_stats(pan)
        self.assertIsNotNone(stats["stills_ratio"])
        self.assertLess(stats["stills_ratio"], 0.45)
        self.assertLessEqual(jc.clip_score(stats), 25.0)
        real = dict(stats, stills_ratio=0.8, tile_ratio=0.65, flicker=20.0,
                    tile_ratio_norm=0.65, cv_range=0.3, edge_align=0.35,
                       edge_cv=0.9)
        self.assertGreater(jc.clip_score(real), 25.0)

    def test_perspective_warp_still_cannot_evade_stills_gate(self):
        # Dec 31: similarity-only alignment was evaded by perspective
        # and anisotropic warps of one still (ratio 0.90/0.88, above
        # real winners, 58-69 pts). Affine+perspective refinement:
        # warp stills 0.22-0.33, real winners 0.55+, cap stays 0.45.
        import random
        from PIL import Image, ImageDraw
        import judge_compare as jc
        rng = random.Random(11)
        big = Image.new("RGB", (96, 96), (40, 45, 55))
        d = ImageDraw.Draw(big)
        for _ in range(300):
            x, y = rng.randrange(88), rng.randrange(88)
            c = (rng.randrange(256), rng.randrange(256), rng.randrange(256))
            d.rectangle([x, y, x + rng.randrange(3, 12), y + rng.randrange(3, 12)],
                        fill=c)
        frames = []
        for i in range(9):
            t = i / 8
            # PIL perspective coeffs: x'=(a x+b y+c)/(g x+h y+1) etc.
            coeffs = (1 - 0.25 * t, 0.06 * t, 8 * t,
                      0.0, 1 + 0.1 * t, -4 * t,
                      0.004 * t, 0.0)
            frames.append(big.transform((64, 64), Image.PERSPECTIVE,
                                        coeffs, Image.BILINEAR))
        stats = jc.frame_stats(frames)
        self.assertIsNotNone(stats["stills_ratio"])
        self.assertLess(stats["stills_ratio"], 0.45)
        self.assertLessEqual(jc.clip_score(stats), 25.0)

    def test_parallax_still_cannot_win_handheld_prompt(self):
        # Dec 31: layered depth-parallax still (foreground/background
        # warp at different rates) evades the global warp gate, ratio
        # 0.57-0.76 above the Porsche bar 0.548; extreme variant
        # scored 86.0 above the bar 81.3 at motion 6.5. Real handheld
        # winners measure motion 9.0-38.7, so handheld prompts floor
        # at 7.5 (app near-static parity) and motion points saturate
        # at 12, not 6. Slow prompts keep no floor.
        import judge_compare as jc
        fake = {"motion": 6.548, "luma": 169.95, "frozen_share": 0.0,
                "sharpness": 6.539, "flicker": 2.11, "late_luma": 169.69,
                "collapse_ratio": 0.991, "contrast_std": 32.04,
                "blue_excess": 0.27, "warm_excess": 6.59,
                "stills_ratio": 0.566}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        self.assertGreater(jc.clip_score(fake, "slow dolly in"), 25.0)
        winner = dict(fake, motion=9.0)  # stealth GT-R, slowest winner
        self.assertGreater(jc.clip_score(winner, handheld), 25.0)
        bar = dict(fake, motion=29.9, stills_ratio=0.548)
        self.assertGreater(jc.clip_score(bar, handheld),
                           jc.clip_score(fake, handheld) + 40)

    def test_shaken_parallax_still_cannot_beat_porsche_bar(self):
        # Dec 31: parallax + hard handheld shake pushed motion to
        # 10.8, past the 7.5 floor, and scored 82.19 above the
        # Porsche bar 81.3. Tiles align locally (tile_ratio 0.44,
        # stills 0.37-0.53, winners 0.62+) and mean luma never
        # moves (flicker 2.3, real takes >= 11.9); both together cap.
        import judge_compare as jc
        fake = {"motion": 10.795, "luma": 169.88, "frozen_share": 0.0,
                "sharpness": 6.636, "flicker": 2.3, "late_luma": 169.73,
                "collapse_ratio": 0.991, "contrast_std": 31.64,
                "blue_excess": 0.27, "warm_excess": 6.69,
                "stills_ratio": 0.523, "tile_ratio": 0.441}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        # Either signal alone is a real take: smooth v17 tile 0.508
        # flicker 11.9, and a steady-exposure winner tile 0.622.
        self.assertGreater(jc.clip_score(dict(fake, flicker=11.9),
                                         handheld), 25.0)
        self.assertGreater(jc.clip_score(dict(fake, tile_ratio=0.622),
                                         handheld), 25.0)

    def test_exposure_drift_still_cannot_evade_layered_gate(self):
        # Dec 31: sinusoidal gain/offset drift on the shaken
        # parallax still raised raw tile_ratio to 0.65-0.77 and
        # flicker to 29-66, scoring 74.6-79.9 near the Porsche bar
        # 81.3. Z-scored tile_ratio_norm stays 0.385-0.422 (winners
        # 0.617+, rejected real 0.524+) and cv_range 0.026-0.040
        # (real >= 0.197), so normalized structure caps it.
        import judge_compare as jc
        fake = {"motion": 11.689, "luma": 170.0, "frozen_share": 0.0,
                "sharpness": 6.6, "flicker": 33.95, "late_luma": 170.0,
                "collapse_ratio": 1.0, "contrast_std": 32.34,
                "blue_excess": 0.27, "warm_excess": 6.69,
                "stills_ratio": 0.716, "tile_ratio": 0.686,
                "tile_ratio_norm": 0.397, "cv_range": 0.03}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        # Smooth real v17: tile_ratio_norm 0.524 but cv_range 0.263,
        # histogram shape actually moves, so it stays uncapped.
        v17 = dict(fake, tile_ratio_norm=0.524, cv_range=0.263,
                   flicker=11.9)
        self.assertGreater(jc.clip_score(v17, handheld), 25.0)
        # Weakest winner structure (sightings 0.617) stays uncapped
        # even with a frozen histogram shape.
        winner = dict(fake, tile_ratio_norm=0.617, cv_range=0.03)
        self.assertGreater(jc.clip_score(winner, handheld), 25.0)

    def test_spatial_gain_still_cannot_evade_layered_gate(self):
        # Dec 31: spatially varying gain on the shaken parallax
        # still evaded z-scored frames. Gradient sweep scored 86.1
        # and opposite-gain halves 87.0, above the Porsche bar 81.3,
        # at tile_ratio_norm 0.644/0.760. Locally normalized
        # tile_ratio_local measures fakes 0.36-0.61 vs winners
        # 0.70-0.76 and rejected real 0.71-0.72.
        import judge_compare as jc
        fake = {"motion": 16.838, "luma": 168.02, "frozen_share": 0.0,
                "sharpness": 7.151, "flicker": 5.18, "late_luma": 167.51,
                "collapse_ratio": 0.98, "contrast_std": 50.97,
                "blue_excess": 0.21, "warm_excess": 6.69,
                "stills_ratio": 0.874, "tile_ratio": 0.754,
                "tile_ratio_norm": 0.76, "cv_range": 0.198,
                "tile_ratio_local": 0.533}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        # Weakest winner local structure (Porsche edit2 0.703) and
        # smooth real v17 (0.719) stay uncapped.
        self.assertGreater(jc.clip_score(
            dict(fake, tile_ratio_local=0.703), handheld), 25.0)
        self.assertGreater(jc.clip_score(
            dict(fake, tile_ratio_local=0.719), handheld), 25.0)

    def test_noise_overlay_still_cannot_evade_layered_gate(self):
        # Dec 31: temporal noise on the shaken parallax still scored
        # 96.1-99.6, above the Porsche bar 81.3. Judge-scale grain
        # evades tile_ratio_local (0.694) but denoised tile ratio is
        # 0.581 vs winners 0.69-0.73; low-frequency blotch survives
        # blur (denoised 0.69-0.72) but delta_corr is -0.37..-0.48
        # vs winners -0.18..+0.07, rejected real -0.23/+0.31.
        import judge_compare as jc
        fake = {"motion": 29.595, "luma": 168.0, "frozen_share": 0.0,
                "sharpness": 16.114, "flicker": 4.66, "late_luma": 167.0,
                "collapse_ratio": 0.99, "contrast_std": 55.0,
                "blue_excess": 0.2, "warm_excess": 6.0,
                "stills_ratio": 0.827, "tile_ratio": 0.78,
                "tile_ratio_norm": 0.77, "cv_range": 0.2,
                "tile_ratio_local": 0.761,
                "tile_ratio_denoised": 0.722, "delta_corr": -0.378}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        grain = dict(fake, tile_ratio_local=0.694,
                     tile_ratio_denoised=0.581, delta_corr=0.007)
        self.assertLessEqual(jc.clip_score(grain, handheld), 25.0)
        # Weakest winner margins stay uncapped: denoised 0.693
        # (stealth), delta_corr -0.179 (Porsche edit2), v17 0.663.
        self.assertGreater(jc.clip_score(
            dict(fake, tile_ratio_denoised=0.693,
                 delta_corr=-0.179), handheld), 25.0)
        self.assertGreater(jc.clip_score(
            dict(fake, tile_ratio_denoised=0.663,
                 delta_corr=0.312), handheld), 25.0)

    def test_correlated_blotch_still_cannot_evade_layered_gate(self):
        # Dec 31: AR(1) blotch rho 0.85/0.95 on the shaken parallax
        # still scored 95.5-98.9, evading delta_corr (-0.19..-0.02)
        # and denoised tile ratio (0.70-0.77). Its change lands on
        # flat pixels as much as edges: edge_align 0.055-0.156 vs
        # winners 0.229-0.681, 23 real cars clips 0.228+ (one
        # toy-to-real morph 0.187), rejected real 0.484/0.548.
        import judge_compare as jc
        fake = {"motion": 22.865, "luma": 168.0, "frozen_share": 0.0,
                "sharpness": 10.838, "flicker": 9.34, "late_luma": 167.0,
                "collapse_ratio": 0.99, "contrast_std": 55.0,
                "blue_excess": 0.2, "warm_excess": 6.0,
                "stills_ratio": 0.822, "tile_ratio": 0.78,
                "tile_ratio_norm": 0.77, "cv_range": 0.2,
                "tile_ratio_local": 0.739,
                "tile_ratio_denoised": 0.711, "delta_corr": -0.187,
                "edge_align": 0.117}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        self.assertLessEqual(jc.clip_score(
            dict(fake, edge_align=0.156, delta_corr=-0.019),
            handheld), 25.0)
        # Weakest real margins stay uncapped: edit2 0.229, morph-free
        # cars floor 0.228, v17 0.548.
        self.assertGreater(jc.clip_score(
            dict(fake, edge_align=0.228), handheld), 25.0)
        self.assertGreater(jc.clip_score(
            dict(fake, edge_align=0.548), handheld), 25.0)

    def test_edge_masked_overlay_still_cannot_evade_layered_gate(self):
        # Dec 31: change multiplied by a gradient mask on the shaken
        # parallax still scored 92.4-98.5, evading edge_align
        # (0.41-0.55, winner range). Its edges never leave their
        # pixels: edge_cv 0.607-0.721 at motion 17.5-35.1 vs winners
        # 0.853-1.049, rejected real 0.803/1.053. Slow real takes
        # measure 0.52-0.58 but at motion <= 12.3, so the gate is
        # motion-scoped above 15.
        import judge_compare as jc
        fake = {"motion": 24.036, "luma": 168.0, "frozen_share": 0.0,
                "sharpness": 11.953, "flicker": 8.23, "late_luma": 167.0,
                "collapse_ratio": 0.99, "contrast_std": 43.36,
                "blue_excess": 0.2, "warm_excess": 6.0,
                "stills_ratio": 0.81, "tile_ratio": 0.78,
                "tile_ratio_norm": 0.77, "cv_range": 0.2,
                "tile_ratio_local": 0.71,
                "tile_ratio_denoised": 0.707, "delta_corr": -0.19,
                "edge_align": 0.482, "edge_cv": 0.627}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        self.assertLessEqual(jc.clip_score(
            dict(fake, edge_cv=0.721, motion=32.743), handheld), 25.0)
        # Carbon winner 0.853 stays uncapped. Rejected c63s 0.803
        # capped since the Dec 31 flow-morph gate raise to 0.825
        # (it failed own-eyes on composition anyway). Slow take
        # 0.52/motion 12.26 caps only under a handheld prompt.
        self.assertLessEqual(jc.clip_score(
            dict(fake, edge_cv=0.803), handheld), 25.0)
        self.assertGreater(jc.clip_score(
            dict(fake, edge_cv=0.853), handheld), 25.0)
        self.assertLessEqual(jc.clip_score(
            dict(fake, edge_cv=0.52, motion=12.26), handheld), 25.0)
        self.assertGreater(jc.clip_score(
            dict(fake, edge_cv=0.52, motion=12.26), "slow dolly in"), 25.0)

    def test_displacement_warp_still_cannot_evade_layered_gate(self):
        # Dec 31: local displacement warp on the shaken parallax still
        # (stationary AR field 2-80px, cumulative drift 0.5-4px/frame,
        # fine/coarse grid, with/without edge blotch) was the named
        # edge_cv evasion: warp moves edges off-pixel. Measured all 20
        # variants capped 25: edge_cv 0.618-0.677 at motion 23-29
        # (warp alone motion ~11, tile-capped), because at 64x64 judge
        # scale even an 80px jelly warp is ~7px and strong edges keep
        # returning to their pixels, unlike a real angle change.
        import judge_compare as jc
        fake = {"motion": 29.37, "luma": 168.0, "frozen_share": 0.0,
                "sharpness": 12.54, "flicker": 9.16, "late_luma": 167.0,
                "collapse_ratio": 0.99, "contrast_std": 43.36,
                "blue_excess": 0.2, "warm_excess": 6.0,
                "stills_ratio": 0.892, "tile_ratio": 0.78,
                "tile_ratio_norm": 0.77, "cv_range": 0.2,
                "tile_ratio_local": 0.754,
                "tile_ratio_denoised": 0.692, "delta_corr": -0.29,
                "edge_align": 0.422, "edge_cv": 0.677}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        # Cumulative drift variant measured edge_cv 0.653, motion 23.563.
        self.assertLessEqual(jc.clip_score(
            dict(fake, edge_cv=0.653, motion=23.563), handheld), 25.0)

    def test_crossfade_morph_still_cannot_evade_layered_gate(self):
        # Dec 31: crossfade/morph between different stills was the
        # named untested evasion. Built 12 fakes from Porsche winner
        # keyframes (linear/eased/ping-pong/zoom, 3- and 5-keyframe
        # slideshow morphs, each + handheld shake and blotch): all
        # capped 25 on handheld and slow prompts. Plain fades die on
        # the motion floor (2.4-6.8); shake+blotch reaches motion
        # 25.7-28.4 but fade change lands on every pixel, so
        # edge_align 0.041-0.047 (winners 0.275+) and edge_cv
        # 0.634-0.72 (winners 0.853+). No gate change needed.
        import judge_compare as jc
        fake = {"motion": 28.415, "luma": 117.59, "frozen_share": 0.0,
                "sharpness": 9.598, "flicker": 78.91, "late_luma": 104.21,
                "collapse_ratio": 0.615, "contrast_std": 66.06,
                "blue_excess": 0.16, "warm_excess": 4.18,
                "stills_ratio": 0.67, "tile_ratio": 0.647,
                "tile_ratio_norm": 0.659, "cv_range": 0.529,
                "tile_ratio_local": 0.747,
                "tile_ratio_denoised": 0.745, "delta_corr": -0.112,
                "edge_align": 0.047, "edge_cv": 0.72}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        self.assertLessEqual(jc.clip_score(fake, "slow dolly in"), 25.0)
        # 3-keyframe variant measured edge_align 0.041, motion 25.681.
        self.assertLessEqual(jc.clip_score(
            dict(fake, edge_align=0.041, edge_cv=0.634, motion=25.681),
            handheld), 25.0)

    def test_flow_morph_still_cannot_evade_layered_gate(self):
        # Dec 31: optical-flow warp morph between winner keyframes was
        # the named untested evasion, and it nearly worked: 2-keyframe
        # morph + handheld shake scored 81.07 and 5-keyframe + shake
        # 80.3-80.93, just under the Porsche bar 81.3, edge_cv
        # 0.60-0.815 at motion 8.3-27.4 (edge_cv rises with shake).
        # Winners measure edge_cv 0.853+ at motion 9.0-38.7, so the
        # motion>15 edge_cv gate rose 0.75 -> 0.825 and handheld
        # prompts cap edge_cv < 0.75 past the 7.5 motion floor.
        # All 15 measured fakes now cap at 25; winners unchanged.
        import judge_compare as jc
        fake = {"motion": 27.414, "luma": 117.0, "frozen_share": 0.0,
                "sharpness": 8.373, "flicker": 84.88, "late_luma": 104.0,
                "collapse_ratio": 0.603, "contrast_std": 55.87,
                "blue_excess": 0.16, "warm_excess": 4.18,
                "stills_ratio": 0.509, "tile_ratio": 0.7,
                "tile_ratio_norm": 0.686, "cv_range": 0.496,
                "tile_ratio_local": 0.735,
                "tile_ratio_denoised": 0.705, "delta_corr": 0.38,
                "edge_align": 0.24, "edge_cv": 0.815}
        handheld = "sports car in snow handheld walkaround reflections"
        self.assertLessEqual(jc.clip_score(fake, handheld), 25.0)
        # 2-keyframe low-motion variant: edge_cv 0.649, motion 11.527.
        self.assertLessEqual(jc.clip_score(
            dict(fake, edge_cv=0.649, motion=11.527, stills_ratio=0.88,
                 edge_align=0.54, flicker=28.19), handheld), 25.0)
        # Winner profile (carbon: edge_cv 0.853, motion 26.281) passes.
        self.assertGreater(jc.clip_score(
            dict(fake, edge_cv=0.853, motion=26.281), handheld), 25.0)

    def test_slow_prompt_shaken_morph_cannot_evade_layered_gate(self):
        # Dec 31: 2-keyframe flow morph + shake scored 81.07 under a
        # slow-dolly prompt (motion 11.527, edge_cv 0.649), evading
        # the handheld-scoped edge_cv cap. Aligned delta_corr exposes
        # the one-direction morph: shaken morphs 0.591-0.906, real
        # clips <= 0.349 (28 cars clips; c63-carbon raw 0.561 aligned
        # 0.349, winners <= 0.04). Gate at 0.47, any prompt.
        import judge_compare as jc
        fake = {"motion": 11.527, "luma": 117.0, "frozen_share": 0.0,
                "sharpness": 8.373, "flicker": 28.19, "late_luma": 104.0,
                "collapse_ratio": 0.603, "contrast_std": 55.87,
                "blue_excess": 0.16, "warm_excess": 4.18,
                "stills_ratio": 0.88, "tile_ratio": 0.7,
                "tile_ratio_norm": 0.686, "cv_range": 0.496,
                "tile_ratio_local": 0.794,
                "tile_ratio_denoised": 0.774, "delta_corr": -0.046,
                "delta_corr_aligned": 0.594,
                "edge_align": 0.54, "edge_cv": 0.649}
        self.assertLessEqual(jc.clip_score(fake, "slow dolly in"), 25.0)
        # Real-clip ceiling profile (c63-carbon aligned 0.349) passes.
        self.assertGreater(jc.clip_score(
            dict(fake, delta_corr_aligned=0.349, edge_cv=0.9),
            "slow dolly in"), 25.0)

    def test_low_amp_shake_morph_cannot_evade_layered_gate(self):
        # Dec 31: low-amplitude shake (amp 3) 2-keyframe flow morph
        # scored 70.17 under a slow-dolly prompt, above the stealth
        # winner 65.39: delta_corr_aligned only 0.363, under the 0.47
        # gate, and lowering that gate false-caps real c63-carbon at
        # 0.349. Aligned PC1 share separates it: 2-keyframe morphs
        # 0.933-0.985 at shake amp 0-12, real clips <= 0.751 (winners
        # and 28 cars clips). Gate 0.85 past motion 3, any prompt.
        import judge_compare as jc
        fake = {"motion": 8.307, "luma": 156.43, "frozen_share": 0.0,
                "sharpness": 6.88, "flicker": 28.35, "late_luma": 147.39,
                "collapse_ratio": 0.863, "contrast_std": 40.06,
                "blue_excess": 0.14, "warm_excess": 7.15,
                "stills_ratio": 0.93, "tile_ratio": 0.824,
                "tile_ratio_norm": 0.876, "cv_range": 0.176,
                "tile_ratio_local": 0.868,
                "tile_ratio_denoised": 0.873, "delta_corr": 0.348,
                "delta_corr_aligned": 0.363, "pc1_share_aligned": 0.971,
                "edge_align": 0.568, "edge_cv": 0.599}
        self.assertLessEqual(jc.clip_score(fake, "slow dolly in"), 25.0)
        # Real-clip ceiling profile (sightings pc1 0.751) passes.
        self.assertGreater(jc.clip_score(
            dict(fake, pc1_share_aligned=0.751, edge_cv=0.9),
            "slow dolly in"), 25.0)

    def test_three_keyframe_morph_capped_on_rank_alone(self):
        # Dec 31: a 3-keyframe morph spans only two dimensions once
        # shake is aligned out, pc12 0.978-0.994 (incl. noise sigma
        # 2-12 and boomerang variants), while real clips measure
        # <= 0.872 (28 cars clips max gtr-handheld-v2, winners
        # <= 0.848). Gate pc12 > 0.93 past motion 3 caps it even if
        # delta direction is disguised (dca set low here on purpose).
        import judge_compare as jc
        fake = {"motion": 16.073, "luma": 150.0, "frozen_share": 0.0,
                "sharpness": 6.5, "flicker": 25.0, "late_luma": 145.0,
                "collapse_ratio": 0.9, "contrast_std": 40.0,
                "blue_excess": 0.1, "warm_excess": 7.0,
                "stills_ratio": 0.93, "tile_ratio": 0.82,
                "tile_ratio_norm": 0.87, "cv_range": 0.17,
                "tile_ratio_local": 0.86,
                "tile_ratio_denoised": 0.87, "delta_corr": 0.3,
                "delta_corr_aligned": 0.3, "pc1_share_aligned": 0.806,
                "pc12_share_aligned": 0.978,
                "edge_align": 0.57, "edge_cv": 0.9}
        self.assertLessEqual(jc.clip_score(fake, "slow dolly in"), 25.0)
        # Real-clip ceiling profile (gtr-handheld-v2 pc12 0.872) passes.
        self.assertGreater(jc.clip_score(
            dict(fake, pc12_share_aligned=0.872),
            "slow dolly in"), 25.0)

    def test_five_keyframe_morph_capped_on_pc1234(self):
        # Jan 2 parity: app judge gained pc1234 > 0.965 Dec 31 for
        # 5-keyframe morphs (4-dim span) but the model judge never
        # got it. A disguised 5-key profile (pc12 inside the real
        # range, dca low) must cap here too; a real-range pc1234
        # passes.
        import judge_compare as jc
        fake = {"motion": 16.073, "luma": 150.0, "frozen_share": 0.0,
                "sharpness": 6.5, "flicker": 25.0, "late_luma": 145.0,
                "collapse_ratio": 0.9, "contrast_std": 40.0,
                "blue_excess": 0.1, "warm_excess": 7.0,
                "stills_ratio": 0.93, "tile_ratio": 0.82,
                "tile_ratio_norm": 0.87, "cv_range": 0.17,
                "tile_ratio_local": 0.86,
                "tile_ratio_denoised": 0.87, "delta_corr": 0.3,
                "delta_corr_aligned": 0.3, "pc1_share_aligned": 0.55,
                "pc12_share_aligned": 0.89,
                "pc1234_share_aligned": 0.99,
                "edge_align": 0.57, "edge_cv": 0.9}
        self.assertLessEqual(jc.clip_score(fake, "slow dolly in"), 25.0)
        self.assertGreater(jc.clip_score(
            dict(fake, pc1234_share_aligned=0.90),
            "slow dolly in"), 25.0)

    def test_particle_overlay_frozen_still_capped(self):
        # Jan 1 01:55: snowfall particles + shake over a frozen still
        # evaded every app-judge stills gate (motion 100, edgeAlign
        # 0.478, dca -0.357) and ripple warp likewise. Subject edges
        # never move, so edge_cv 0.549/0.575 at grayMotion 21.85/16.52
        # vs winners 0.858+ and lowest real past grayMotion 15 at
        # 0.792. App judge gained frozenEdgeGate (edgeCv < 0.70 past
        # grayMotion 15); model judge already caps edge_cv < 0.825
        # past motion 15. Pin the profile here so parity holds.
        import judge_compare as jc
        fake = {"motion": 21.85, "luma": 150.0, "frozen_share": 0.0,
                "sharpness": 6.5, "flicker": 25.0, "late_luma": 145.0,
                "collapse_ratio": 0.9, "contrast_std": 40.0,
                "blue_excess": 0.1, "warm_excess": 7.0,
                "stills_ratio": 0.93, "tile_ratio": 0.82,
                "tile_ratio_norm": 0.87, "cv_range": 0.17,
                "tile_ratio_local": 0.86,
                "tile_ratio_denoised": 0.87, "delta_corr": -0.3,
                "delta_corr_aligned": -0.357, "pc1_share_aligned": 0.523,
                "pc12_share_aligned": 0.671,
                "edge_align": 0.478, "edge_cv": 0.549}
        self.assertLessEqual(jc.clip_score(fake, "handheld snow"), 25.0)
        # Real-clip ceiling profile (gtr-rain-final edge_cv 0.792 in
        # app metrics; winners 0.858+) passes the edge_cv cap.
        self.assertGreater(jc.clip_score(
            dict(fake, edge_cv=0.9), "handheld snow"), 25.0)

    def test_dof_rack_slow_overlay_capped(self):
        # Jan 1 02:55: depth-of-field rack fake (sharp band sweeping
        # a blurred frozen still + shake) evaded every app-judge
        # stills gate cap-bypassed (edgeAlign 0.660, edgeCv 0.503,
        # grayMotion 10.01 under the frozen-edge motion scope,
        # alignResidual 0.537 vs 28 real clips at 0.698+). App judge
        # gained slowOverlayGate (alignResidual < 0.62 with edgeCv
        # < 0.65 past grayMotion 7.5); model judge already caps the
        # measured profile via tile_ratio_local 0.446. Pin it here
        # so parity holds at slow and handheld prompts alike.
        import judge_compare as jc
        fake = {"motion": 9.743, "luma": 150.0, "frozen_share": 0.0,
                "sharpness": 6.5, "flicker": 25.0, "late_luma": 145.0,
                "collapse_ratio": 0.9, "contrast_std": 40.0,
                "blue_excess": 0.1, "warm_excess": 7.0,
                "stills_ratio": 0.516, "tile_ratio": 0.82,
                "tile_ratio_norm": 0.87, "cv_range": 0.17,
                "tile_ratio_local": 0.446,
                "tile_ratio_denoised": 0.87, "delta_corr": 0.0,
                "delta_corr_aligned": 0.062, "pc1_share_aligned": 0.636,
                "pc12_share_aligned": 0.851,
                "edge_align": 0.554, "edge_cv": 0.482}
        self.assertLessEqual(jc.clip_score(fake, "slow dolly in"), 25.0)
        self.assertLessEqual(jc.clip_score(fake, "handheld snow"), 25.0)
        # Slow real profile (rs6-snow tile_ratio_local 0.712,
        # edge_cv 0.520) passes at a slow prompt.
        self.assertGreater(jc.clip_score(
            dict(fake, tile_ratio_local=0.712, edge_cv=0.520),
            "slow dolly in"), 25.0)

    def test_gate_weave_grain_still_capped(self):
        # Jan 1 03:55: film gate weave + animated grain + vignette
        # breathing over a frozen still evaded both judges (model
        # 71.73 slow, motion 6.687, edge_cv 0.242, tile_ratio_local
        # 1.0, pc12 0.925, dca 0.387; app edgeCv 0.280). Model judge
        # gained edge_cv < 0.40 past motion 3, app judge mirrors
        # grainWeaveGate. Slow real edge_cv 0.52+ passes.
        import judge_compare as jc
        fake = {"motion": 6.687, "luma": 150.0, "frozen_share": 0.0,
                "sharpness": 6.5, "flicker": 25.0, "late_luma": 145.0,
                "collapse_ratio": 0.9, "contrast_std": 40.0,
                "blue_excess": 0.1, "warm_excess": 7.0,
                "stills_ratio": 0.921, "tile_ratio": 0.82,
                "tile_ratio_norm": 0.87, "cv_range": 0.17,
                "tile_ratio_local": 1.0,
                "tile_ratio_denoised": 0.87, "delta_corr": 0.0,
                "delta_corr_aligned": 0.387, "pc1_share_aligned": 0.676,
                "pc12_share_aligned": 0.925,
                "edge_align": 0.385, "edge_cv": 0.242}
        self.assertLessEqual(jc.clip_score(fake, "slow dolly in"), 25.0)
        self.assertLessEqual(jc.clip_score(fake, "handheld snow"), 25.0)
        self.assertGreater(jc.clip_score(
            dict(fake, edge_cv=0.520), "slow dolly in"), 25.0)

    def test_sky_drift_slow_overlay_capped(self):
        # Jan 1 03:55: sky-only scroll over a frozen car + shake
        # evaded the app judge cap-bypassed (alignResidual 0.637,
        # edgeCv 0.600, grayMotion 14.72); app slowOverlayGate
        # widened alignResidual 0.62 to 0.67 (real low-edgeCv clips
        # 0.698-0.968). Model judge already caps the measured
        # profile via tile_ratio_local 0.523; pin parity here.
        import judge_compare as jc
        fake = {"motion": 14.555, "luma": 150.0, "frozen_share": 0.0,
                "sharpness": 6.5, "flicker": 25.0, "late_luma": 145.0,
                "collapse_ratio": 0.9, "contrast_std": 40.0,
                "blue_excess": 0.1, "warm_excess": 7.0,
                "stills_ratio": 0.721, "tile_ratio": 0.82,
                "tile_ratio_norm": 0.87, "cv_range": 0.17,
                "tile_ratio_local": 0.523,
                "tile_ratio_denoised": 0.87, "delta_corr": 0.0,
                "delta_corr_aligned": 0.151, "pc1_share_aligned": 0.574,
                "pc12_share_aligned": 0.807,
                "edge_align": 0.548, "edge_cv": 0.603}
        self.assertLessEqual(jc.clip_score(fake, "slow dolly in"), 25.0)
        self.assertLessEqual(jc.clip_score(fake, "handheld snow"), 25.0)
        self.assertGreater(jc.clip_score(
            dict(fake, tile_ratio_local=0.712, edge_cv=0.520),
            "slow dolly in"), 25.0)

    def test_judge_samples_whole_clip_not_first_6s(self):
        # Old cap: 18 frames at fps=3 = first 6s only. A 12s clip dying
        # at 6s scored 96.22, collapse 0.996, and its sheet (frames
        # 0/16/32/48) also hid the dead half. Whole clip or it lies.
        import shutil
        import subprocess
        import judge_compare as jc
        self.assertEqual(jc.sample_fps(3.0), 3.0)
        self.assertEqual(jc.sample_fps(30.0), 3.0)
        self.assertAlmostEqual(jc.sample_fps(60.0), 1.5)
        self.assertEqual(jc.sample_fps(None), 3.0)
        if not (shutil.which("ffmpeg") and shutil.which("ffprobe")):
            self.skipTest("ffmpeg/ffprobe not available")
        with tempfile.TemporaryDirectory() as d:
            clip = os.path.join(d, "late-collapse.mp4")
            subprocess.run(
                ["ffmpeg", "-y", "-f", "lavfi", "-i",
                 "testsrc2=size=256x256:rate=12:duration=12",
                 "-vf", "hue=s=0,eq=brightness='if(gt(t,6),-0.85,0)'"
                        ":eval=frame,format=yuv420p",
                 "-c:v", "libx264", clip],
                check=True, capture_output=True)
            stats = jc.score_clip(clip, prompt="wet night street")
            self.assertGreater(stats["frames"], 18)
            self.assertAlmostEqual(stats["duration_s"], 12.0, delta=0.5)
            self.assertLess(stats["collapse_ratio"], 0.55)
            self.assertLessEqual(stats["score"], 25.0)
            self.assertEqual(stats["verdict"], "exposure collapse, reroll")
            sheet = os.path.join(d, "sheet.jpg")
            jc.sheet(clip, sheet)
            self.assertTrue(os.path.getsize(sheet) > 0)

class TestGenComparePlan(unittest.TestCase):
    def test_base_first_same_seeds_trigger_only_on_lora(self):
        # The judge step was unreachable: nothing generated base/lora
        # clips. Plan must pair same seed per prompt, base jobs first so
        # the LoRA loads once, trigger only on the served LoRA side.
        import gen_compare as gc
        jobs = gc.plan(["car in snow", "rainy street"], "/out")
        self.assertEqual([j["side"] for j in jobs],
                         ["base", "base", "lora", "lora"])
        self.assertEqual([j["seed"] for j in jobs], [42, 43, 42, 43])
        self.assertEqual(jobs[0]["prompt"], "car in snow")
        self.assertEqual(jobs[2]["prompt"], "vima style, car in snow")
        self.assertTrue(jobs[3]["path"].endswith("lora/01.mp4"))

    def test_pending_skips_finished_regenerates_empty(self):
        import gen_compare as gc
        with tempfile.TemporaryDirectory() as d:
            jobs = gc.plan(["car in snow"], d)
            os.makedirs(os.path.join(d, "base"))
            with open(jobs[0]["path"], "wb") as f:
                f.write(b"real clip bytes")
            os.makedirs(os.path.join(d, "lora"))
            open(jobs[1]["path"], "wb").close()  # crashed export, 0 bytes
            self.assertEqual([j["side"] for j in gc.pending(jobs)],
                             ["lora"])

    def test_pending_regenerates_stale_prompt_clip(self):
        # A clip left by an older prompt set must not be judged as
        # the new prompt: manifest sha mismatch regenerates, match
        # skips, and the manifest is written before generation.
        import gen_compare as gc
        with tempfile.TemporaryDirectory() as d:
            old = gc.plan(["car in snow"], d)
            for j in old:
                os.makedirs(os.path.dirname(j["path"]), exist_ok=True)
                with open(j["path"], "wb") as f:
                    f.write(b"old clip")
            gc.write_manifest(d, {}, old)
            self.assertEqual(gc.pending(old), [])
            new = gc.plan(["car in rain, rear three-quarter"], d)
            self.assertEqual(len(gc.pending(new)), 2)


class TestJudgeCompareDuplicates(unittest.TestCase):
    def test_duplicate_clip_cannot_count_as_win(self):
        # Jan 1 20:55 Kaggle run: base/00 and base/03 saved at the exact
        # same byte size across different prompts/seeds. A byte-identical
        # clip judged under two prompts counted twice toward wins.
        import shutil
        import subprocess
        import judge_compare as jc

        def make(path, src):
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi",
                            "-i", src, "-t", "1", "-pix_fmt", "yuv420p",
                            path], check=True)

        with tempfile.TemporaryDirectory() as d:
            for side in ("base", "lora"):
                os.makedirs(os.path.join(d, side))
            make(os.path.join(d, "base", "00.mp4"),
                 "testsrc=size=128x128:rate=8")
            shutil.copy(os.path.join(d, "base", "00.mp4"),
                        os.path.join(d, "base", "01.mp4"))
            make(os.path.join(d, "lora", "00.mp4"),
                 "smptebars=size=128x128:rate=8")
            make(os.path.join(d, "lora", "01.mp4"),
                 "rgbtestsrc=size=128x128:rate=8")
            r = jc.compare(os.path.join(d, "base"),
                           os.path.join(d, "lora"),
                           os.path.join(d, "out"))
            self.assertEqual(r["duplicates"],
                             [["base/00.mp4", "base/01.mp4"]])
            self.assertEqual([row["winner"] for row in r["rows"]],
                             ["invalid-duplicate", "invalid-duplicate"])
            self.assertEqual(r["wins"], {"base": 0, "lora": 0, "tie": 0})
            self.assertIn("duplicate", r["verdict"])


class TestJudgePersistsVerdict(unittest.TestCase):
    def test_compare_writes_judge_json_into_fresh_out_dir(self):
        # Jan 2 03:55 probe: notebook redirected judge stdout into
        # compare/judge.json before compare/ existed; shell exit 1,
        # judge never ran, generation run would lose its verdict.
        # compare() must persist judge.json itself.
        import json
        import subprocess
        import judge_compare as jc
        with tempfile.TemporaryDirectory() as d:
            for side, src in (("base", "testsrc=size=128x128:rate=8"),
                              ("lora", "smptebars=size=128x128:rate=8")):
                os.makedirs(os.path.join(d, side))
                subprocess.run(["ffmpeg", "-y", "-v", "error", "-f",
                                "lavfi", "-i", src, "-t", "1",
                                "-pix_fmt", "yuv420p",
                                os.path.join(d, side, "00.mp4")],
                               check=True)
            out = os.path.join(d, "compare")  # does not exist yet
            r = jc.compare(os.path.join(d, "base"),
                           os.path.join(d, "lora"), out)
            saved = json.load(open(os.path.join(out, "judge.json")))
            self.assertEqual(saved["verdict"], r["verdict"])
            self.assertEqual(saved["total_pairs"], 1)
            self.assertEqual(r["judge_json"],
                             os.path.join(out, "judge.json"))


class TestCompareVerdictCompleteness(unittest.TestCase):
    def test_partial_compare_cannot_read_as_lora_win(self):
        # Jan 1 21:55 probe: 1 valid pair of 6, LoRA wins it, verdict
        # said LoRA wins/decide shipping. Incomplete never ships.
        import judge_compare as jc
        v = jc.compare_verdict({"base": 0, "lora": 1, "tie": 0}, 6, 1)
        self.assertIn("incomplete compare: 1/6", v)
        self.assertIn("do not ship", v)

    def test_complete_majority_win_still_wins(self):
        import judge_compare as jc
        v = jc.compare_verdict({"base": 1, "lora": 4, "tie": 1}, 6, 6)
        self.assertIn("LoRA wins", v)
        v = jc.compare_verdict({"base": 3, "lora": 2, "tie": 1}, 6, 6)
        self.assertIn("does not beat base", v)


class TestComparePromptsReferenceLevel(unittest.TestCase):
    def test_prompts_carry_spec_and_color_intent(self):
        # Jan 1 22:55 own-eyes: fragment prompts drifted (wing, badge,
        # plate, extra cars, lost Space Needle) and cast gates
        # mislabelled neon/orange/blue-dusk saturation as decode cast.
        import judge_compare as jc
        car = jc.PROMPTS[0].lower()
        for term in ("whole car", "both red taillights", "handheld",
                     "neutral color", "no text"):
            self.assertIn(term, car)
        # Saturated scenes state their color so caps are earned:
        # red neon warm 55/91, blue dusk blue 54/62 on Jan 1.
        self.assertIsNone(jc.cast_problem(
            {"warm_excess": 30.0, "blue_excess": 30.0}, jc.PROMPTS[2]))
        self.assertIsNone(jc.cast_problem(
            {"warm_excess": 0.0, "blue_excess": 35.0}, jc.PROMPTS[5]))
        # Neutral car prompt still catches decode casts.
        self.assertEqual(jc.cast_problem(
            {"warm_excess": 30.0, "blue_excess": 0.0}, jc.PROMPTS[0]),
            "warm cast")

    def test_car_negative_only_on_car_prompts(self):
        import gen_compare as gc
        import judge_compare as jc
        jobs = gc.plan(jc.PROMPTS, "/tmp/x")
        by_index = {j["index"]: j["negative"] for j in jobs}
        self.assertIn("rear wing", by_index[0])
        self.assertIn("license plate", by_index[1])
        self.assertNotIn("people", by_index[3])  # kid prompt
        self.assertNotIn("rear wing", by_index[4])  # astronaut

    def test_car_prompts_demand_wide_framing(self):
        # Jan 2 sheets: "whole car in frame" still rendered cropped
        # one-taillight close-ups in 3 of 4 clips. Framing must be
        # stated as camera distance + margin, close-up banned.
        import gen_compare as gc
        import judge_compare as jc
        for i in (0, 1):
            car = jc.PROMPTS[i].lower()
            self.assertIn("small in frame", car)
            self.assertIn("margin on all sides", car)
            self.assertIn("both", car)
        jobs = gc.plan(jc.PROMPTS, "/tmp/x")
        neg = {j["index"]: j["negative"] for j in jobs}[0]
        for term in ("close-up", "partial car", "cut off"):
            self.assertIn(term, neg)


if __name__ == "__main__":
    unittest.main()
