"""Base vs Vima-1 LoRA, same prompts/seeds. Judge = app quality gates
(motion, luma, text risk) computed on frames + own-eyes contact sheets.
LoRA ships only if it beats base on judge and own eyes, else more training."""
import os, subprocess, sys
PROMPTS = [
    "matte black sports sedan rear three quarter wet night street handheld",
    "sports car in snow handheld walkaround reflections",
    "rainy Seattle street night neon reflections dolly in",
    "kid eating food dramatically cinematic close up",
]
def sheet(mp4, out):
    subprocess.run(["ffmpeg", "-y", "-i", mp4, "-vf",
                    "select='eq(n\\,0)+eq(n\\,16)+eq(n\\,32)+eq(n\\,48)',tile=4x1",
                    "-frames:v", "1", out], check=False, capture_output=True)
if __name__ == "__main__":
    print("Generate base and lora clips per prompt on Kaggle, then:")
    print("python judge_compare.py base/ lora/  -> sheets in compare/")
    os.makedirs("compare", exist_ok=True)
    for d in sys.argv[1:]:
        for f in sorted(os.listdir(d)):
            if f.endswith(".mp4"):
                sheet(os.path.join(d, f), f"compare/{os.path.basename(d)}-{f}.jpg")
    print(os.listdir("compare"))
