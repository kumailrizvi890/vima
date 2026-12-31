"""Vima-1 serving endpoint. The app routes here first when localStorage
mf-vima1-endpoint is set (app/page.js): POST {prompt, duration, aspect}
returns mp4 bytes. Run on a Kaggle session or home NVIDIA box, expose via
tunnel, paste the URL into Backstage.

Honest gates: weights are checked on disk before any model download, so a
missing adapter costs zero GPU quota and never claims Vima-1. CORS is on
because the caller is the browser at vima1.vercel.app, without it every
request is blocked before it arrives. Duration and aspect from the app are
honored and clamped, frames stay 4n+1, one generation at a time so a
second click cannot OOM the T4.

Check without loading the model:
  python3 model/serve_vima1.py --check
Run:
  VIMA_LORA=/kaggle/working/vima1-lora uvicorn serve_vima1:app --port 8000
  (run from model/, or set PYTHONPATH=model)
"""
import argparse
import os
import sys
import tempfile
import threading

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vima_common import BASE_V0, serve_spec, weights_problem  # noqa: E402

BASE = os.environ.get("VIMA_BASE", BASE_V0)
LORA = os.environ.get("VIMA_LORA", "")
ALLOWED_ORIGINS = [o.strip() for o in os.environ.get(
    "VIMA_CORS_ORIGINS", "https://vima1.vercel.app,http://localhost:3000"
).split(",") if o.strip()]


def check():
    problem = weights_problem(LORA)
    if problem:
        print(f"FAIL {problem}")
        return 1
    print(f"ok base={BASE} lora={LORA} cors={ALLOWED_ORIGINS}")
    print("spec example:", serve_spec(
        {"prompt": "rainy Seattle street", "duration": 3, "aspect": "9:16"}))
    return 0


def build_app():
    import torch
    from diffusers import WanPipeline
    from diffusers.utils import export_to_video
    from fastapi import FastAPI, Request
    from fastapi.middleware.cors import CORSMiddleware
    from fastapi.responses import JSONResponse, Response

    problem = weights_problem(LORA)
    if problem:
        raise SystemExit(problem)
    assert torch.cuda.is_available(), "needs a GPU, Kaggle T4 or home NVIDIA"
    pipe = WanPipeline.from_pretrained(BASE, torch_dtype=torch.float16)
    pipe.load_lora_weights(LORA)
    pipe.enable_model_cpu_offload()  # after load, before first call
    lock = threading.Lock()
    app = FastAPI(title="Vima-1")
    app.add_middleware(CORSMiddleware, allow_origins=ALLOWED_ORIGINS,
                       allow_methods=["GET", "POST"], allow_headers=["*"])

    @app.get("/health")
    def health():
        return {"model": "vima-1", "base": BASE, "lora": LORA,
                "trained": weights_problem(LORA) is None,
                "busy": lock.locked()}

    @app.post("/generate")
    async def generate(req: Request):
        try:
            spec = serve_spec(await req.json())
        except Exception as e:
            return JSONResponse({"error": str(e)}, status_code=400)
        if not lock.acquire(blocking=False):
            return JSONResponse(
                {"error": "Vima-1 is filming another shot, retry shortly"},
                status_code=429)
        path = None
        try:
            frames = pipe(
                prompt=spec["prompt"],
                negative_prompt=spec["negative_prompt"],
                height=spec["height"], width=spec["width"],
                num_frames=spec["num_frames"],
                num_inference_steps=spec["num_inference_steps"],
                guidance_scale=spec["guidance_scale"],
                generator=torch.Generator("cuda").manual_seed(spec["seed"]),
            ).frames[0]
            fd, path = tempfile.mkstemp(suffix=".mp4", prefix="vima1-")
            os.close(fd)
            export_to_video(frames, path, fps=16)
            with open(path, "rb") as f:
                data = f.read()
            return Response(data, media_type="video/mp4", headers={
                "X-Vima-Engine": "vima1",
                "X-Vima-Frames": str(spec["num_frames"])})
        finally:
            if path and os.path.exists(path):
                os.unlink(path)
            lock.release()

    return app


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    ap.add_argument("--port", type=int, default=8000)
    args = ap.parse_args()
    if args.check:
        sys.exit(check())
    import uvicorn
    uvicorn.run(build_app(), host="0.0.0.0", port=args.port)
else:
    # uvicorn serve_vima1:app imports the module. Only build (and load the
    # model) when weights are configured, so imports and tests stay cheap.
    app = build_app() if not weights_problem(LORA) else None
