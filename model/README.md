# MotionField-1 — Kumail's own video model

Not a wrapper. Open weights (Wan2.2 TI2V-5B, Apache-2.0) fine-tuned into a
model that is yours: your data, your style, your limits, your backend.

## Why this base
- Wan2.2 TI2V-5B: text+image to video, runs in ~8GB VRAM, Apache-2.0.
- Fits Kaggle free T4 (16GB) for LoRA training and inference.
- Distillable: 5B teacher -> smaller/faster student with Kumail's
  distillation method (soft labels, T=2) from 05-model-distillation.

## Pipeline
1. DATA (model/data/): prompt->clip pairs. Sources: his library generations
   that pass the judge (>45 motion), Seattle game footage, @sea_ai_ clips,
   public-domain/CC0 video. Judge filters; guardrails clean captions.
2. LORA FINE-TUNE (model/train_lora.py): rank-16 LoRA on Kaggle T4,
   ~30 free GPU-hrs/week. Checkpoints saved to his Kaggle dataset.
3. DISTILL (model/distill.py): teacher = fine-tuned 5B, student = fewer
   steps / smaller DiT via soft-label matching on generated pairs.
4. SERVE (model/serve.py): own API endpoint (Kaggle session / Colab /
   home Windows NVIDIA). MotionField app calls YOUR endpoint first;
   free stones are fallback only.
5. JUDGE LOOP: every served clip scored; low scores become training data.

## Limits that are yours
- Compute: Kaggle 30 GPU-hrs/week free, no card. Home GPU later = unlimited.
- No provider can rate-limit, price, or shut off your weights.
