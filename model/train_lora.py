"""LoRA fine-tune Wan2.2 TI2V-5B on Kaggle free T4. First run = test, small.
Dataset format: model/data/pairs.jsonl {"prompt": ..., "video": "clips/x.mp4"}
"""
import json, os
CONFIG = {
    "base": "Wan-AI/Wan2.2-TI2V-5B-Diffusers",
    "lora_rank": 16, "lora_alpha": 32, "lr": 1e-4,
    "frames": 49, "resolution": 480, "batch": 1, "grad_accum": 4,
    "epochs": 3, "mixed_precision": "bf16", "gradient_checkpointing": True,
}
if __name__ == "__main__":
    pairs = [json.loads(l) for l in open("model/data/pairs.jsonl")] if os.path.exists("model/data/pairs.jsonl") else []
    print(f"{len(pairs)} training pairs, config: {CONFIG}")
    print("Run on Kaggle T4: pip install diffusers transformers accelerate peft")
    print("TODO first session: verify diffusers Wan training loop on 10 pairs, 100 steps.")
