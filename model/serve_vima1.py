"""Vima-1 serving endpoint. App already routes here first when
localStorage mf-vima1-endpoint is set (app/page.js): POST {prompt,duration,
aspect} -> mp4 bytes or {url}. Run on Kaggle session / home NVIDIA, expose
via tunnel. Weights: base + vima1-lora adapter. No weights = do not serve
and do not claim Vima-1 in the app."""
import io, os
import torch
from diffusers import WanPipeline
from diffusers.utils import export_to_video
from fastapi import FastAPI, Request
from fastapi.responses import Response

BASE = os.environ.get("VIMA_BASE", "Wan-AI/Wan2.1-T2V-1.3B-Diffusers")
LORA = os.environ["VIMA_LORA"]  # required, fail loud without trained weights
pipe = WanPipeline.from_pretrained(BASE, torch_dtype=torch.float16).cuda()
pipe.load_lora_weights(LORA)
pipe.enable_model_cpu_offload()
app = FastAPI()

@app.get("/health")
def health():
    return {"model": "vima-1", "base": BASE, "lora": LORA, "trained": True}

@app.post("/generate")
async def generate(req: Request):
    body = await req.json()
    frames = pipe(prompt="vima style, " + body["prompt"], height=832, width=480,
                  num_frames=49, num_inference_steps=30, guidance_scale=5.0,
                  generator=torch.Generator("cuda").manual_seed(int(body.get("seed", 42)))).frames[0]
    path = "/tmp/vima1-out.mp4"
    export_to_video(frames, path, fps=16)
    return Response(open(path, "rb").read(), media_type="video/mp4")
