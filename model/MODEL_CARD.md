# Vima-1 (own model, training pipeline ready, no weights yet)
Owner: Kumail Rizvi. Directive Dec 28: Vima must be own trained model,
as good, all work free. Until LoRA weights exist and beat base on judge,
nothing in the app may claim Vima-1 generated a clip.
Base v0: Wan2.1-T2V-1.3B-Diffusers (Apache-2.0), LoRA rank 16, trigger
"vima style". Why 1.3B first: trains at 480p inside free Kaggle T4 16GB.
Wan2.2-TI2V-5B inference proven on Kaggle Dec 25, LoRA training it on T4
unproven, stage 2 after v0 step time and VRAM are measured.
Data: judge-tiered manifest, gold gated ref, silver VACE legs (plate flaw
known), teacher pairs from base generation plus judge filter next. The old
24 pairs.jsonl prompts have no clip files, they are teacher prompts only.
Train: model/train_vima1_lora.py, smoke 100 steps, full v0 800-1500 steps
on 20-50 pairs, checkpoints every 200. Judge: model/judge_compare.py base
vs LoRA same prompts and seeds, ships only if it wins judge and own eyes.
Serve: model/serve_vima1.py, app routes mf-vima1-endpoint first, fails loud
without VIMA_LORA weights. Limits: Kaggle free GPU hours, slow clips,
LoRA teaches style and identity, it does not magically beat Higgsfield.
