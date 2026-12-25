# Free AI video with WanGP (the reel's actual method)

The "@nategold.ai cloned Higgsfield free" reel is **WanGP** (repo: `deepbeepmeep/Wan2GP`,
13.6k stars when checked Dec 25, 2026): an open-source app that runs Wan 2.1/2.2,
MiniMax H3, LTX and more on low-VRAM NVIDIA GPUs ("as little as 6 GB", some models 4 GB).
The software is genuinely $0. The catch the reel skips: **you need an NVIDIA GPU.**
It will not run usefully on a phone or a MacBook Air.

## Your two free routes

### A. Kaggle free T4 (no hardware needed) — untested, first run is a test
1. kaggle.com → New Notebook → Accelerator **GPU T4 x2**, Internet **On**
   (phone verification required; ~30 GPU-hrs/week, personal/non-commercial).
2. In a cell:
   ```bash
   !git clone https://github.com/deepbeepmeep/Wan2GP.git
   %cd Wan2GP
   !bash scripts/install.sh
   ```
   Expect a long install and multi-GB model downloads on first generation.
   Kaggle disk/session limits may bite; if install fails, stop and use route B
   or the diffusers script in this folder instead.
3. WanGP is a Gradio UI (`python wgp.py`, localhost:7860) with headless batch
   mode (`python wgp.py --process my_queue.zip`, queue saved from the UI).
   On Kaggle, prefer headless/queue work in the notebook over exposing a
   public tunnel. Download outputs from `/kaggle/working`.
4. Stop the session when done — idle GPU still burns quota.

### B. Windows laptop with NVIDIA GPU (best experience)
1. `git clone https://github.com/deepbeepmeep/Wan2GP.git`
2. Run `scripts\install.bat`, then `scripts\run.bat` → http://localhost:7860
3. Pick **Wan 2.2** (image-to-video) or **MiniMax H3**, paste the prompt
   MotionField copies for you (camera preset baked in), add your photo, generate.
4. Low VRAM: use Memory Profile 4/5 and 480p first; upscale after.

## How it compares to MotionField's engines
| | Cost | Where it runs | Quality |
|---|---|---|---|
| MotionField Free | $0 | your phone | generated scene / your photo + camera move, instant |
| **WanGP** | $0 | Kaggle T4 / NVIDIA PC | true AI video (Wan 2.2, MiniMax H3), minutes per clip |
| MotionField AI | ~25¢/clip | OpenRouter cloud | true AI video (HappyWan/H3), 1–3 min, no setup |

Use only the official repo or wangp.ai — the project warns other sites using
the name are not affiliated.
