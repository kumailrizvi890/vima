"""Generate base vs Vima-1 LoRA judge clips, same prompts and seeds.

The missing half of judge_compare.py: the Kaggle notebook ran the judge
on base/ and lora/ folders that nothing ever generated, so the compare
step was unreachable and the first smoke adapter died in a stopped
session unjudged. This script closes that loop in one GPU session:

  python3 model/gen_compare.py --lora /kaggle/working/vima1-lora \
      --out /kaggle/working/compare-clips
  python3 model/judge_compare.py /kaggle/working/compare-clips/base \
      /kaggle/working/compare-clips/lora --out /kaggle/working/compare

One pipeline load: base clips first, then load_lora_weights, then LoRA
clips. Same seed per prompt both sides. The LoRA side gets the trigger
prefix exactly as serve_vima1.py ships it, the base side gets the plain
prompt, so this judges the served product, not an isolated weight delta.
Existing non-empty clips are skipped, so a rerun after a crash only
regenerates what is missing instead of reburning quota. The adapter is
checked on disk before torch is imported: no weights, no GPU burn, and
no clip may ever be labelled LoRA that the LoRA did not make.

Plan without GPU or torch:
  python3 model/gen_compare.py --dry-run
"""
import argparse
import hashlib
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from judge_compare import PROMPTS  # noqa: E402
from vima_common import BASE_V0, TRIGGER, weights_problem  # noqa: E402

NEGATIVE = ("blurry, low quality, deformed, morphing, static, frozen, "
            "still image, watermark, text, captions, logo, gibberish plate")
# Jan 1 own-eyes: LoRA car clip grew a rear wing, badge emblem,
# gibberish plate and background cars, none excluded. Car prompts
# get the car exclusions; people prompts must not (kid/astronaut).
CAR_NEGATIVE = (", rear wing, spoiler, badge, emblem, license plate, "
                "other cars, people, cropped car, close-up, zoomed in, "
                "partial car, cut off at frame edge, side profile, "
                "front view, studio, daylight, CGI, cartoon")


def plan(prompts, out_dir, seed0=42):
    """Pure clip plan, testable with no GPU. Base jobs first so the LoRA
    loads once, after every base clip is already on disk."""
    jobs = []
    for side in ("base", "lora"):
        for i, prompt in enumerate(prompts):
            jobs.append({
                "side": side,
                "index": i,
                "prompt": (f"{TRIGGER}, {prompt}" if side == "lora"
                           else prompt),
                "seed": seed0 + i,
                "negative": NEGATIVE + (CAR_NEGATIVE if " car" in prompt
                                        or " sedan" in prompt else ""),
                "path": os.path.join(out_dir, side, f"{i:02d}.mp4"),
            })
            # Provenance hash: prompt+negative+seed actually rendered.
            # pending() compares it to the manifest so a clip left by
            # an older prompt set is never judged as the new prompt.
            jobs[-1]["sha"] = hashlib.sha256(
                (jobs[-1]["prompt"] + "|" + jobs[-1]["negative"]
                 + "|" + str(jobs[-1]["seed"])).encode()).hexdigest()
    return jobs


def _manifest_shas(out_dir):
    """{(side, index): sha} from a previous run's gen_manifest.json,
    or None when no manifest exists (legacy/crashed-before-manifest
    dir: clips there keep the old skip rule so a resume never reburns
    quota on faith alone)."""
    path = os.path.join(out_dir, "gen_manifest.json")
    if not os.path.isfile(path):
        return None
    try:
        with open(path, encoding="utf-8") as f:
            rows = json.load(f).get("jobs", [])
    except (OSError, ValueError):
        return None
    return {(r.get("side"), r.get("index")): r.get("sha") for r in rows}


def pending(jobs):
    """Jobs whose clip is missing, empty, or stale. A zero-byte file
    from a crashed export counts as missing, never as a finished
    clip. A non-empty clip whose manifest sha differs from the
    current prompt/negative/seed is stale (left by an older prompt
    set) and regenerates: judging it under the new prompt would
    crown or condemn the LoRA for a clip it never made from it."""
    out = []
    shas = {}
    for j in jobs:
        if not (os.path.isfile(j["path"])
                and os.path.getsize(j["path"]) > 0):
            out.append(j)
            continue
        out_dir = os.path.dirname(os.path.dirname(j["path"]))
        if out_dir not in shas:
            shas[out_dir] = _manifest_shas(out_dir)
        known = shas[out_dir]
        if known is not None and known.get((j["side"], j["index"])) != j.get("sha"):
            out.append(j)
    return out


def write_manifest(out_dir, meta, jobs):
    """Manifest before generation, not only after: a crash mid-run
    then still leaves provenance for the clips already on disk, so
    the resume skip is verified instead of assumed."""
    os.makedirs(out_dir, exist_ok=True)
    path = os.path.join(out_dir, "gen_manifest.json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump({**meta, "jobs": jobs}, f, indent=2)
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--lora", default=os.environ.get(
        "VIMA_LORA", "/kaggle/working/vima1-lora"))
    ap.add_argument("--base", default=os.environ.get("VIMA_BASE", BASE_V0))
    ap.add_argument("--out", default="/kaggle/working/compare-clips")
    ap.add_argument("--prompts", type=int, default=len(PROMPTS),
                    help="use the first N judge prompts (quota control)")
    ap.add_argument("--frames", type=int, default=49,
                    help="4n+1 frames at 16fps, 49 = about 3s")
    ap.add_argument("--steps", type=int, default=30)
    ap.add_argument("--dry-run", action="store_true",
                    help="print the plan, no torch, no GPU")
    args = ap.parse_args()

    prompts = PROMPTS[:max(1, min(args.prompts, len(PROMPTS)))]
    jobs = plan(prompts, args.out)
    todo = pending(jobs)
    for j in jobs:
        mark = "gen " if j in todo else "skip"
        print(f"{mark} {j['side']}/{j['index']:02d} seed={j['seed']} "
              f"{j['prompt'][:70]}")
    if args.dry_run:
        print(f"dry run: {len(todo)}/{len(jobs)} clips to generate, "
              f"lora={args.lora}")
        return 0

    problem = weights_problem(args.lora)
    if problem:
        sys.exit(f"refusing to burn GPU: {problem}")
    if not todo:
        print("all compare clips already on disk, nothing to generate")
        return 0

    meta = {"base_model": args.base, "lora": args.lora,
            "frames": args.frames, "steps": args.steps}
    write_manifest(args.out, meta, jobs)
    import torch
    from diffusers import WanPipeline
    from diffusers.utils import export_to_video

    assert torch.cuda.is_available(), "needs a GPU, Kaggle T4"
    pipe = WanPipeline.from_pretrained(args.base,
                                       torch_dtype=torch.float16)
    pipe.enable_model_cpu_offload()
    lora_loaded = False
    done = []
    for job in todo:
        if job["side"] == "lora" and not lora_loaded:
            pipe.load_lora_weights(args.lora)
            lora_loaded = True
            print(f"LoRA loaded from {args.lora}")
        os.makedirs(os.path.dirname(job["path"]), exist_ok=True)
        t0 = time.time()
        frames = pipe(
            prompt=job["prompt"],
            negative_prompt=job["negative"],
            height=832, width=480,
            num_frames=args.frames,
            num_inference_steps=args.steps,
            guidance_scale=5.0,
            generator=torch.Generator("cuda").manual_seed(job["seed"]),
        ).frames[0]
        export_to_video(frames, job["path"], fps=16)
        size = os.path.getsize(job["path"])
        if size == 0:
            sys.exit(f"export wrote empty clip: {job['path']}")
        print(f"SAVED {job['path']} {size} bytes "
              f"in {time.time() - t0:.0f}s", flush=True)
        done.append({**job, "bytes": size})

    manifest = write_manifest(args.out, meta, jobs)
    print(f"done: {len(done)} generated, manifest {manifest}")
    print("next: python3 model/judge_compare.py "
          f"{args.out}/base {args.out}/lora --out /kaggle/working/compare")
    return 0


if __name__ == "__main__":
    sys.exit(main())
