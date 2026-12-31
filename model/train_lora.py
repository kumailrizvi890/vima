"""Deprecated shim. The real trainer is model/train_vima1_lora.py.

This file used to describe LoRA training Wan2.2-TI2V-5B in bf16, which
contradicts the model card: 5B LoRA on a 16GB T4 is unproven and likely
OOMs, and T4 has no bf16 tensor cores worth using. v0 trains
Wan2.1-T2V-1.3B in fp16. Kept so old links and notes land somewhere true.
"""
import os
import subprocess
import sys

if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    print("train_lora.py is deprecated, running train_vima1_lora.py --dry-run")
    print("Real smoke on Kaggle: python3 model/train_vima1_lora.py --steps 100")
    sys.exit(subprocess.call(
        [sys.executable, os.path.join(here, "train_vima1_lora.py"), "--dry-run"]))
