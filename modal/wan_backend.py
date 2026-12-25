"""MotionField's own free backend: Wan2.2 TI2V-5B on Modal's $30/mo free credit.
Deploy: modal deploy modal/wan_backend.py  (untested template - first run is a test)
"""
import modal

app = modal.App("motionfield-wan")
image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install("torch", "diffusers", "transformers", "accelerate", "fastapi[standard]", "pillow")
)
volume = modal.Volume.from_name("motionfield-models", create_if_missing=True)

@app.cls(gpu="L4", image=image, volumes={"/models": volume}, timeout=900, scaledown_window=60)
class Wan:
    @modal.enter()
    def load(self):
        import torch
        from diffusers import WanImageToVideoPipeline
        self.pipe = WanImageToVideoPipeline.from_pretrained(
            "Wan-AI/Wan2.2-TI2V-5B-Diffusers", torch_dtype=torch.bfloat16,
            cache_dir="/models").to("cuda")

    @modal.fastapi_endpoint(method="POST")
    def generate(self, item: dict):
        # item: {prompt, image_b64, duration, secret}
        import base64, io, os
        from PIL import Image
        if item.get("secret") != os.environ.get("MF_SECRET", ""):
            return {"error": "bad secret"}
        img = Image.open(io.BytesIO(base64.b64decode(item["image_b64"]))).convert("RGB")
        frames = self.pipe(image=img, prompt=item["prompt"],
                           num_frames=49, guidance_scale=5.0).frames[0]
        from diffusers.utils import export_to_video
        export_to_video(frames, "/tmp/out.mp4", fps=16)
        return {"video_b64": base64.b64encode(open("/tmp/out.mp4", "rb").read()).decode()}
