"""Free AI image-to-video on Kaggle (2x T4, about 30 GPU-hrs/week).

STATUS: starting script, NOT yet verified end-to-end. First run = test run.
Portrait 480x832, 49 frames, fp16: T4 has no bf16 tensor cores worth
using, bf16 here only slows the run and risks dtype fallbacks. If OOM,
drop frames before changing models. Kaggle is personal and
non-commercial, interactive sessions only, a batch toy, not a web backend.

Kaggle setup: New Notebook, Accelerator GPU T4 x2, Internet On.
Upload your photo as a private dataset, set IMAGE_PATH, run cells:
    !pip -q install "diffusers>=0.35" transformers accelerate
    !python wan_i2v_kaggle.py --check
    !python wan_i2v_kaggle.py
Output lands in /kaggle/working/out.mp4, download from the Output tab.
Stop the session when done, idle GPU still burns quota. With about 1h of
quota left, run --check and the Vima-1 LoRA smoke first, this second.
"""
import argparse
import os
import sys

IMAGE_PATH = os.environ.get("VIMA_IMAGE", "/kaggle/input/my-photo/photo.jpg")
PROMPT = os.environ.get(
    "VIMA_PROMPT",
    "Slow dolly in, rainy Seattle street at dusk, neon reflections, cinematic")
MODEL = "Wan-AI/Wan2.2-TI2V-5B-Diffusers"  # 5B text+image to video, offload fits T4
WIDTH, HEIGHT, FRAMES, FPS = 480, 832, 49, 16  # portrait, 4n+1 frames


def check():
    problems = []
    if not os.path.isfile(IMAGE_PATH):
        problems.append(f"image not found: {IMAGE_PATH} "
                        "(attach the dataset or set VIMA_IMAGE)")
    if FRAMES % 4 != 1:
        problems.append("frames must be 4n+1 for Wan")
    for p in problems:
        print(f"FAIL {p}")
    if not problems:
        print(f"ok image={IMAGE_PATH} size={WIDTH}x{HEIGHT} frames={FRAMES} "
              f"model={MODEL} dtype=fp16")
    return 1 if problems else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true",
                    help="validate inputs only, no GPU, no model download")
    args = ap.parse_args()
    if args.check:
        return check()
    if check():
        return 1

    import torch
    from diffusers import WanImageToVideoPipeline
    from diffusers.utils import export_to_video, load_image

    assert torch.cuda.is_available(), "Enable GPU T4 x2 in notebook settings"
    print("GPU:", torch.cuda.get_device_name(0), flush=True)
    pipe = WanImageToVideoPipeline.from_pretrained(
        MODEL, torch_dtype=torch.float16)
    pipe.enable_model_cpu_offload()  # fits 16GB T4, slower but survives
    if hasattr(pipe, "vae"):
        pipe.vae.enable_tiling()
        pipe.vae.enable_slicing()
    image = load_image(IMAGE_PATH).resize((WIDTH, HEIGHT))
    out = pipe(
        image=image,
        prompt=PROMPT,
        negative_prompt=("blurry, distorted, morphing, static, frozen, "
                         "watermark, text, captions, logo, gibberish plate"),
        height=HEIGHT, width=WIDTH, num_frames=FRAMES,
        guidance_scale=5.0, num_inference_steps=30,
        generator=torch.Generator(device="cuda").manual_seed(42),
    ).frames[0]
    os.makedirs("/kaggle/working", exist_ok=True)
    export_to_video(out, "/kaggle/working/out.mp4", fps=FPS)
    print("Saved /kaggle/working/out.mp4")
    print("Stop the Kaggle session now, idle GPU still burns quota.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
