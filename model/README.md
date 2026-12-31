# Vima-1: Kumail's own video model

Not a wrapper. Open weights fine-tuned into a model that is yours:
your data, your style, your limits, your backend. Hard $0, no card.

## Base, honestly
- v0 trains Wan2.1-T2V-1.3B-Diffusers (Apache-2.0), LoRA rank 16,
  480x832 portrait, fp16, inside free Kaggle T4 16GB.
- Wan2.2-TI2V-5B inference is proven on Kaggle. LoRA training the 5B
  on T4 is unproven and likely OOMs, so it is stage 2 after v0 step
  time and VRAM are measured. Do not claim it fits until it runs.

## Pipeline
1. DATA: `python3 model/build_manifest.py` writes
   `model/data/manifest.jsonl` from assets in this repo. Today: 15
   silver image pairs (public/hero Pexels posters, slow pan in the
   trainer), 1 candidate held out, 24 teacher prompts, 0 gold.
   Gold needs a real clip, a judge score, and own eyes.
2. VALIDATE: `python3 model/validate_manifest.py --require smoke`
   Stdlib only, no GPU. Smoke ready is not full v0 ready, full needs
   20+ pairs with 10+ real videos and the trainer refuses long runs
   before that.
3. TRAIN: `python3 model/train_vima1_lora.py --dry-run` anywhere,
   `--steps 100` on Kaggle T4 for the smoke. Preflight runs before
   torch imports, text encoder and transformer never share VRAM,
   checkpoints plus train_state.json land in the output folder.
4. JUDGE: `python3 model/judge_compare.py base/ lora/` scores motion
   and luma, makes contact sheets, counts paired wins. Ships only
   if LoRA beats base on judge and own eyes.
5. SERVE: `model/serve_vima1.py` with VIMA_LORA set to real weights.
   The app routes mf-vima1-endpoint first, free engines are fallback.
   Full matrix: `model/ENGINE_ROUTES.md`.
6. GROW DATA: generate teacher clips on free GPU, judge-filter them,
   promote rows to silver or gold in build_manifest.py, retrain.
   Every judged generation that passes becomes training data.

## Limits that are yours
- Compute: Kaggle about 30 GPU-hrs/week free, no card. Idle sessions
  burn quota, stop them. Home GPU later means unlimited.
- No provider can rate-limit, price, or shut off your weights.
- LoRA on image pans teaches style and camera drift, not subject
  motion. Real video pairs are the unlock for full v0.
