"""Free AI image-to-video on Kaggle (2x T4, ~30 GPU-hrs/week).

STATUS: starting script, NOT yet verified end-to-end. First run = test run.
Start small (480p, 49 frames). If OOM, drop resolution/frames before
changing models. Kaggle is personal/non-commercial, interactive sessions
only -- a batch toy, not a web backend.

Kaggle setup: New Notebook -> Accelerator: GPU T4 x2, Internet: On.
Upload your photo as a private dataset, set IMAGE_PATH below, run cells:
    !pip -q install diffusers transformers accelerate
    !python wan_i2v_kaggle.py
Output lands in /kaggle/working/out.mp4 (download from the Output tab).
Stop the session when done -- idle GPU still burns quota.
"""
import os

IMAGE_PATH = "/kaggle/input/my-photo/photo.jpg"  # <-- your uploaded image
PROMPT = "Slow dolly in, rainy Seattle street at dusk, neon reflections, cinematic"
MODEL = "Wan-AI/Wan2.2-TI2V-5B-Diffusers"  # 5B text+image-to-video, T4-sized with offload
WIDTH, HEIGHT, FRAMES, FPS = 832, 480, 49, 24


def main():
    import torch
    from diffusers import WanImageToVideoPipeline
    from diffusers.utils import export_to_video, load_image

    assert torch.cuda.is_available(), "Enable GPU T4 x2 in notebook settings"
    pipe = WanImageToVideoPipeline.from_pretrained(MODEL, torch_dtype=torch.bfloat16)
    pipe.enable_model_cpu_offload()  # fits 16GB T4; slower but survives
    image = load_image(IMAGE_PATH).resize((WIDTH, HEIGHT))
    out = pipe(
        image=image,
        prompt=PROMPT,
        negative_prompt="blurry, distorted, watermark, low quality",
        height=HEIGHT, width=WIDTH, num_frames=FRAMES,
        guidance_scale=5.0, num_inference_steps=30,
        generator=torch.Generator(device="cuda").manual_seed(42),
    ).frames[0]
    os.makedirs("/kaggle/working", exist_ok=True)
    export_to_video(out, "/kaggle/working/out.mp4", fps=FPS)
    print("Saved /kaggle/working/out.mp4")


if __name__ == "__main__":
    main()
