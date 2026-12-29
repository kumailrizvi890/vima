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

W, H, N, FPS = 480, 832, 49, 16
OUT = "/kaggle/working" if os.path.isdir("/kaggle/working") else "."

def find(name):
    hits = glob.glob(f"/kaggle/input/**/{name}", recursive=True) + [name, f"{OUT}/{name}"]
    for h in hits:
        if os.path.exists(h):
            return h
    raise FileNotFoundError(name)

def load_driver(path):
    frames = list(iio.imiter(path))
    idx = [round(i * (len(frames) - 1) / (N - 1)) for i in range(N)]
    out=[]
    for i in idx:
        im=Image.fromarray(frames[i]).convert("RGB")
        w,h=im.size; cw,ch=int(w*0.86),int(h*0.86)
        im=im.crop(((w-cw)//2,int(h*0.07),(w+cw)//2,int(h*0.07)+ch)).resize((W,H))
        out.append(im)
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
        depth_control(load_driver(find(f"{name}-driver.mp4")), name)
    print("DEPTH ONLY DONE: judge depth-control mp4s (car silhouette, "
          "scale growth, tunnel strips) before any VACE leg")
    sys.exit(0)

from diffusers import AutoencoderKLWan, WanVACEPipeline
from diffusers.utils import export_to_video

MODEL = "Wan-AI/Wan2.1-VACE-1.3B-diffusers"
vae = AutoencoderKLWan.from_pretrained(MODEL, subfolder="vae", torch_dtype=torch.float16)
pipe = WanVACEPipeline.from_pretrained(MODEL, vae=vae, torch_dtype=torch.float16)
pipe.enable_model_cpu_offload()
pipe.vae.enable_tiling()
pipe.vae.enable_slicing()
pipe.enable_attention_slicing()

ref = Image.open(find("ref.jpg")).convert("RGB").resize((W, H))
import numpy as _np
_a=_np.asarray(ref).astype(_np.float32)/255.0
ref=Image.fromarray((_np.clip(_a**0.42*1.08,0,1)*255).astype("uint8"))  # v2 exposure lift, v1 mean luma 4/255
NEG = ("text, watermark, license plate, logo, cartoon, side profile, front view, "
       "top-down view, orbit, gimbal glide, silver car, grey car, wing, spoiler, "
       "warped wheels, extra wheels, morphing body, static frame, "
       "full-width neon light bar, boxy clay buildings, underexposed, pitch black, "
       "too dark, badge, emblem, hanging slabs, window frame, empty foreground, "
       "blue license plate, white license plate, registration plate, number plate, "
       "plate recess, brand emblem, trunk lettering, "
       "vast empty road, distant small car, black sky, crushed blacks")
LEGS = [
    ("leg1", "leg1-driver.mp4", 2042,
     "bright well exposed blue hour dusk photoreal matte black debadged luxury sports sedan diecast concept model, smooth blank unmarked trunk panel and clean rear bumper on a rainy "
     "windowsill growing seamlessly to a full size real car on a wet street at dusk, car large and close "
     "filling the frame width, only a small strip of wet road below, bright city glow and lit windows behind, "
     "rear three-quarter from behind-left, both segmented deep red taillights glowing, black "
     "wheels, streetlights, clear visible body panels, wet reflections, visible ambient city light, readable body panels "
     "and black wheels, imperfect handheld phone video, slight shake"),
    ("leg2", "leg2-driver.mp4", 2043,
     "bright well exposed photoreal matte black debadged luxury sports sedan concept car, smooth blank unmarked trunk panel and clean rear bumper, driving through a brightly lit wet tunnel "
     "at night, rear three-quarter from behind-left tracking, both segmented deep red "
     "taillights glowing, black wheels turning with road speed, light strips "
     "streaming past, streetlights, clear visible body panels, wet reflections, visible ambient city light, readable body panels "
     "and black wheels, imperfect handheld phone video, slight shake"),
]

def plate_scrub(frames):
    """Finish pass: v2 invented a blue plate both legs despite ref+negative.
    Detect bright blue plate rectangles in rear band, feather-fill panel tone.
    Tested on v2: leg2 4/4 sampled, leg1 3/4 (small early plate)."""
    import numpy as np
    from PIL import ImageFilter
    total=0; out=[]
    for frame in frames:
        a=np.asarray(frame).astype(np.int16); H,W,_=a.shape
        r,g,b=a[...,0],a[...,1],a[...,2]
        m=(b>90)&(b>r+35)&(b>=g-10)
        band=np.zeros_like(m); band[int(H*.47):int(H*.585), int(W*.50):]=True; band[int(H*.50):int(H*.585), int(W*.32):]=True  # small-car frames plate sits left
        m&=band
        seen=np.zeros_like(m); mask=np.zeros((H,W),dtype=np.uint8); hits=0
        ys,xs=np.where(m)
        pts=set(zip(ys.tolist(),xs.tolist()))
        while pts:
            seed=pts.pop(); stack=[seed]; comp=[seed]
            while stack:
                y,x=stack.pop()
                for nb in ((y+1,x),(y-1,x),(y,x+1),(y,x-1)):
                    if nb in pts: pts.discard(nb); stack.append(nb); comp.append(nb)
            cy=[c[0] for c in comp]; cx=[c[1] for c in comp]
            bw,bh=max(cx)-min(cx)+1, max(cy)-min(cy)+1
            if 70<=len(comp)<=2500 and 18<=bw<=100 and 8<=bh<=40 and bw/bh>1.5:
                mask[max(0,min(cy)-2):min(H,max(cy)+3), max(0,min(cx)-3):min(W,max(cx)+4)]=255; hits+=1
        total+=hits
        if not hits: out.append(frame); continue
        orig=np.asarray(frame).copy()
        fill=np.asarray(Image.fromarray(orig).filter(ImageFilter.GaussianBlur(14))).astype(np.float32)*0.35
        mk=np.asarray(Image.fromarray(mask).filter(ImageFilter.GaussianBlur(3))).astype(np.float32)[...,None]/255
        out.append(Image.fromarray(np.clip(orig*(1-mk)+fill*mk,0,255).astype("uint8")))
    print("plate scrub hits", total, "frames", len(frames), flush=True)
    return out

for name, driver, seed, prompt in LEGS:
    if ONLY and name != ONLY:
        continue
    dst = f"{OUT}/c63-{name}-vace-v3.mp4"
    if os.path.exists(dst):
        print(name, "checkpoint exists, skipping")
        continue
    control = depth_control(load_driver(find(driver)), name)
    mask = [Image.new("RGB", (W, H), (255, 255, 255)) for _ in control]  # white = generate
    def gen(sd, gs):
        return pipe(prompt=prompt, negative_prompt=NEG, video=control, mask=mask,
                    reference_images=[ref], height=H, width=W, num_frames=N,
                    num_inference_steps=35, guidance_scale=gs,
                    generator=torch.Generator("cpu").manual_seed(sd)).frames[0]
    def mean_luma(frames):
        import numpy as np
        return float(np.mean([np.asarray(f, dtype=np.float32).mean() for f in frames]))
    out = gen(seed, 6.0)
    luma = mean_luma(out)
    print(name, "take1 mean luma", round(luma, 1), flush=True)
    if luma < 30:  # exposure gate: leg1 v1 was 18.5, crushed black, auto-reroll once
        out2 = gen(seed + 777, 6.5)
        luma2 = mean_luma(out2)
        print(name, "take2 mean luma", round(luma2, 1), flush=True)
        if luma2 > luma:
            out, luma = out2, luma2
    print(name, "EXPOSURE GATE", "PASS" if luma >= 30 else "FAIL", round(luma, 1))
    export_to_video(plate_scrub(out), dst, fps=FPS)
    print(name, "done, peak GB", round(torch.cuda.max_memory_allocated() / 1e9, 2))
print("PROOF DONE: judge both legs vs Porsche snow bar before any posting")
