# Vima-1 (own model, smoke ready, no weights yet)
Owner: Kumail Rizvi. Directive Dec 28: Vima must be own trained model,
as good, all work free. Until LoRA weights exist and beat base on judge,
nothing in the app may claim Vima-1 generated a clip.
Base v0: Wan2.1-T2V-1.3B-Diffusers (Apache-2.0), LoRA rank 16, trigger
"vima style", 480x832, 33 frames, fp16. Why 1.3B first: trains inside
free Kaggle T4 16GB. Wan2.2-TI2V-5B inference proven on Kaggle Dec 25,
LoRA training it on T4 unproven, stage 2 after v0 step time and VRAM
are measured.
Data: model/data/manifest.jsonl, built by model/build_manifest.py.
15 silver image pairs from public/hero Pexels posters (free license,
trainer slow pan, style and camera drift only), 1 candidate held out
for dense signage, 24 teacher prompts with no clips yet, 0 gold.
C63 VACE legs are not training data until a leg passes judge and own
eyes. Contact sheets are judge evidence, never training frames.
Train: model/validate_manifest.py first, then
model/train_vima1_lora.py --steps 100 smoke. Full v0 800 to 1500 steps
is refused by preflight until 20+ pairs with 10+ real videos exist.
Judge: model/judge_compare.py base vs LoRA, same prompts and seeds,
motion and luma scores plus contact sheets, ships only if it wins
judge and own eyes.
Serve: model/serve_vima1.py, app routes mf-vima1-endpoint first, CORS
for vima1.vercel.app, fails loud without real VIMA_LORA weights.
Routes: model/ENGINE_ROUTES.md. Limits: Kaggle free GPU hours, slow
clips, LoRA teaches style and identity, it does not magically beat
Higgsfield. Image pan pairs do not teach subject motion.
