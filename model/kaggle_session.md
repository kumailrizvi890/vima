# Vima-1 Kaggle session (quota tight, smoke first)
With about 1h of Kaggle quota left, order matters. Preflight and the
100 step LoRA smoke come before any exploratory generation.

1. kaggle.com, New Notebook, Settings: Accelerator GPU T4 x2,
   Internet ON. Upload this repo or git clone it, open
   model/vima1_kaggle.ipynb.
2. Run cells top to bottom. Cell order is deliberate:
   A. Preflight on CPU: build manifest, validate, trainer dry run.
      Any failure here costs zero GPU minutes, fix and rerun.
   B. Install pinned deps, print versions and GPU.
   C. LoRA smoke: 100 steps on the 15 silver pairs. Report loss EMA,
      seconds per step, peak VRAM, saved adapter files.
   D. Only if quota remains: model/gen_compare.py generates base and
      LoRA clips (same prompts and seeds, existing clips skipped),
      then judge_compare.py scores them. Same session, never split.
3. Save Version FIRST and wait for it to finish. That is the only
   thing that persists /kaggle/working past a stopped session; the
   Jan 1 smoke adapter was lost by stopping without it. Then download
   /kaggle/working/vima1-lora including train_state.json.
4. Stop the session. Idle GPU still burns quota.

Teacher clip generation for the 24 prompts is a later session with a
full quota week, judge-filtered before any row is promoted. No claims
about Vima-1 quality before judge_compare and own eyes.
