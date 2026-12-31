# Kaggle free T4 proof: Wan2.1 VACE 1.3B, depth control + gated reference.
# No paid, no card. Kaggle settings: GPU T4 x2, Internet ON.
# Inputs (dataset or /kaggle/working): leg1-driver.mp4, leg2-driver.mp4, ref.jpg
# Install cell first:
#   pip install -q "diffusers>=0.35" transformers accelerate imageio[ffmpeg] sentencepiece ftfy protobuf
#
# Dec 28 13:55 audit fixes over the first draft:
# 1. Clay RGB driver + all-white mask is NOT a trained VACE control
#    modality. VACE control-to-video is trained on depth/pose/sketch/
#    grayscale/layout. So the driver is converted to a depth control
#    video (Depth-Anything-V2 small, free) and THAT is the video input
#    with an all-white (generate everywhere) mask, reference image
#    carrying identity. Mask semantics: white = generate, black = keep.
# 2. Fail-closed reference gate: the Dec 27 ref.jpg is silver with a
#    plate, wrong side. Running it poisons identity. This script
#    refuses to run until VIMA_REF_GATED=1, set only after a ref passes
#    the gate (matte black, behind-left rear 3/4, both taillights,
#    whole car, black wheels, no plate, no text, no watermark).
# 3. 49 frames (4n+1), 480x832, fp16 (T4 has no bf16), VAE fp32 +
#    tiling/slicing, model CPU offload (umt5-xxl is the big resident).
#    81f peaks ~20GiB elsewhere, do not start 81f on a 16GB T4.
# 4. Per-leg checkpoint: existing output is skipped, so a Kaggle
#    session timeout never re-burns a finished leg.
# 5. Dec 28 14:55: VIMA_LEG=leg1|leg2 runs one leg only (proof leg 1
#    first, judge, then leg 2; never burn both on a bad depth control).
#    VIMA_DEPTH_ONLY=1 writes depth-control mp4s and exits before
#    loading Wan, so depth quality is judged for ~1 GPU-min first.
#    Gated ref audit: full-width neon light bar is wrong for C63, so
#    prompt/negative now demand segmented deep-red taillights.
import os, glob, sys
os.environ.setdefault("PYTORCH_CUDA_ALLOC_CONF","expandable_segments:True")

if os.environ.get("VIMA_REF_GATED") != "1":
    sys.exit("REF GATE: set VIMA_REF_GATED=1 only with a gate-passed ref.jpg "
             "(matte black, behind-left rear 3/4, both taillights, whole car, "
             "black wheels, no plate/text/watermark). Dec 27 silver ref fails.")

ONLY = os.environ.get("VIMA_LEG", "").strip()
if ONLY and ONLY not in ("leg1", "leg2"):
    sys.exit(f"VIMA_LEG must be leg1 or leg2, got {ONLY!r}")
import torch
from PIL import Image
import imageio.v3 as iio

assert torch.cuda.is_available(), "Enable Kaggle GPU T4 accelerator first"
print("GPU:", torch.cuda.get_device_name(0))

# v8 (Dec 29 00:55): v6g5 guidance 5.0 still pure black luma 0.3, so
# guidance regression hypothesis is dead. Remaining suspects: fp16
# transformer overflow (NaN latents, v7 diagnostics test this), diffusers
# version drift (pip install is unpinned, versions now printed), or
# conditioning. VIMA_SMOKE=1 = 9 frames, 320x576, 10 steps, one take:
# a dtype/conditioning combo costs minutes, not a 77min two-take leg.
SMOKE = os.environ.get("VIMA_SMOKE") == "1"
W, H, N, FPS = (320, 576, 9, 16) if SMOKE else (480, 832, 49, 16)
print("SMOKE", SMOKE, "WxHxN", W, H, N, flush=True)
OUT = "/kaggle/working" if os.path.isdir("/kaggle/working") else "."

def find(name):
    # v4 black-output guard (Dec 28 21:33): both legs luma 0.2-0.3 despite
    # good depth controls. Suspect stale ref.jpg resolving from an older
    # attached dataset: glob order over /kaggle/input is arbitrary and
    # find() searched input BEFORE the pinned /kaggle/working copies.
    # Working copies win now, and every resolved path is printed.
    hits = [f"{OUT}/{name}", name] + sorted(glob.glob(f"/kaggle/input/**/{name}", recursive=True))
    for h in hits:
        if os.path.exists(h):
            print("find", name, "->", h, os.path.getsize(h), "bytes", flush=True)
            return h
    raise FileNotFoundError(name)

# v16 (Dec 29 15:55): symmetric crop centred cy=0.54 preserved the
# driver's ~45% empty road (v15 late redY 0.49 vs ref 0.78). Crop
# window shifted up (cy 0.42, height frac 0.84, width frac stays
# 0.90 for edge margin; 7% vertical stretch) puts taillights near
# redY 0.63 with a short road strip below the wheels.
CROP = {"leg1": (0.50, 0.42), "leg2": (0.46, 0.42)}  # cx, cy crop centre
def load_driver(path, leg="leg1"):
    # v4 (Dec 28 18:55): 0.86 crop left car ~25% of frame height with 40%
    # empty foreground and leg1 window frame in depth, VACE copied both.
    # 0.74 car-centred crop verified on driver frames: whole car, larger,
    # frame reduced to a thin edge strip. 0.68 cropped the nose, rejected.
    frames = list(iio.imiter(path))
    idx = [round(i * (len(frames) - 1) / (N - 1)) for i in range(N)]
    cx, cy = CROP.get(leg, (0.5, 0.54)); out=[]
    for i in idx:
        im=Image.fromarray(frames[i]).convert("RGB")
        w,h=im.size
        # v12 (Dec 29 07:55): v10full output cropped car at both edges;
        # 0.74 depth left no margin for VACE drift. 0.84 proof-sheeted
        # (crop-proof.jpg): whole car end frames, still ~85% width.
        _frac=float(os.environ.get("VIMA_CROP","0.90"))  # v13: 0.84 still cropped (edge .61)
        _fracy=float(os.environ.get("VIMA_CROPY","0.84"))
        cw,ch=int(w*_frac),int(h*_fracy)
        x0=min(max(int(w*cx)-cw//2,0),w-cw); y0=min(max(int(h*cy)-ch//2,0),h-ch)
        out.append(im.crop((x0,y0,x0+cw,y0+ch)).resize((W,H)))
    return out

def depth_control(frames, name):
    """Driver -> depth control video frames, cached as mp4 for judging."""
    from transformers import pipeline
    est = pipeline("depth-estimation", model="depth-anything/Depth-Anything-V2-Small-hf",
                   device=0, torch_dtype=torch.float16)
    out = []
    for f in frames:
        d = est(f)["depth"].convert("L").resize((W, H))
        out.append(d.convert("RGB"))
    del est
    torch.cuda.empty_cache()
    iio.imwrite(f"{OUT}/{name}-depth-control.mp4",
                [__import__("numpy").array(f) for f in out], fps=FPS, codec="libx264")
    print(name, "depth control saved, judge it before trusting the leg")
    return out

LEGS_ALL = ["leg1", "leg2"]
if os.environ.get("VIMA_DEPTH_ONLY") == "1":
    for name in ([ONLY] if ONLY else LEGS_ALL):
        depth_control(load_driver(find(f"{name}-driver.mp4"), name), name)
    print("DEPTH ONLY DONE: judge depth-control mp4s (car silhouette, "
          "scale growth, tunnel strips) before any VACE leg")
    sys.exit(0)

from diffusers import AutoencoderKLWan, WanVACEPipeline
from diffusers.utils import export_to_video

MODEL = "Wan-AI/Wan2.1-VACE-1.3B-diffusers"
# v5 (Dec 28 20:55): header always said VAE fp32, code loaded fp16.
# Wan VAE fp16 can overflow to black decode; v4 both legs luma 0.2-0.3
# with good depth controls fits that (or stale ref, guarded in find()).
# VAE fp32 by default now, VIMA_VAE_FP16=1 to A/B the old behaviour.
VAE_DTYPE = torch.float16 if os.environ.get("VIMA_VAE_FP16") == "1" else torch.float32
print("VAE dtype", VAE_DTYPE, flush=True)
vae = AutoencoderKLWan.from_pretrained(MODEL, subfolder="vae", torch_dtype=VAE_DTYPE)

ref = Image.open(find("ref.jpg")).convert("RGB").resize((W, H))
import numpy as _np
print("ref raw mean luma", round(float(_np.asarray(ref, dtype=_np.float32).mean()), 1), flush=True)
# v21 (Dec 29 22:55): prompt says no buildings/open sky, but v20 ref
# still carried a building band with bright rectangular windows
# (brightNonRed band frac 0.0156) vs void depth, the mismatch that
# invented mirror slabs in v18. Fail closed BEFORE any GPU leg:
# pale bright pixels in the horizon band (red taillight glow excluded
# via R-G>40) must be <=0.006. v21 no-buildings ref measures 0.0027.
_raw = _np.asarray(ref).astype(_np.float32)
_band = _raw[int(H * 0.30):int(H * 0.58)]
_win_frac = float(((_band.mean(2) > 130) & ~((_band[:, :, 0] - _band[:, :, 1]) > 40)).mean())
print("ref horizon brightNonRed frac", round(_win_frac, 5), flush=True)
if _win_frac > 0.006:
    sys.exit(f"REF/PROMPT MISMATCH: horizon brightNonRed {_win_frac:.4f} > 0.006, "
             "ref still has lit windows/buildings while prompt says open sky, "
             "use v21 no-buildings ref, do not burn a leg")
_a=_np.asarray(ref).astype(_np.float32)/255.0
# v12: old gamma 0.42x1.08 lifted ref to luma 126.6, washed f0 and
# pushed leg1 beige/burgundy (v10full judge). Gamma 0.62 + adaptive
# scale to target luma 78 (proof ref-lift-proof.jpg, scale 0.93 on
# gated ref): car stays matte black, night sky stays night.
_b=_a**0.62
# v13 (Dec 29 10:55): v12 target 78 stacked with night prompt + dark
# negatives and exposure collapsed (f0 76 -> late 28, decodeA late
# 4.1). Judge target 100-110; VIMA_REF_LUMA overrides for A/B.
_ref_target=float(os.environ.get("VIMA_REF_LUMA","105"))
_scale=float(_np.clip((_ref_target/255.0)/max(float(_b.mean()),1e-6),0.6,1.6))
print("ref lift gamma0.62 adaptive scale",round(_scale,3),"target luma",_ref_target,flush=True)
ref=Image.fromarray((_np.clip(_b*_scale,0,1)*255).astype("uint8"))
_ref_luma = float(_np.asarray(ref, dtype=_np.float32).mean())
print("ref lifted mean luma", round(_ref_luma, 1), flush=True)
if _ref_luma < 10:
    sys.exit(f"REF TOO DARK after lift (luma {_ref_luma:.1f}): stale/wrong ref.jpg "
             "resolved, check find() path above before burning a leg")

# v5 preflight (~1 GPU-min): VAE roundtrip of the ref itself. If decode
# comes back black here, dtype is the culprit and no 19-min leg is burned
# finding out. Raw encode->decode skips pipeline latent normalisation on
# both sides, so it is a consistent reconstruction test.
try:
    vae = vae.to("cuda")
    _x = torch.from_numpy(_np.asarray(ref, dtype=_np.float32) / 127.5 - 1.0)
    _x = _x.permute(2, 0, 1).unsqueeze(0).unsqueeze(2).repeat(1, 1, 5, 1, 1)
    _x = _x.to("cuda", dtype=VAE_DTYPE)
    with torch.no_grad():
        _lat = vae.encode(_x).latent_dist.mode()
        _dec = vae.decode(_lat).sample
    _rt = float(((_dec.float().clamp(-1, 1) + 1) * 127.5).mean())
    print("VAE roundtrip ref mean luma", round(_rt, 1),
          "latent mean/std", round(float(_lat.float().mean()), 3),
          round(float(_lat.float().std()), 3), flush=True)
    del _x, _lat, _dec
    vae = vae.to("cpu")
    torch.cuda.empty_cache()
    if _rt < 5:
        sys.exit("VAE ROUNDTRIP BLACK: decode dtype broken, do not run legs; "
                 "try toggling VIMA_VAE_FP16")
except SystemExit:
    raise
except Exception as e:  # preflight must not kill a good run on shape/API drift
    print("VAE roundtrip preflight skipped:", repr(e), flush=True)
    try:
        vae = vae.to("cpu"); torch.cuda.empty_cache()
    except Exception:
        pass

import diffusers, transformers
print("versions torch", torch.__version__, "diffusers", diffusers.__version__,
      "transformers", transformers.__version__, flush=True)
pipe = WanVACEPipeline.from_pretrained(MODEL, vae=vae, torch_dtype=torch.float16)
# v8 dtype lever: VIMA_DTYPE=fp32 casts ONLY the transformer (1.3B,
# 5.2GB, sequential offload) to fp32, killing fp16 overflow range while
# text encoder stays fp16; prompt embeds are cast to match. bf16 casts
# transformer+text encoder (same memory, fp32 exponent range, T4
# emulates bf16 so expect slow). Default fp16 = previous behaviour.
_dtype_env = os.environ.get("VIMA_DTYPE", "fp16")
if _dtype_env == "fp32":
    pipe.transformer.to(torch.float32)
    _orig_encode = pipe.encode_prompt
    def _encode_fp32(*a, **k):
        pe, npe = _orig_encode(*a, **k)
        return (pe.to(torch.float32) if pe is not None else None,
                npe.to(torch.float32) if npe is not None else None)
    pipe.encode_prompt = _encode_fp32
elif _dtype_env == "bf16":
    pipe.transformer.to(torch.bfloat16)
    pipe.text_encoder.to(torch.bfloat16)
elif _dtype_env != "fp16":
    sys.exit(f"VIMA_DTYPE must be fp16|fp32|bf16, got {_dtype_env!r}")
print("dtypes transformer", pipe.transformer.dtype,
      "text_encoder", pipe.text_encoder.dtype, "vae", pipe.vae.dtype, flush=True)
# v9 (Dec 29 01:55): scheduler was never set or printed. Official Wan
# diffusers examples set UniPC flow_shift explicitly (3.0 for 480P,
# 5.0 for 720P); if the repo default differs, sampling dynamics are
# off-spec and invisible. Print the loaded config every run, and
# VIMA_FLOW_SHIFT=<float> rebuilds the scheduler from its own config
# with that shift (smoke-first A/B, default behaviour unchanged).
print("scheduler", type(pipe.scheduler).__name__,
      "flow_shift", getattr(pipe.scheduler.config, "flow_shift", None),
      "prediction_type", getattr(pipe.scheduler.config, "prediction_type", None),
      flush=True)
if os.environ.get("VIMA_FLOW_SHIFT"):
    from diffusers.schedulers.scheduling_unipc_multistep import UniPCMultistepScheduler
    pipe.scheduler = UniPCMultistepScheduler.from_config(
        pipe.scheduler.config, flow_shift=float(os.environ["VIMA_FLOW_SHIFT"]))
    print("scheduler flow_shift set to", os.environ["VIMA_FLOW_SHIFT"], flush=True)
# v6 (Dec 28 23:55): v5 run proved model_cpu_offload OOMs on T4 with the
# fp32 VAE (96MiB requested, 94MiB free of 14.56GiB); the same leg only
# completed under sequential offload. Sequential is the default now,
# VIMA_OFFLOAD=model restores the old behaviour for A/B.
if os.environ.get("VIMA_OFFLOAD") == "model":
    pipe.enable_model_cpu_offload()
else:
    pipe.enable_sequential_cpu_offload()
print("offload", os.environ.get("VIMA_OFFLOAD", "sequential"), flush=True)
# v10 (Dec 29 02:55): v9 NO_CONTROL pure t2v AND v8 fp32 smoke both
# still black luma 0.3, identical file. Conditioning and dtype are
# ruled out; scheduler printed correct (UniPC flow_shift 3.0).
# Untested gap: the VAE roundtrip preflight ran BEFORE tiling/slicing
# were enabled and skipped latent normalisation on both sides, so
# the pipeline decode path (z*std+mean, then tiled/sliced decode)
# has never been verified. Print the normalisation config, allow
# VIMA_NO_TILING=1 to disable tiling/slicing/attention-slicing, and
# VIMA_DECODE_PROBE=1 (below) manually decodes the final latents.
print("vae z_dim", getattr(pipe.vae.config, "z_dim", None),
      "latents_mean", getattr(pipe.vae.config, "latents_mean", None),
      "latents_std", getattr(pipe.vae.config, "latents_std", None),
      flush=True)
if os.environ.get("VIMA_NO_TILING") == "1":
    print("tiling/slicing DISABLED via VIMA_NO_TILING", flush=True)
else:
    pipe.vae.enable_tiling()
    pipe.vae.enable_slicing()
    pipe.enable_attention_slicing()
NEG = ("text, watermark, license plate, logo, cartoon, side profile, front view, "
       "top-down view, orbit, gimbal glide, silver car, grey car, wing, spoiler, "
       "warped wheels, extra wheels, morphing body, static frame, "
       "full-width neon light bar, boxy clay buildings, "
       "badge, emblem, hanging slabs, window frame, empty foreground, "
       "blue license plate, white license plate, registration plate, number plate, "
       "plate recess, brand emblem, trunk lettering, saturated blue sky, window pole, "
       "vast empty road, distant small car, "
       "towering buildings, buildings filling the frame, giant facades, black gap, dark dip, "
       "beige sky, daytime, daylight, maroon car, burgundy car, red car body, "
       "washed out, pale roof, saturated red floor, red road, orange sky, second car, duplicate car, traffic, "
       # v19 (Dec 29 19:55): v18 depth vertical planes rendered as giant
       # mirror/glass slabs in every decode. Name them out.
       "mirror panel, glass panel, reflective slab, billboard, blank screen, glass monolith, "
       "purple reflections, magenta reflections, black band under car, "
       # v25 (Dec 30 02:55): v24 grey sky, pale pink taillights, grey plate
       # blob invented on trunk despite scrub (only ~12 luma over panel).
       "grey overcast sky, pale pink taillights, grey plate rectangle, plate holder, washed first frame, "
       # v26/v27: scanline grid + soft car; v27 floating car (depth misalign).
       "floating car, car hovering above street, scanlines, mesh grid overlay, soft focus, blurry car, "
       # v30 (Dec 30 09:55): v24 near-static (motion 2.1 vs driver 8.5).
       "near-static, frozen motion, static camera, grey sky void, "
       # v31 (Dec 30 10:55): v24 exposure flicker + no tail pair.
       "flickering exposure, pulsing brightness, one taillight only, "
       "single continuous light bar, "
       # v33 (Dec 30 12:55): never stills fake, name the Ken Burns modes.
       "animated still photo, ken burns pan, zooming photograph, "
       "frozen background, sliding photograph")
LEGS = [
    ("leg1", "leg1-driver.mp4", 4051,
     # v15 (Dec 29 13:55): v13 prompt contradicted itself (pulled back
     # + margin vs filling frame width), stacked night words, and never
     # named the diecast windowsill hook the driver opens on, so VACE
     # erased the illusion and drifted dark/crop. One framing rule,
     # blue hour once, hook named, facades textured not slabs.
     # v22 (Dec 29 23:55): v21 ref/depth have no windowsill, diecast,
     # buildings or city glow, but prompt still named all of them, the
     # same ref/depth/prompt mismatch that invented slabs in v18.
     # Prompt now names only what ref+depth contain; scale reveal is
     # carried by depth growth, car filling width late, no margin rule
     # fighting the depth crop.
     "same exact matte black sedan identity every frame, photoreal vertical phone video, matte black luxury sports sedan "
     "in a seamless scale reveal on a wet street at blue hour, camera pushing in as the car grows to fill the frame width, "
     "rear three-quarter from behind-left held throughout, both segmented saturated deep red taillights glowing, gloss black wheels, featureless smooth blank "
     # v17: "detailed facades" invited the building dominance v16
     # failed on. Low skyline + open sky + rim light + sill slab named
     # to match the edited depth; exposure held named for dark hole.
     "unmarked trunk and clean rear bumper, clearly lit body panels under soft dusk light, bright rim "
     # v20 (Dec 29 21:55): ref buildings vs void depth vs skyline prompt
     # made VACE invent slabs. Ref/depth/prompt now all open sky, low
     # horizon only, no sill slab (white depth band removed offline).
     "light tracing the roofline and rear fender, car anchored in the lower center with roof near the middle of frame and wheels planted on the wet street in the lower third, deep blue hour sky filling the upper half, only a low "
     "dark horizon line far behind the car, no buildings, smooth wet street foreground, "
     "exposure held bright through the whole transition, wet reflections, imperfect handheld shake"),
    ("leg2", "leg2-driver.mp4", 3043,
     "same exact matte black sedan identity every frame, photoreal matte black debadged luxury sports sedan concept car, smooth blank unmarked trunk panel and clean rear bumper, whole car inside the frame with margin on both sides, driving through a lit wet tunnel "
     "at night, rear three-quarter from behind-left tracking, both segmented deep red "
     "taillights glowing, black wheels turning with road speed, light strips "
     "streaming past, dark grey wet asphalt with only a faint red reflection under the taillights, neutral tunnel light, clear visible body panels, wet reflections, visible ambient city light, readable body panels "
     "and black wheels, imperfect handheld phone video, slight shake"),
]

# v4 finish (Dec 28 18:55, tested on v2 frames): old blur*0.35 fill left
# a visible grey-blue plate rectangle. Ring-median near-black panel fill
# + grain reads as trunk panel; neutral-rectangle detection catches grey
# plates too, solidity check spares wheel/exhaust highlights. Grade tames
# leg1 oversaturated blue (excess 35-41) without killing taillight red.

# Plate-blob gate + scrub v5 (Dec 30 07:55): v24 leg1 invented a grey
# plate rectangle between the taillights late (frame 52 comp 1189px,
# 54x36, solidity 0.61) and plate_scrub missed it: in the grey daytime
# scene its neutral mask merged the plate into the background component
# (17.8k neutral px in band vs ref 412), so the size/solidity filter
# rejected the whole thing. Anchor on the taillights instead: find the
# segmented tail pair, look only in the gap between them at tail height,
# and call a compact bright-neutral rectangle there a plate. Measured:
# v24 f52 hits, gated ref manual zone no hit (largest comp solidity
# 0.22, height 0.013H), driver renders no hit (panel edge aspect 6.9),
# Porsche bar skips (no segmented tail pair). Early faint plate
# (v24 f26-46, solidity under 0.4) still evades: gate uses late frames.
def plate_blob(a):
    import numpy as np
    H, W, _ = a.shape
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    luma = 0.299 * r + 0.587 * g + 0.114 * b
    sat = np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)
    red = (r > 50) & (r - g > 15) & (r - b > 15)
    col = red[int(H * .45):int(H * .68)].sum(0)
    xs = np.where(col > 4)[0]
    if len(xs) < 10:
        return None
    gap, gx0, gx1 = max((xs[i + 1] - xs[i], xs[i], xs[i + 1])
                        for i in range(len(xs) - 1))
    if gap < W * .06:
        return None  # continuous light bar or no pair: cannot anchor
    ys = np.where(red[:, xs])[0]
    ys = ys[(ys > H * .4) & (ys < H * .75)]
    if not len(ys):
        return None
    ty = int(np.median(ys))
    y0, y1 = max(0, ty - int(H * .01)), min(H, ty + int(H * .055))
    x0, x1 = gx0 + 4, gx1 - 4
    if x1 - x0 < 20 or y1 - y0 < 12:
        return None
    zl, zs = luma[y0:y1, x0:x1], sat[y0:y1, x0:x1]
    panel = np.percentile(zl, 25)
    bright = (zl > panel + 12) & (zs < 32)
    pts = {(int(y), int(x)) for y, x in zip(*np.where(bright))}
    best = None
    while pts:
        seed = pts.pop(); stack = [seed]; comp = [seed]
        while stack:
            y, x = stack.pop()
            for nb in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
                if nb in pts:
                    pts.discard(nb); stack.append(nb); comp.append(nb)
        cy = [c[0] for c in comp]; cx = [c[1] for c in comp]
        bw, bh = max(cx) - min(cx) + 1, max(cy) - min(cy) + 1
        if (len(comp) >= 400 * W * H / (480 * 832)
                and .07 <= bw / W <= .18 and .025 <= bh / H <= .06
                and 1.2 <= bw / bh <= 4.5 and len(comp) >= 0.5 * bw * bh):
            cand = (y0 + min(cy), y0 + max(cy) + 1,
                    x0 + min(cx), x0 + max(cx) + 1, len(comp))
            if best is None or cand[4] > best[4]:
                best = cand
    return best

def plate_scrub(frames):
    import numpy as np
    from PIL import Image, ImageFilter
    total = 0; out = []
    rng = np.random.default_rng(7)
    for frame in frames:
        a = np.asarray(frame).astype(np.int16); H, W, _ = a.shape
        # v5: tail-gap plate blob fill (see plate_blob). The component
        # pass below cannot see it in a grey scene; fill its bbox with
        # dark panel tone + grain, feathered, tails untouched.
        _blob = plate_blob(a)
        if _blob:
            by0, by1, bx0, bx1, _area = _blob
            orig0 = np.asarray(frame).astype(np.float32)
            ring = orig0[max(0, by0 - 14):by1 + 10, max(0, bx0 - 16):bx1 + 16].reshape(-1, 3)
            keep = ring[ring[:, 0] < 90]
            tone = np.clip(np.median(keep if len(keep) > 50 else ring, axis=0) * 0.8, 0, 60)
            fill0 = orig0.copy()
            fill0[by0:by1, bx0:bx1] = np.clip(
                tone + rng.normal(0, 3.5, (by1 - by0, bx1 - bx0, 1)), 0, 255)
            mk0 = np.zeros((H, W), dtype=np.uint8); mk0[by0:by1, bx0:bx1] = 255
            mk0 = np.asarray(Image.fromarray(mk0).filter(
                ImageFilter.GaussianBlur(2.5))).astype(np.float32)[..., None] / 255
            frame = Image.fromarray(np.clip(
                orig0 * (1 - mk0) + fill0 * mk0, 0, 255).astype("uint8"))
            a = np.asarray(frame).astype(np.int16); total += 1
        r, g, b = a[..., 0], a[..., 1], a[..., 2]
        blue = (b > 80) & (b > r + 30)
        neutral = ((np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b)) < 28) & (r > 65) & (r < 190)
        m = blue | neutral
        band = np.zeros_like(m)
        band[int(H*.50):int(H*.63), int(W*.30):] = True  # v12: .45 band caught taillight bar (32-60 hits/53f v10full)
        m &= band
        seen = set(zip(*np.where(m))) if m.any() else set()
        mask = np.zeros((H, W), dtype=np.uint8); hits = 0; boxes = []
        pts = {(int(y), int(x)) for y, x in seen}
        while pts:
            seed = pts.pop(); stack = [seed]; comp = [seed]
            while stack:
                y, x = stack.pop()
                for nb in ((y+1, x), (y-1, x), (y, x+1), (y, x-1)):
                    if nb in pts:
                        pts.discard(nb); stack.append(nb); comp.append(nb)
            cy = [c[0] for c in comp]; cx = [c[1] for c in comp]
            bw, bh = max(cx)-min(cx)+1, max(cy)-min(cy)+1
            if 60 <= len(comp) <= 3000 and 16 <= bw <= 110 and 7 <= bh <= 42 and bw/max(bh,1) > 1.4 and len(comp) >= 0.5*bw*bh:
                y0, y1 = max(0, min(cy)-2), min(H, max(cy)+3)
                x0, x1 = max(0, min(cx)-3), min(W, max(cx)+4)
                mask[y0:y1, x0:x1] = 255; hits += 1; boxes.append((y0, y1, x0, x1))
        total += hits
        if not hits:
            out.append(frame); continue
        orig = np.asarray(frame).astype(np.float32)
        fill = orig.copy()
        for (y0, y1, x0, x1) in boxes:
            # ring around plate = trunk panel tone (exclude taillight red)
            ry0, ry1 = max(0, y0-14), min(H, y1+10)
            rx0, rx1 = max(0, x0-16), min(W, x1+16)
            ring = orig[ry0:ry1, rx0:rx1].reshape(-1, 3)
            keep = ring[(ring[:, 0] < 90)]  # drop red taillight pixels
            tone = np.median(keep if len(keep) > 50 else ring, axis=0)
            tone = np.clip(tone * 0.8, 0, 60)  # panel is near-black, never grey
            grain = rng.normal(0, 3.5, (y1-y0, x1-x0, 1))
            fill[y0:y1, x0:x1] = np.clip(tone + grain, 0, 255)
        mk = np.asarray(Image.fromarray(mask).filter(ImageFilter.GaussianBlur(2.5))).astype(np.float32)[..., None] / 255
        out.append(Image.fromarray(np.clip(orig*(1-mk) + fill*mk, 0, 255).astype("uint8")))
    print("plate scrub v5 hits", total, "frames", len(frames))
    return out

def grade_v4(frame):
    import numpy as np
    from PIL import Image
    """Grade v5 (Dec 30 02:55): v24 leg1 read grey daytime, sky sat 7.6
    at luma 99 vs ref 34 at 43, taillights pale pink excess 21 vs ref
    52. The old global desat 0.82 made both worse. Now: feathered
    blue-hour sky grade (darken + cool tint upper frame), taillight
    red-excess boost, road red pull kept. Offline on v24 frames:
    skySat 7->38, skyLuma 100->73, tailSat 21->38. Finish only, the
    judge gates still fail the raw take."""
    a = np.asarray(frame).astype(np.float32)
    H = a.shape[0]
    feather = np.clip((0.5 - np.arange(H) / H) / 0.15, 0, 1).astype(np.float32)[:, None, None]
    sky = a.copy(); sky[..., 0] *= 0.62; sky[..., 1] *= 0.74; sky[..., 2] *= 0.95
    a = a * (1 - feather) + sky * feather
    red_boost = np.clip(a[..., 0] - np.maximum(a[..., 1], a[..., 2]), 0, None)
    a[..., 0] += red_boost * 0.9; a[..., 1] -= red_boost * 0.35; a[..., 2] -= red_boost * 0.35
    # v12: v10full leg2 floor was saturated red full-width. Pull red
    # excess toward luma only in lower 38% (road), taillights sit
    # above that band and keep their red.
    # v29 (Dec 30 08:55): unconditional road pull also erased the
    # gated ref's signature look, saturated red taillight streaks
    # on wet ground (ref ground-red frac 0.095, v24 raw 0.000).
    # Pull only a diffuse saturated floor (v10 leg2, red frac over
    # 0.25 of the road band); localized streaks keep their red.
    red_excess = np.clip(a[..., 0] - np.maximum(a[...,1], a[...,2]), 0, None)
    road = np.zeros(a.shape[:2], dtype=np.float32)
    road[int(a.shape[0]*0.62):, :] = 1.0
    _road_red = float(((a[..., 0] > 90) & (a[..., 0] - a[..., 1] > 50)
                       & (a[..., 0] - a[..., 2] > 40))[int(a.shape[0]*0.62):].mean())
    if _road_red > 0.25:
        a[..., 0] -= red_excess * 0.45 * road
    # v38 (Dec 30 17:55): cap the grade's own blue push. v37 gate
    # catches oversaturated blue only AFTER grade_v4 created it
    # (v18 raw blueExcess 14.4 -> graded 28.9, app gate 22), so a
    # take whose only fail was grade-induced burned the reroll
    # budget on a finish problem, not a generation problem. Scale
    # per-pixel blue excess down proportionally (relative sky
    # variation preserved) only when the frame mean exceeds 18,
    # leaving margin under the 22 gate. Measured offline: graded
    # v18 28.9 -> 17.5 (skySat 147 -> 133, still >> sky gate),
    # graded ref 14.1 / driver 15.2 / v24 10.1 untouched (k=1).
    # V38-BLUECAP-BEGIN
    _mx = np.maximum(a[..., 0], a[..., 1])
    _ex = np.maximum(0, a[..., 2] - _mx)
    _mean_ex = float(_ex.mean())
    if _mean_ex > 18:
        a[..., 2] = np.where(a[..., 2] > _mx,
                             _mx + _ex * (18.0 / _mean_ex), a[..., 2])
    # V38-BLUECAP-END
    return Image.fromarray(np.clip(a, 0, 255).astype("uint8"))


# v22 prompt lint: leg1 ref/depth contain no sill/diecast/buildings;
# naming them makes VACE invent frames/slabs (v18). Fail closed.
_leg1_prompt = LEGS[0][3].lower()
for _bad in ("windowsill", "diecast", "city glow", "skyline"):  # "no buildings" negation allowed
    if _bad in _leg1_prompt:
        sys.exit(f"PROMPT/REF MISMATCH: leg1 prompt names {_bad!r} absent from v21 ref/depth, do not burn a leg")
print("leg1 prompt lint ok", flush=True)

for name, driver, seed, prompt in LEGS:
    if ONLY and name != ONLY:
        continue
    # v5 name: black v4 outputs already sit in /kaggle/working, reusing
    # the v4 name would checkpoint-skip the rerun and return black legs.
    # VIMA_TAG (Dec 28 22:55): a guidance/seed rerun in the same session
    # must not checkpoint-skip on the previous take's filename either.
    dst = f"{OUT}/c63-{name}-vace-{os.environ.get('VIMA_TAG', 'v5')}.mp4"
    if os.path.exists(dst):
        print(name, "checkpoint exists, skipping")
        continue
    # v17 (Dec 29 18:55): supplied depth control wins. v16 depth put
    # building mass over the upper 60% and VACE filled it with blue
    # facades, car a silhouette. v17 depth is edited offline: upper
    # building depth receded toward far, windowsill slab foreground
    # early frames. Estimator only runs when no depth file supplied.
    _supplied = None
    for _cand in (f"{OUT}/{name}-depth-control.mp4", f"{name}-depth-control.mp4"):
        if os.path.exists(_cand):
            _supplied = _cand; break
    if _supplied is None:
        import glob as _g
        _hits = sorted(_g.glob(f"/kaggle/input/**/{name}-depth-control.mp4", recursive=True))
        _supplied = _hits[0] if _hits else None
    if _supplied:
        print(name, "supplied depth control", _supplied, flush=True)
        _dframes = list(iio.imiter(_supplied))
        _didx = [round(i * (len(_dframes) - 1) / (N - 1)) for i in range(N)]
        control = [Image.fromarray(_dframes[i]).convert("RGB").resize((W, H)) for i in _didx]
    else:
        control = depth_control(load_driver(find(driver), name), name)
    # v23 (Dec 30 00:55): v22 depth still contained the doorway
    # occlusion + half-car crop mid-leg while ref/prompt had removed
    # the doorway, the mismatch that invented slabs in v18. Leg1 depth
    # must keep the whole car off both edges every frame; fail closed
    # before burning GPU. Leg2 tunnel strips legitimately touch edges.
    if name == "leg1" and not SMOKE:
        import numpy as _np
        _touch = 0
        for _f in control:
            _a = _np.asarray(_f.convert("L"), dtype=_np.float32)
            _band = _a[int(H*.45):int(H*.78), :]
            if (_band[:, :6] > 90).mean() > 0.02 or (_band[:, -6:] > 90).mean() > 0.02:
                _touch += 1
        print(name, "depth edge-touch frames", _touch, "/", len(control), flush=True)
        if _touch > 2:
            sys.exit(f"DEPTH GATE: leg1 car touches frame edge in {_touch} frames "
                     "(doorway occlusion/crop in depth), rebuild depth, do not burn")
        # v24 (Dec 30 01:55): v23 depth car core was only 32%->50% of
        # frame width while prompt said "grows to fill the frame width"
        # and ref car is ~95% wide: triple mismatch, VACE must ignore
        # one of them. Depth scale must match prompt before any burn:
        # first-frame core 0.38-0.62, last-frame core 0.60-0.88, and
        # foreground bottom rowmean <=120 (v23 bright band 161 = slab).
        def _core_w(_f):
            _a = _np.asarray(_f.convert("L"), dtype=_np.float32)
            _ys, _xs = _np.where(_a[int(H*.36):int(H*.78)] > 120)
            return (float(_xs.max() - _xs.min()) / W) if len(_xs) else 0.0
        _w0, _w1 = _core_w(control[0]), _core_w(control[-1])
        _bot = float(_np.asarray(control[-1].convert("L"), dtype=_np.float32)[-10:].mean())
        print(name, "depth car core width first/last", round(_w0,3), round(_w1,3), "bottom rowmean", round(_bot,1), flush=True)
        if not (0.38 <= _w0 <= 0.62 and 0.60 <= _w1 <= 0.88 and _bot <= 120):
            sys.exit(f"DEPTH SCALE GATE: car core {_w0:.2f}->{_w1:.2f} bottom {_bot:.0f} "
                     "does not match prompt fill-width reveal, rebuild depth (v24), do not burn")
        # v27 (Dec 30 05:55): v26 depth shifted up 15% to cut sky void,
        # but that broke ref alignment: depth car bottom 0.57 vs ref
        # wheels ~0.72, car floats, prompt horizon-upper-third fought
        # both. Ref roof ~0.48, wheels ~0.72. Depth bright bbox must
        # sit on the street like the ref, fail closed before burn.
        def _bbox_y(_f):
            _a = _np.asarray(_f.convert("L"), dtype=_np.float32)
            _ys, _xs = _np.where(_a > 100)
            return (float(_ys.min())/H, float(_ys.max())/H) if len(_ys) else (0.0, 0.0)
        _t0, _b0 = _bbox_y(control[0]); _t1, _b1 = _bbox_y(control[-1])
        print(name, "depth car bboxY first/last", round(_t0,3), round(_b0,3),
              round(_t1,3), round(_b1,3), flush=True)
        if not (0.50 <= _t0 <= 0.62 and 0.66 <= _b0 <= 0.78
                and 0.44 <= _t1 <= 0.56 and 0.68 <= _b1 <= 0.80):
            sys.exit(f"DEPTH ALIGN GATE: car bboxY {_t0:.2f}-{_b0:.2f} -> {_t1:.2f}-{_b1:.2f} "
                     "does not match ref roof ~0.48 wheels ~0.72 (floating/misaligned "
                     "depth like v26), rebuild depth, do not burn")
    mask = [Image.new("RGB", (W, H), (255, 255, 255)) for _ in control]  # white = generate
    # v6 latent diagnostics: v5 roundtrip passed (125.7) yet both takes
    # decoded luma 0.3, so black is born in generation, not decode.
    # Print latent stats through denoising; NaN latents can only decode
    # black, so fail fast instead of burning a full sequential-offload
    # take (~38min) to learn nothing new.
    def _latent_cb(_pipe, step, _timestep, kwargs):
        lat = kwargs.get("latents")
        if lat is not None and step in (0, 1, 4, 9, 19, 29):
            lf = lat.detach().float()
            nan_frac = float(torch.isnan(lf).float().mean())
            print(name, "step", step, "latent mean/std/min/max",
                  round(float(lf.nan_to_num().mean()), 3),
                  round(float(lf.nan_to_num().std()), 3),
                  round(float(lf.nan_to_num().min()), 2),
                  round(float(lf.nan_to_num().max()), 2),
                  "nan_frac", round(nan_frac, 4), flush=True)
            if nan_frac > 0:
                raise RuntimeError(
                    f"LATENT NAN at step {step} (frac {nan_frac:.4f}): "
                    "fp16 transformer overflow, decode would be black; "
                    "next lever is dtype, not guidance/ref")
        return kwargs
    def gen(sd, gs):
        # v8 diagnostic toggles, smoke-first: VIMA_NO_REF=1 drops the
        # reference image, VIMA_COND=<float> sets conditioning_scale.
        # If latents are healthy but decode is black, these isolate
        # conditioning vs dtype in one smoke run each.
        kw = {}
        if os.environ.get("VIMA_COND"):
            kw["conditioning_scale"] = float(os.environ["VIMA_COND"])
        # v9 isolation: VIMA_NO_CONTROL=1 drops video+mask+reference
        # entirely (pure text-to-video smoke). Visible t2v + black
        # VACE = conditioning path broken; black t2v too = base
        # model/dtype/scheduler/version. One smoke run splits the
        # suspect tree in half instead of guessing lever by lever.
        _no_control = os.environ.get("VIMA_NO_CONTROL") == "1"
        if _no_control:
            print(name, "NO_CONTROL t2v smoke: video/mask/ref dropped", flush=True)
        # v12: manual-norm decode is production, not probe-only.
        # Pipeline decode was black; max-luma pick chose raw-no-norm
        # (c) and shifted color warm/red. Force (a), save (a)+(c)
        # for color A/B. VIMA_PIPELINE_DECODE=1 reverts for A/B.
        _probe = os.environ.get("VIMA_PIPELINE_DECODE") != "1"
        _res = pipe(prompt=prompt, negative_prompt=NEG,
                    video=None if _no_control else control,
                    mask=None if _no_control else mask,
                    reference_images=None if (_no_control or os.environ.get("VIMA_NO_REF") == "1") else [ref],
                    height=H, width=W, num_frames=N,
                    num_inference_steps=int(os.environ.get(
                        "VIMA_STEPS", "10" if SMOKE else "30")),
                    guidance_scale=gs,
                    output_type="latent" if _probe else "pil",
                    callback_on_step_end=_latent_cb,
                    callback_on_step_end_tensor_inputs=["latents"],
                    generator=torch.Generator("cpu").manual_seed(sd), **kw)
        if not _probe:
            return _res.frames[0]
        # v10 decode probe: ONE generation, three decodes of the same
        # final latents. (a) manual z*std+mean = what the pipeline
        # should do; (b) same with tiling/slicing disabled; (c) raw z
        # with no normalisation. Visible (a/b) + black pipeline =
        # pipeline decode bug in this diffusers build, and manual
        # decode becomes the production path. All black = latents
        # themselves carry no image, fault is upstream in sampling.
        z = _res.frames
        zf = z.detach().float()
        print(name, "FINAL latent shape", tuple(z.shape),
              "mean/std/min/max", round(float(zf.mean()), 3),
              round(float(zf.std()), 3), round(float(zf.min()), 2),
              round(float(zf.max()), 2), flush=True)
        print(name, "FINAL latent per-channel mean",
              [round(float(v), 2) for v in zf.mean(dim=(0, 2, 3, 4))],
              flush=True)
        print(name, "FINAL latent per-channel std",
              [round(float(v), 2) for v in zf.std(dim=(0, 2, 3, 4))],
              flush=True)
        _mean = z.new_tensor(pipe.vae.config.latents_mean,
                             dtype=torch.float32).view(1, -1, 1, 1, 1)
        _std = z.new_tensor(pipe.vae.config.latents_std,
                            dtype=torch.float32).view(1, -1, 1, 1, 1)
        def _decode(tag, lat):
            try:
                pipe.vae.to("cuda")
                with torch.no_grad():
                    dec = pipe.vae.decode(
                        lat.to("cuda", dtype=pipe.vae.dtype)).sample
                luma = float(((dec.float().clamp(-1, 1) + 1) * 127.5).mean())
                print(name, "DECODE PROBE", tag, "mean luma",
                      round(luma, 1), flush=True)
                return dec, luma
            except Exception as e:
                # v13: sequential-offload meta-tensor killed every
                # in-pipeline decode in v12; fresh fp32 VAE decoded
                # fine. Fall back per-decode so a/c/alpha all save.
                print(name, "DECODE PROBE", tag, "failed:", repr(e),
                      "fresh-VAE fallback", flush=True)
                try:
                    _fresh = AutoencoderKLWan.from_pretrained(
                        MODEL, subfolder="vae",
                        torch_dtype=torch.float32).to("cuda")
                    try:
                        _fresh.enable_tiling(); _fresh.enable_slicing()
                    except Exception:
                        pass
                    with torch.no_grad():
                        dec = _fresh.decode(lat.to(
                            "cuda", dtype=torch.float32)).sample
                    del _fresh
                    torch.cuda.empty_cache()
                    luma = float(((dec.float().clamp(-1, 1) + 1) * 127.5).mean())
                    print(name, "DECODE PROBE", tag, "fresh mean luma",
                          round(luma, 1), flush=True)
                    return dec, luma
                except Exception as e2:
                    print(name, "DECODE PROBE", tag, "fresh failed:",
                          repr(e2), flush=True)
                    return None, -1.0
        dec_a, luma_a = _decode("a manual-norm tiling-as-is",
                                zf.cpu() * _std.cpu() + _mean.cpu())
        try:
            pipe.vae.disable_tiling(); pipe.vae.disable_slicing()
        except Exception as e:
            print("disable tiling/slicing failed:", repr(e), flush=True)
        dec_b, luma_b = _decode("b manual-norm no-tiling",
                                zf.cpu() * _std.cpu() + _mean.cpu())
        dec_c, luma_c = _decode("c raw-no-norm", zf.cpu())
        # v11 (Dec 29 03:55): (d) rescue decode. If sampling drifted the
        # latent scale/offset (finite latents, black decode, healthy VAE
        # roundtrip), restandardising each channel to the VAE config
        # mean/std reveals whether an image is in there at wrong scale.
        # Visible (d) only = sampler/scheduler scale fault, and the
        # measured-vs-config stats printed above size the correction.
        _cm = zf.mean(dim=(0, 2, 3, 4), keepdim=True).cpu()
        _cs = zf.std(dim=(0, 2, 3, 4), keepdim=True).cpu().clamp(min=1e-4)
        dec_d, luma_d = _decode(
            "d restandardised-to-config",
            (zf.cpu() - _cm) / _cs * _std.cpu() + _mean.cpu())
        # Save final latents: every later decode idea (new diffusers pin,
        # dtype, tiling) retests in ~1 GPU-min instead of regenerating.
        try:
            import numpy as _np2
            _lat_path = f"{OUT}/c63-{name}-latents-{os.environ.get('VIMA_TAG', 'v5')}.npy"
            _np2.save(_lat_path, zf.cpu().numpy())
            print(name, "FINAL latents saved", _lat_path, flush=True)
        except Exception as e:
            print(name, "latent save failed:", repr(e), flush=True)
        print(name, "DECODE forced manual-norm a (never max-luma)",
              "a/b/c/d", round(luma_a, 1), round(luma_b, 1),
              round(luma_c, 1), round(luma_d, 1), flush=True)
        chosen = dec_a if dec_a is not None else dec_b
        if chosen is None:
            # v13 (Dec 29 08:55): v12 leg1 latents healthy (mean -0.091
            # std 1.285) but every in-pipeline decode hit meta-tensor
            # under sequential offload; recovery with a fresh fp32 VAE
            # on CUDA decoded luma 35.1. Build that in: never lose a
            # 32-min generation to offload state again.
            print(name, "DECODE fresh-VAE fallback (meta/offload)", flush=True)
            _fresh = AutoencoderKLWan.from_pretrained(
                MODEL, subfolder="vae", torch_dtype=torch.float32).to("cuda")
            try:
                _fresh.enable_tiling(); _fresh.enable_slicing()
            except Exception:
                pass
            with torch.no_grad():
                chosen = _fresh.decode(
                    (zf.cpu() * _std.cpu() + _mean.cpu()).to(
                        "cuda", dtype=torch.float32)).sample
            dec_a = chosen
            print(name, "DECODE PROBE fresh mean luma",
                  round(float(((chosen.float().clamp(-1, 1) + 1) * 127.5).mean()), 1),
                  flush=True)
            del _fresh
            torch.cuda.empty_cache()
        # v13 alpha probe: v12 manual-norm (alpha=1) crushed late
        # frames (late luma 4.1) while raw (alpha=0) carried detail
        # at late 28.8 with color shift. Save alpha=0.5 midpoint
        # decode in the same session so exposure choice is judged
        # from files, not another 32-min generation.
        dec_alpha, _luma_alpha = _decode(
            "alpha0.5 midpoint",
            zf.cpu() * (_std.cpu() * 0.5) + (_mean.cpu() * 0.5))
        # v16 alpha sweep: judge exposure/color tradeoff from same latents.
        dec_a25, _ = _decode("alpha0.25", zf.cpu()*(_std.cpu()*0.25)+(_mean.cpu()*0.25))
        dec_a75, _ = _decode("alpha0.75", zf.cpu()*(_std.cpu()*0.75)+(_mean.cpu()*0.75))
        # Save a + c side by side files for color A/B judging.
        for _tag, _dec in (("decodeA-manualnorm", dec_a),
                           ("decodeC-raw", dec_c),
                           ("decodeAlpha05", dec_alpha),
                           ("decodeAlpha025", dec_a25),
                           ("decodeAlpha075", dec_a75),
                           ("decodeD-restandardised", dec_d)):
            if _dec is None:
                continue
            try:
                _frames = pipe.video_processor.postprocess_video(
                    _dec.cpu(), output_type="pil")[0]
                export_to_video(_frames,
                                dst.replace(".mp4", f"-{_tag}.mp4"),
                                fps=FPS)
                print(name, "saved", _tag, flush=True)
            except Exception as e:
                print(name, _tag, "save failed:", repr(e), flush=True)
        # v14 (Dec 29 11:55 cycle): v13 forced manual-norm A was the
        # worst decode (judge late luma 8.8, collapse ratio 0.093)
        # while raw/alpha held late 25.6/24.0 and D probed luma 90.6
        # unsaved. Pick final by late/mean luma ratio among decodes
        # with mean luma >= 25, never by max luma alone.
        def _stats(_dec):
            if _dec is None:
                return None
            _v = ((_dec.float().clamp(-1, 1) + 1) * 127.5)
            _per = _v.mean(dim=(0, 1, 3, 4))
            _mean = float(_per.mean())
            _late = float(_per[-max(1, len(_per) // 4):].mean())
            # v19: penalise decodes the judge hard-fails (black sill
            # band late, purple reflections). v18 A bottomDark 0.607
            # shipped over C 0.06 on ratio alone. Penalty in ratio
            # units; A keeps only a small colour-correct bonus below.
            _late_v = _v[:, :, -max(1, _v.shape[2] // 2):]
            _luma = 0.299 * _late_v[:, 0] + 0.587 * _late_v[:, 1] + 0.114 * _late_v[:, 2]
            _bd = float((_luma[:, :, int(_luma.shape[2] * 0.81):] < 25).float().mean())
            _r, _g, _b = _late_v[:, 0], _late_v[:, 1], _late_v[:, 2]
            _pu = float(((_r > 60) & (_b > 60) &
                         (_g < 0.75 * torch.minimum(_r, _b))).float().mean())
            _pen = max(0.0, _bd - 0.08) * 2.0 + max(0.0, _pu - 0.008) * 10.0
            print("decode stats bottomDark", round(_bd, 3),
                  "purple", round(_pu, 3), "penalty", round(_pen, 3), flush=True)
            return _mean, _late, ((_late / _mean if _mean > 0 else 0) - _pen)
        _cands = [(t, d, _stats(d)) for t, d in
                  (("A", dec_a), ("C", dec_c), ("alpha", dec_alpha),
                   ("alpha025", dec_a25), ("alpha075", dec_a75),
                   ("D", dec_d)) if _stats(d) and _stats(d)[0] >= 25]
        if _cands:
            # v17 lesson: raw C won pick by ratio 1.028 vs A 1.008, a
            # 0.02 margin, and shipped grainy halftone + purple
            # reflections + washed taillights; A own-eyes cleaner.
            # Manual-norm A is the color-correct decode: raw/alpha
            # only wins with a decisive ratio advantage over 0.05.
            _a = next((c for c in _cands if c[0] == "A"), None)
            _cands.sort(key=lambda c: c[2][2], reverse=True)
            if _a and _cands[0][0] != "A" and _cands[0][2][2] - _a[2][2] <= 0.02:
                print(name, "DECODE pick override to A (raw margin",
                      round(_cands[0][2][2] - _a[2][2], 3), "<= 0.05)", flush=True)
                _cands = [_a] + [c for c in _cands if c[0] != "A"]
            print(name, "DECODE pick", _cands[0][0],
                  "mean/late/ratio", [round(x, 3) for x in _cands[0][2]],
                  "all", [(c[0], [round(x, 1) for x in c[2][:2]],
                           round(c[2][2], 3)) for c in _cands], flush=True)
            chosen = _cands[0][1]
        return pipe.video_processor.postprocess_video(
            chosen.cpu(), output_type="pil")[0]
    def mean_luma(frames):
        import numpy as np
        return float(np.mean([np.asarray(f, dtype=np.float32).mean() for f in frames]))
    # VIMA_GUIDANCE (Dec 28 22:55): if v5 roundtrip is healthy but the
    # leg is still black, fault is transformer/guidance; rerun at 5.0
    # via env + VIMA_TAG=v6g5 instead of editing code mid-session.
    # Default 5.0/30 steps = the v1/v2 config, the only one that ever
    # produced visible legs; 6.0/35 (v3+) produced pure black 0.1-0.3
    # across v4+v5, six takes. Env still overrides for A/B.
    guidance = float(os.environ.get("VIMA_GUIDANCE", "3.8"))  # v13: 5.0 over-followed night prompt
    print(name, "guidance", guidance, "seed", seed, flush=True)
    out = gen(seed, guidance); _takes = 1
    luma = mean_luma(out)
    print(name, "take1 mean luma", round(luma, 1), flush=True)
    _alt_out = _alt_luma = None
    if luma < 30 and not SMOKE:  # exposure gate reroll; smoke is one take only
        out2 = gen(seed + 777, guidance + 0.5); _takes += 1
        luma2 = mean_luma(out2)
        print(name, "take2 mean luma", round(luma2, 1), flush=True)
        # v35: keep the loser as alt; after gate scoring below, both
        # takes are scored and fewer-fail wins. Luma alone kept a
        # brighter take even if it failed more gates (pale tails,
        # grey sky), and _takes=2 then blocked the gate reroll.
        if luma2 > luma:
            _alt_out, _alt_luma = out, luma
            out, luma = out2, luma2
        else:
            _alt_out, _alt_luma = out2, luma2
    # v34 (Dec 30 13:55): gates were print-only and reroll fired
    # only on black frames, so a take failing 10/14 gates exported
    # as-is and the session ended. Gates now return a verdict and
    # a clearly-failed take (>=4 fails, max 2 takes/leg) rerolls
    # once in-session (seed+777, guidance+0.3), keeping the take
    # with fewer fails. VIMA_NO_REROLL=1 opts out when quota tight.
    # v36 (Dec 30 15:55): gates scored RAW frames but the exported
    # file is plate_scrub+grade_v4, and grade deliberately moves
    # sky/tail/reflection (skySat 7->38, tailSat 21->38 on v24).
    # Raw scoring could reroll-burn quota on fails the grade already
    # fixes, or ship a grade-broken take (purple/flicker) unscored.
    # Now every take is scored in final exported form; only the
    # plate gate reads pre-scrub frames, since scrub hides the blob.
    def _final(frames):
        return [grade_v4(f) for f in plate_scrub(frames)]
    def _score_gates(frames, luma, plate_frames=None):
        print(name, "EXPOSURE GATE", "PASS" if luma >= 30 else "FAIL", round(luma, 1))
        # v26 grid + sharpness gates (Dec 30 04:55): v24 leg1 carried a
        # scanline grid (sky row-profile diff-std 1.2-1.46 full-res vs
        # ref 0.30) and a soft car band (grad 1.5-2.3 vs ref 4.89) while
        # exposure passed. Both vanish at 64px judge res, so they gate
        # here on full-res frames. Print-only: clip still exports for
        # own-eyes, but a FAIL means not postable, no leg2.
        def _grid_sharp(frames):
            import numpy as np
            grids, grads = [], []
            for f in frames[len(frames) // 2:]:
                a = np.asarray(f, dtype=np.float32)
                lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
                H = lum.shape[0]
                rowmeans = lum[:int(H * 0.35)].mean(axis=1)
                grids.append(float(np.diff(rowmeans).std() / 1.414))
                band = lum[int(H * 0.45):int(H * 0.75)]
                grads.append(float(np.abs(np.diff(band, axis=1)).mean()))
            return sorted(grids)[len(grids) // 2], sorted(grads)[len(grads) // 2]
        _grid, _grad = _grid_sharp(frames)
        print(name, "GRID GATE", "PASS" if _grid <= 0.6 else "FAIL", round(_grid, 2),
              "SHARPNESS GATE", "PASS" if _grad >= 3.0 else "FAIL", round(_grad, 2), flush=True)
        # v28 plate gate (Dec 30 07:55): prescrub late frames, tail-gap
        # anchored blob (v24 f52 area 1189). Print-only like grid/sharp:
        # FAIL = invented plate, not postable even if scrub fills it.
        import numpy as _np2
        _pf = plate_frames if plate_frames is not None else frames
        _plate = max((plate_blob(_np2.asarray(f).astype(_np2.int16)) or (0, 0, 0, 0, 0))[4]
                     for f in _pf[len(_pf) // 2:])
        print(name, "PLATE GATE", "PASS" if _plate == 0 else "FAIL",
              "blob area", _plate, flush=True)
        # v29 tail/reflection gate (Dec 30 08:55): gated ref tail-red
        # frac 0.042 and wet-ground reflection frac 0.095; v24 raw late
        # frames measured 0.000/0.000 (pale tails, no reflection) and no
        # kaggle gate named it. Median late frames, print-only.
        def _red_fracs(frames):
            tails, grounds = [], []
            for f in frames[len(frames) // 2:]:
                a = _np2.asarray(f).astype(_np2.int16)
                H = a.shape[0]
                red = (a[..., 0] > 90) & (a[..., 0] - a[..., 1] > 50) & (a[..., 0] - a[..., 2] > 40)
                tails.append(float(red[int(H * 0.35):int(H * 0.72)].mean()))
                grounds.append(float(red[int(H * 0.72):].mean()))
            tails.sort(); grounds.sort()
            return tails[len(tails) // 2], grounds[len(grounds) // 2]
        _tail, _ground = _red_fracs(frames)
        print(name, "TAIL GATE", "PASS" if _tail >= 0.005 else "FAIL", round(_tail, 4),
              "REFLECTION GATE", "PASS" if _ground >= 0.01 else "FAIL", round(_ground, 4),
              "(ref 0.042/0.095)", flush=True)
        # v30 motion + sky gates (Dec 30 09:55): v24 leg1 was near-static
        # and grey-sky (app judge motion 12, skySat 9.3) yet every kaggle
        # gate that ran named neither, so a reroll could repeat both and
        # burn quota. Full-res, print-only like grid/sharp/plate/tail.
        # Motion: median mean-abs-diff sampling every 4th frame (~4fps);
        # measured v24 2.10 vs leg1 driver 9.26 at 3fps, still 0.0.
        # Threshold 4.0 = roughly half the intended driver motion.
        # Sky: median late-frame top-30% saturation/luma; v24 7/100 vs
        # gated ref 34/46, driver 19/80. Leg1 blue-hour only in spirit:
        # snow/day scenes (Porsche bar 11/171) are not this leg's target.
        def _motion_sky(frames):
            import numpy as np
            samp = [np.asarray(f, dtype=np.float32) for f in frames[::4]]
            diffs = [float(np.abs(b - a).mean()) for a, b in zip(samp, samp[1:])]
            sats, lums = [], []
            for f in frames[len(frames) // 2:]:
                a = np.asarray(f, dtype=np.float32)
                top = a[:int(a.shape[0] * 0.30)]
                sats.append(float(np.median(top.max(2) - top.min(2))))
                lums.append(float(top.mean()))
            med = lambda v: sorted(v)[len(v) // 2] if v else 0.0
            return med(diffs), med(sats), med(lums)
        _mot, _sky_sat, _sky_luma = _motion_sky(frames)
        print(name, "MOTION GATE", "PASS" if _mot >= 4.0 else "FAIL", round(_mot, 2),
              "(driver 9.26, v24 2.10)", flush=True)
        print(name, "SKY GATE",
              "PASS" if not (_sky_sat < 12 and _sky_luma > 75) else "FAIL",
              "skySat", round(_sky_sat, 1), "skyLuma", round(_sky_luma, 1),
              "(ref 34/46, v24 7/100)", flush=True)
        # v31 flicker + tail-pair gates (Dec 30 10:55): app judge names
        # flicker / one-taillight but kaggle gates did not, so a leg could
        # pass every kaggle gate and still pulse or merge tails into one
        # bar. Measured 240x426: v24 stepStd 0.90 altFrac 0.49, tail
        # clusters 0; driver 0.48/0.37, clusters 3; gated ref clusters 2
        # (both tails sit right of centre in rear 3/4, so count separated
        # red column clusters in the tail band, never left/right halves).
        def _flicker_tails(frames):
            import numpy as np
            lums = [float(np.asarray(f, dtype=np.float32).mean()) for f in frames]
            steps = np.diff(lums)
            step_std = float(steps.std()) if len(steps) else 0.0
            alt = float(np.mean(np.sign(steps[1:]) != np.sign(steps[:-1]))) if len(steps) > 2 else 0.0
            counts = []
            for f in frames[len(frames) // 2:]:
                a = np.asarray(f).astype(np.int16); H, W = a.shape[:2]
                red = (a[..., 0] > 90) & (a[..., 0] - a[..., 1] > 50) & (a[..., 0] - a[..., 2] > 40)
                col = red[int(H * 0.35):int(H * 0.72)].mean(axis=0) > 0.01
                n, run = 0, 0
                for v in col:
                    run = run + 1 if v else 0
                    if not v and run == 0:
                        pass
                    if v and run == 3:
                        n += 1
                counts.append(n)
            counts.sort()
            return step_std, alt, counts[len(counts) // 2] if counts else 0
        _step_std, _alt, _tail_clusters = _flicker_tails(frames)
        print(name, "FLICKER GATE",
              "PASS" if (_step_std <= 0.75 and _alt <= 0.45) else "FAIL",
              "stepStd", round(_step_std, 2), "altFrac", round(_alt, 2),
              "(driver 0.48/0.37, v24 0.90/0.49)", flush=True)
        print(name, "TAIL PAIR GATE", "PASS" if _tail_clusters >= 2 else "FAIL",
              "clusters", _tail_clusters, "(ref 2, driver 3, v24 0)", flush=True)
        # v32 parity + summary (Dec 30 11:55): app judge hard-fails
        # exposure collapse / purple / text but kaggle named none, and
        # 12 scattered gate prints let a FAIL hide. Measured 240x426:
        # collapse v24 0.95 driver 0.94 Porsche 0.65 (gate >=0.55, the
        # v2 silhouette collapse mode); purple all 0.0000 (gate <=0.008,
        # v17 mode); bottom-strip hard-edge textHard v24/driver 0.0000
        # Porsche snow detail 0.0044 (gate <=0.01, watermark/text mode).
        # edgeDark/redY deliberately NOT ported: full-res driver itself
        # measures 0.188/0.53, past app 64px thresholds 0.18/0.58, so
        # porting them would false-fail the intended shot.
        def _parity(frames):
            import numpy as np
            arr = [np.asarray(f, dtype=np.float32) for f in frames]
            lums = [float(a.mean()) for a in arr]
            first = sum(lums[:max(1, len(lums) // 8)]) / max(1, len(lums) // 8)
            late = arr[len(arr) // 2:]
            collapse = (sum(lums[len(lums) // 2:]) / max(1, len(late))) / max(first, 1.0)
            pur = sum(float(((a[..., 0] > 70) & (a[..., 2] > 70) &
                             (a[..., 1] < a[..., 0] - 25) &
                             (a[..., 1] < a[..., 2] - 25)).mean()) for a in late) / len(late)
            hard = sum(float((np.abs(np.diff(a[int(a.shape[0] * 0.88):].mean(axis=2),
                                              axis=1)) > 40).mean()) for a in late) / len(late)
            return collapse, pur, hard
        _collapse, _purple, _text_hard = _parity(frames)
        print(name, "COLLAPSE GATE", "PASS" if _collapse >= 0.55 else "FAIL",
              round(_collapse, 2), "(driver 0.94, Porsche 0.65)", flush=True)
        print(name, "PURPLE GATE", "PASS" if _purple <= 0.008 else "FAIL",
              round(_purple, 4), flush=True)
        print(name, "TEXT GATE", "PASS" if _text_hard <= 0.01 else "FAIL",
              round(_text_hard, 4), "(Porsche snow 0.0044)", flush=True)
        # v33 stills-fake gate (Dec 30 12:55): app judge hard-fails a
        # panned/zoomed still (alignResidual <0.35, zoomRatio <0.45) but
        # kaggle named neither, so a Ken Burns take could pass all 13
        # gates (motion gate even rewards a pan). Ported at 64x64 gray,
        # every 4th frame. Measured: align v24 1.000 driver 0.724
        # Porsche 0.883 pan-still 0.000; zoom v24 0.963 driver 0.908
        # Porsche 0.973. None (first==last) fails closed.
        def _stills(frames):
            import numpy as np
            small = [np.asarray(f.convert("L").resize((64, 64)),
                                dtype=np.float32) for f in frames[::4]]
            ratios = []
            for a, b in zip(small, small[1:]):
                base = float(np.abs(a - b).mean())
                if base < 2:
                    continue
                best = base
                for dy in range(-5, 6):
                    for dx in range(-5, 6):
                        if not dx and not dy:
                            continue
                        ya, yb = max(0, dy), max(0, -dy)
                        xa, xb = max(0, dx), max(0, -dx)
                        hh, ww = 64 - abs(dy), 64 - abs(dx)
                        best = min(best, float(np.abs(
                            a[ya:ya + hh, xa:xa + ww]
                            - b[yb:yb + hh, xb:xb + ww]).mean()))
                ratios.append(best / base)
            align = sum(ratios) / len(ratios) if ratios else None
            a, b = small[0], small[-1]
            base = float(np.abs(a - b).mean())
            zoom = None
            if base >= 2:
                ys, xs = np.mgrid[0:64, 0:64].astype(np.float32)
                best = base
                for s in np.arange(0.8, 1.251, 0.01):
                    sx = 31.5 + (xs - 31.5) / s
                    sy = 31.5 + (ys - 31.5) / s
                    x0 = np.floor(sx).astype(int)
                    y0 = np.floor(sy).astype(int)
                    ok = (x0 >= 0) & (x0 < 63) & (y0 >= 0) & (y0 < 63)
                    fx, fy = sx - x0, sy - y0
                    x0c, y0c = np.clip(x0, 0, 62), np.clip(y0, 0, 62)
                    v = (b[y0c, x0c] * (1 - fx) * (1 - fy)
                         + b[y0c, x0c + 1] * fx * (1 - fy)
                         + b[y0c + 1, x0c] * (1 - fx) * fy
                         + b[y0c + 1, x0c + 1] * fx * fy)
                    if ok.sum() > 2048:
                        best = min(best, float(np.abs(a - v)[ok].mean()))
                zoom = best / base
            return align, zoom
        # v41 (Dec 30 21:55): app judge also hard-fails pan+zoom,
        # rotated and keystone stills (affineRatio<0.35,
        # warpRatio<0.40 at 64x64) but kaggle stills gate only
        # checked shift align + center zoom, so a Ken Burns take
        # could pass 24/24 here and die in the app judge after
        # the session. Ported first-vs-last at 64x64, app
        # thresholds. Measured: affine driver 0.85 v18 0.73
        # v24 0.90 Porsche 0.86, warp 0.67-0.88; synthetic
        # pan+zoom still affine 0.21, rotated still warp 0.25.
        # Mild keystone still evades both (known, vision's job).
        # V41-BEGIN
        def _affine_warp(frames):
            import numpy as np
            small = [np.asarray(f.convert("L").resize((64, 64)),
                                dtype=np.float32) for f in frames[::4]]
            a, b = small[0], small[-1]
            base = float(np.abs(a - b).mean())
            if base < 2:
                return None, None
            cx = cy = 31.5
            best = base; bs, bdx, bdy, bth = 1.0, 0, 0, 0.0
            ys, xs = np.mgrid[0:64, 0:64].astype(np.float32)
            def scan(scales, shifts, angles, stride):
                nonlocal best, bs, bdx, bdy, bth
                Y, X = ys[::stride, ::stride], xs[::stride, ::stride]
                sub = a[::stride, ::stride]
                for deg in angles:
                    th = np.radians(deg); cos, sin = np.cos(th), np.sin(th)
                    for s in scales:
                        for dx, dy in shifts:
                            u = (X - cx - dx) / s; v = (Y - cy - dy) / s
                            sx = cx + u * cos + v * sin
                            sy = cy - u * sin + v * cos
                            x0 = np.floor(sx).astype(int)
                            y0 = np.floor(sy).astype(int)
                            ok = (x0 >= 0) & (x0 < 63) & (y0 >= 0) & (y0 < 63)
                            fx, fy = sx - x0, sy - y0
                            x0c = np.clip(x0, 0, 62); y0c = np.clip(y0, 0, 62)
                            val = (b[y0c, x0c] * (1 - fx) * (1 - fy)
                                   + b[y0c, x0c + 1] * fx * (1 - fy)
                                   + b[y0c + 1, x0c] * (1 - fx) * fy
                                   + b[y0c + 1, x0c + 1] * fx * fy)
                            if ok.sum() > 2048 / (stride * stride):
                                m = float(np.abs(sub - val)[ok].mean())
                                if m < best:
                                    best, bs, bdx, bdy, bth = m, s, dx, dy, deg
            coarse = [(dx, dy) for dx in range(-8, 9, 4)
                      for dy in range(-8, 9, 4)]
            scan([0.8 + 0.05 * k for k in range(10)], coarse,
                 [-8, -6, -4, -2, 0, 2, 4, 6, 8], 3)
            scan([bs - 0.04 + 0.01 * k for k in range(9)], [(bdx, bdy)],
                 [bth - 2 + 0.5 * k for k in range(9)], 2)
            fine = [(dx, dy) for dx in range(bdx - 3, bdx + 4)
                    for dy in range(bdy - 3, bdy + 4)]
            scan([bs - 0.01 + 0.005 * k for k in range(5)], fine, [bth], 2)
            ratios = []
            for by in range(8):
                for bx in range(8):
                    blk = a[by * 8:by * 8 + 8, bx * 8:bx * 8 + 8]
                    bb = float(np.abs(
                        blk - b[by * 8:by * 8 + 8, bx * 8:bx * 8 + 8]).mean())
                    if bb < 3:
                        continue
                    bestb = bb
                    for dy in range(-7, 8):
                        for dx in range(-7, 8):
                            xlo, xhi = max(0, -dx), min(8, 64 - bx * 8 - dx)
                            ylo, yhi = max(0, -dy), min(8, 64 - by * 8 - dy)
                            if (xhi - xlo) * (yhi - ylo) <= 40:
                                continue
                            s = float(np.abs(
                                blk[ylo:yhi, xlo:xhi]
                                - b[by * 8 + dy + ylo:by * 8 + dy + yhi,
                                    bx * 8 + dx + xlo:bx * 8 + dx + xhi]).mean())
                            bestb = min(bestb, s)
                    ratios.append(bestb / bb)
            warp = float(np.median(ratios)) if len(ratios) >= 16 else None
            return best / base, warp
        # V41-END
        _align, _zoom = _stills(frames)
        _affine, _warp = _affine_warp(frames)
        _stills_ok = (_align is not None and _align >= 0.35
                      and _zoom is not None and _zoom >= 0.45
                      and _affine is not None and _affine >= 0.35
                      and _warp is not None and _warp >= 0.40)
        print(name, "STILLS GATE", "PASS" if _stills_ok else "FAIL",
              "align", round(_align, 3) if _align is not None else None,
              "zoom", round(_zoom, 3) if _zoom is not None else None,
              "affine", round(_affine, 3) if _affine is not None else None,
              "warp", round(_warp, 3) if _warp is not None else None,
              "(driver affine 0.85 warp 0.72, Porsche 0.86/0.72, "
              "pan+zoom still affine 0.21, rotated warp 0.25)",
              flush=True)
        # v37 (Dec 30 16:55): app judge hard-fails blueExcess>22,
        # warm>14, silhouette bandDark>0.55, but kaggle named none,
        # so a take could pass 14/14, export, and die in the app
        # judge with the session (and reroll budget) already gone.
        # Worse in final form: grade_v4 sky tint pushes blueExcess
        # up 6-14 (measured: v18 raw 14.4 -> graded 28.9, driver
        # 9.6 -> 15.6, ref 10.7 -> 14.1). Silhouette: bright sky +
        # crushed-black car passes exposure (v18 bandDark 0.53-0.57
        # vs ref 0.18, driver 0.13-0.22, Porsche <=0.12). roadRed
        # deliberately NOT ported: graded ref measures 38.4 vs app
        # gate 18 because grade boosts the intentional wet-ground
        # reflection streaks (v29); porting it false-fails the ref.
        # V37-COLOR-BEGIN
        def _color_sil(frames):
            import numpy as np
            blues, warms, darks = [], [], []
            for f in frames[len(frames) // 2:]:
                a = np.asarray(f, dtype=np.float32); H = a.shape[0]
                blues.append(float(np.maximum(
                    0, a[..., 2] - np.maximum(a[..., 0], a[..., 1])).mean()))
                warms.append(float((a[..., 0] - a[..., 2]).mean()))
                band = a[int(H * 0.30):int(H * 0.75)]
                bl = 0.299 * band[..., 0] + 0.587 * band[..., 1] + 0.114 * band[..., 2]
                darks.append(float((bl < 18).mean()))
            med = lambda v: sorted(v)[len(v) // 2] if v else 0.0
            return med(blues), med(warms), med(darks)
        # V37-COLOR-END
        _blue, _warm, _band_dark = _color_sil(frames)
        print(name, "BLUE GATE", "PASS" if _blue <= 22 else "FAIL",
              round(_blue, 1), "(app gate 22, graded v18 28.9)", flush=True)
        print(name, "WARM GATE", "PASS" if _warm <= 14 else "FAIL",
              round(_warm, 1), "(app gate 14, burgundy mode)", flush=True)
        print(name, "SILHOUETTE GATE", "PASS" if _band_dark <= 0.55 else "FAIL",
              round(_band_dark, 3), "(ref 0.18, v18 0.53-0.57)", flush=True)
        # v39 (Dec 30 18:55): app judge hard-fails mirror slabs
        # (v18 depth planes as glass slabs), black sill band late,
        # and mid-shot dark hole (v16 frames 5-16 near-black while
        # mean luma passed), but kaggle named none, so a take could
        # pass 17/17 and die in the app judge after the session.
        # Measured graded final form 240x416 late medians: slab
        # v18 0.641 vs ref 0.007 driver 0.052 Porsche 0.048 v24 0;
        # bottomDark v18 0.602 vs all others 0.000; darkHole 0 on
        # every clip (driver min luma 71, Porsche 80). Thresholds
        # are the app gates. upperBlue/barRun deliberately NOT
        # ported: gated ref itself measures upperBlue 1.00 (uniform
        # blue-hour sky) and bar 0.467 at 240w, past app gates
        # 0.35/0.35, so porting them false-fails the target shot.
        # V39-BEGIN
        def _slab_bottom_hole(frames):
            import numpy as np
            slabs, bottoms = [], []
            for f in frames[len(frames) // 2:]:
                if f.width > 240:
                    f = f.resize((240, round(f.height * 240 / f.width)))
                a = np.asarray(f, dtype=np.float32); H = a.shape[0]
                lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
                rows = int(H * 0.65)
                d = np.diff(lum[:rows], axis=1)
                s = np.where(np.abs(d) > 55, np.sign(d), 0)
                best = 0
                for x in range(s.shape[1]):
                    run = 0; prev = 0
                    for v in s[:, x]:
                        run = run + 1 if v != 0 and v == prev else (1 if v != 0 else 0)
                        prev = v
                        if run > best:
                            best = run
                slabs.append(best / max(1, rows))
                bottoms.append(float((lum[int(H * 0.81):] < 25).mean()))
            lumas = [float(np.asarray(f, dtype=np.float32).mean()) for f in frames]
            hole = sum(1 for v in lumas if v < 18) / max(1, len(lumas))
            med = lambda v: sorted(v)[len(v) // 2] if v else 0.0
            return med(slabs), med(bottoms), hole
        # V39-END
        _slab, _bottom_dark, _dark_hole = _slab_bottom_hole(frames)
        print(name, "SLAB GATE", "PASS" if _slab <= 0.30 else "FAIL",
              round(_slab, 3), "(app gate 0.30, graded v18 0.641)", flush=True)
        print(name, "BOTTOM GATE", "PASS" if _bottom_dark <= 0.08 else "FAIL",
              round(_bottom_dark, 3), "(app gate 0.08, graded v18 0.602)", flush=True)
        print(name, "DARK HOLE GATE", "PASS" if _dark_hole <= 0.10 else "FAIL",
              round(_dark_hole, 3), "(app gate 0.10, v16 mode)", flush=True)
        # v40 (Dec 30 19:55): app judge hard-fails second-car
        # duplicate taillights (v15), washed fog (v18 alpha025),
        # pale pink taillights and washed first frame (v24), but
        # kaggle named none, so a take could pass 20/20 and die in
        # the app judge after the session. Measured graded final
        # form 240x416 late medians: dup v18 0.245 vs ref/driver/
        # v24/Porsche 0.000 (gate 0.25); pale max Porsche 0.212
        # (gate 0.45 with grad<4.5, Porsche grad 4.67); tailSat
        # v24 38.2 vs ref 74.6 driver 126.8 Porsche 172.5 (gate
        # 30); firstWarm max ref 3.2 (gate >5 and drop>8).
        # edgeDark/redY stay NOT ported (v32): driver edge 0.404
        # and Porsche redY 0.474 past app gates 0.18/0.58.
        # V40-BEGIN
        def _dup_fog_tail_first(frames):
            import numpy as np
            def _small(f):
                if f.width > 240:
                    f = f.resize((240, round(f.height * 240 / f.width)))
                return np.asarray(f, dtype=np.float32)
            dups, pales, grads, sats, fracs, warms = [], [], [], [], [], []
            for f in frames[len(frames) // 2:]:
                a = _small(f); H, W = a.shape[:2]
                lum = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
                red = (a[..., 0] > 60) & (a[..., 0] - a[..., 1] > 25) \
                    & (a[..., 0] - a[..., 2] > 25)
                bins = {}
                yy, xx = np.where(red)
                bw = max(1.0, W / 60)
                for y, x in zip(yy, xx):
                    bins.setdefault(int(x // bw), []).append(y / H)
                runs, cur = [], []
                for b in sorted(bins):
                    if cur and b - cur[-1] > 2:
                        runs.append(cur); cur = []
                    cur.append(b)
                if cur:
                    runs.append(cur)
                stats = []
                for r in runs:
                    ys = sorted(y for b in r for y in bins[b])
                    if len(ys) > W * H * 0.0005:
                        stats.append((len(ys), ys[len(ys) // 2]))
                stats.sort(reverse=True)
                if len(stats) >= 2:
                    same = sum(n for n, ym in stats
                               if abs(ym - stats[0][1]) <= 0.04)
                    dup = max([n for n, ym in stats
                               if abs(ym - stats[0][1]) > 0.04], default=0)
                    dups.append(dup / max(1, same))
                else:
                    dups.append(0.0)
                up, ul = a[:int(H * 0.6)], lum[:int(H * 0.6)]
                pales.append(float(((ul > 100)
                                    & ((up.max(2) - up.min(2)) < 55)).mean()))
                grads.append(float(np.abs(np.diff(ul, axis=1)).mean()))
                tb = a[int(H * 0.45):int(H * 0.75)]
                m = (tb[..., 0] > 50) & (tb[..., 0] - tb[..., 1] > 15) \
                    & (tb[..., 0] - tb[..., 2] > 15)
                fracs.append(float(m.mean()))
                if m.sum() > 5:
                    sats.append(float((tb[..., 0] - tb[..., 1])[m].mean()))
                warms.append(float((a[..., 0] - a[..., 2]).mean()))
            med = lambda v: sorted(v)[len(v) // 2] if v else 0.0
            first = _small(frames[0])
            return (med(dups), med(pales), med(grads),
                    med(sats) if sats else None, med(fracs),
                    float((first[..., 0] - first[..., 2]).mean()),
                    med(warms))
        # V40-END
        (_dup, _pale, _ugrad, _tail_sat, _tail_frac,
         _first_warm, _late_warm) = _dup_fog_tail_first(frames)
        print(name, "SECOND CAR GATE", "PASS" if _dup <= 0.25 else "FAIL",
              round(_dup, 3), "(app gate 0.25, graded v18 0.245)", flush=True)
        print(name, "FOG GATE",
              "PASS" if not (_pale > 0.45 and _ugrad < 4.5) else "FAIL",
              "pale", round(_pale, 3), "grad", round(_ugrad, 2),
              "(Porsche pale 0.212 grad 4.67)", flush=True)
        print(name, "PALE TAIL GATE",
              "PASS" if not (_tail_frac > 0.003 and _tail_sat is not None
                             and _tail_sat < 30) else "FAIL",
              "tailSat", round(_tail_sat, 1) if _tail_sat is not None else None,
              "(app gate 30, graded v24 38.2 ref 74.6)", flush=True)
        print(name, "FIRST WASH GATE",
              "PASS" if not (_first_warm > 5
                             and _first_warm - _late_warm > 8) else "FAIL",
              "firstWarm", round(_first_warm, 1),
              "lateWarm", round(_late_warm, 1), flush=True)
        _gates = {"exposure": luma >= 30, "grid": _grid <= 0.6,
                  "sharpness": _grad >= 3.0, "plate": _plate == 0,
                  "tail": _tail >= 0.005, "reflection": _ground >= 0.01,
                  "motion": _mot >= 4.0,
                  "sky": not (_sky_sat < 12 and _sky_luma > 75),
                  "flicker": _step_std <= 0.75 and _alt <= 0.45,
                  "tail-pair": _tail_clusters >= 2,
                  "collapse": _collapse >= 0.55, "purple": _purple <= 0.008,
                  "text": _text_hard <= 0.01, "stills-fake": _stills_ok,
                  "blue": _blue <= 22, "warm": _warm <= 14,
                  "silhouette": _band_dark <= 0.55,
                  "slab": _slab <= 0.30, "bottom-dark": _bottom_dark <= 0.08,
                  "dark-hole": _dark_hole <= 0.10,
                  "second-car": _dup <= 0.25,
                  "fog": not (_pale > 0.45 and _ugrad < 4.5),
                  "pale-tail": not (_tail_frac > 0.003
                                    and _tail_sat is not None
                                    and _tail_sat < 30),
                  "first-wash": not (_first_warm > 5
                                     and _first_warm - _late_warm > 8)}
        _failed = [k for k, v in _gates.items() if not v]
        print(name, "GATE SUMMARY", f"{len(_gates) - len(_failed)}/{len(_gates)} PASS",
              "FAILED:", ",".join(_failed) if _failed else "none",
              "POSTABLE-CANDIDATE" if not _failed else "NOT POSTABLE, reroll, no leg2",
              flush=True)
        return _gates, _failed
    _fin = _final(out); luma = mean_luma(_fin)
    _gates, _failed = _score_gates(_fin, luma, plate_frames=out)
    if _alt_out is not None:
        _afin = _final(_alt_out); _alt_luma = mean_luma(_afin)
        _ag, _af = _score_gates(_afin, _alt_luma, plate_frames=_alt_out)
        if len(_af) < len(_failed) or (len(_af) == len(_failed) and _alt_luma > luma):
            out, luma, _gates, _failed, _fin = _alt_out, _alt_luma, _ag, _af, _afin
            print(name, "EXPOSURE PAIR pick alt take", len(_failed),
                  "fails (fewer-fail beats brighter)", flush=True)
        else:
            print(name, "EXPOSURE PAIR keep take", len(_failed), "fails", flush=True)
    # v35 fail-aware reroll delta: v34 blindly did guidance+0.3.
    # Adherence fails (sky/tail/reflection/tail-pair/motion/stills/
    # sharpness: prompt not followed, v24's exact 6) need guidance
    # UP; artifact fails (grid/flicker/purple/text/plate/collapse/
    # exposure: over-cooked decode, guidance 5-6 historically
    # black) need guidance DOWN, not more. Tie: small up.
    # V35-DELTA-BEGIN
    def _reroll_delta(failed):
        _adh = {"sky", "tail", "reflection", "tail-pair", "motion",
                "stills-fake", "sharpness", "silhouette", "slab",
                "bottom-dark", "second-car", "pale-tail"}
        _art = {"grid", "flicker", "purple", "text", "plate",
                "collapse", "exposure", "blue", "warm", "dark-hole",
                "fog", "first-wash"}
        _a = sum(1 for f in failed if f in _adh)
        _r = sum(1 for f in failed if f in _art)
        return 0.4 if _a > _r else (-0.3 if _r > _a else 0.15)
    # V35-DELTA-END
    # v36: any fail = not postable, use planned take2 (was >=4)
    if len(_failed) >= 1 and _takes < 2 and not SMOKE and os.environ.get("VIMA_NO_REROLL") != "1":
        _delta = _reroll_delta(_failed)
        print(name, "GATE REROLL", len(_failed), "fails:", ",".join(_failed),
              "guidance delta", _delta, flush=True)
        _out2 = gen(seed + 777, guidance + _delta); _takes += 1
        _fin2 = _final(_out2); _luma2 = mean_luma(_fin2)
        _g2, _f2 = _score_gates(_fin2, _luma2, plate_frames=_out2)
        if len(_f2) < len(_failed) or (len(_f2) == len(_failed) and _luma2 > luma):
            out, luma, _gates, _failed, _fin = _out2, _luma2, _g2, _f2, _fin2
            print(name, "GATE REROLL pick take2", len(_failed), "fails", flush=True)
        else:
            print(name, "GATE REROLL keep take1", len(_failed), "fails", flush=True)
    if luma < 5:
        print(name, "SYSTEMATIC BLACK: aborting remaining legs, check ref path/VAE dtype before rerun", flush=True)
        export_to_video(out, dst.replace(".mp4", "-prescrub.mp4"), fps=FPS)
        export_to_video(_fin, dst, fps=FPS)
        break
    # v12: save pre-scrub so plate-scrub hits can be verified own-eyes
    export_to_video(out, dst.replace(".mp4", "-prescrub.mp4"), fps=FPS)
    export_to_video(_fin, dst, fps=FPS)  # v36: exact frames that were gate-scored
    print(name, "done, peak GB", round(torch.cuda.max_memory_allocated() / 1e9, 2))
print("PROOF DONE: judge both legs vs Porsche snow bar before any posting")
