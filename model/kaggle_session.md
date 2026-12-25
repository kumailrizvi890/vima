# MotionField-1 first Kaggle session (one click-ish)
1. kaggle.com -> New Notebook -> Settings: Accelerator GPU T4 x2, Internet ON.
2. Upload this repo folder (or git clone https://github.com/kumailrizvi890/motionfield).
3. Run cells in model/motionfield1_kaggle.ipynb top to bottom.
Session goals, in order:
A. Prove inference: base Wan2.2 TI2V-5B generates one 3s clip on free T4.
B. Generate teacher clips for the 24 dataset prompts (judge-filtered).
C. LoRA smoke test: 100 steps on 10 pairs, save checkpoint to output.
Report back: clip, judge score, step time, VRAM. No claims before that.
