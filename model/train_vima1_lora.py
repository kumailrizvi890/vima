"""Vima-1 LoRA training on free Kaggle T4. Real training loop, not scaffold.

Base choice (honest): Wan2.1-T2V-1.3B-Diffusers trains LoRA at 480x832
inside a 16GB T4. Wan2.2-TI2V-5B inference is proven on Kaggle, LoRA
training it on T4 is not proven and likely OOMs, so it is stage 2 once v0
weights exist and step time and VRAM are measured. Apache-2.0 either way.

Quota discipline: manifest preflight runs before torch is even imported,
so a bad dataset costs zero GPU minutes. Text embeddings are cached with
only the text encoder on GPU, then it is deleted before the transformer
moves over, so peak VRAM never holds umt5-xxl plus transformer plus VAE.
Latents and embeddings are cached on CPU. Image pairs get a slow pan so
they teach camera drift instead of a frozen frame.

Flow matching: shifted timestep t, noisy = (1-t)*latent + t*noise,
target = noise - latent. LoRA on transformer attention only, base frozen,
gradient checkpointing, fp16 (T4 has no bf16 tensor cores worth using),
8-bit Adam if available, warmup plus cosine LR, gold pairs sampled 2x.

Smoke: --steps 100. Full v0: --steps 800 to 1500, needs the validator
full level (20+ pairs, 10+ real videos). Output: VIMA_OUT or
/kaggle/working/vima1-lora with pytorch_lora_weights.safetensors plus
train_state.json (config, manifest hash, loss history) for judge_compare.

Local check with no GPU and no torch:
  python3 model/train_vima1_lora.py --dry-run
"""
import argparse
import hashlib
import math
import json
import os
import random
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from vima_common import (  # noqa: E402
    BASE_V0, TRAIN_FRAMES, TRAIN_H, TRAIN_W, TRIGGER, load_manifest,
    lr_at, sample_weights, shifted_timestep, validate_manifest,
)

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)


def parse_args():
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", default=os.environ.get(
        "VIMA_DATA", os.path.join(HERE, "data", "manifest.jsonl")))
    ap.add_argument("--root", default=os.environ.get("VIMA_ROOT", ROOT),
                    help="repo root that manifest paths are relative to")
    ap.add_argument("--base", default=os.environ.get("VIMA_BASE", BASE_V0))
    ap.add_argument("--steps", type=int,
                    default=int(os.environ.get("VIMA_STEPS", "100")))
    ap.add_argument("--lr", type=float,
                    default=float(os.environ.get("VIMA_LR", "1e-4")))
    ap.add_argument("--rank", type=int,
                    default=int(os.environ.get("VIMA_RANK", "16")))
    ap.add_argument("--shift", type=float,
                    default=float(os.environ.get("VIMA_SHIFT", "3.0")))
    ap.add_argument("--seed", type=int,
                    default=int(os.environ.get("VIMA_SEED", "42")))
    ap.add_argument("--out", default=os.environ.get(
        "VIMA_OUT", "/kaggle/working/vima1-lora"))
    ap.add_argument("--checkpoint-every", type=int, default=200)
    ap.add_argument("--dry-run", action="store_true",
                    help="validate manifest and print plan, no torch, no GPU")
    return ap.parse_args()


def preflight(args):
    """Fail before any GPU work. Returns trainable rows and manifest hash."""
    if not os.path.isfile(args.manifest):
        sys.exit(f"manifest not found: {args.manifest}\n"
                 "Build it: python3 model/build_manifest.py")
    rows, load_errors = load_manifest(args.manifest)
    report = validate_manifest(rows, root=args.root)
    errors = load_errors + report["errors"]
    for w in report["warnings"]:
        print(f"  warn: {w}")
    if errors:
        for e in errors:
            print(f"  ERROR: {e}")
        sys.exit("preflight failed, fix the manifest before burning GPU quota")
    ready = report["readiness"]
    print(f"preflight ok: {ready['trainable']} trainable pairs "
          f"({ready['gold']} gold, {ready['video_pairs']} real videos), "
          f"verdict: {ready['verdict']}")
    if args.steps > 200 and not ready["full_v0_ready"]:
        sys.exit(f"refusing {args.steps} steps: full v0 needs 20+ pairs with "
                 "10+ real videos. Run a 100 step smoke, or grow the dataset. "
                 "Long training on image pans alone teaches drift, not motion.")
    digest = hashlib.sha256(open(args.manifest, "rb").read()).hexdigest()[:16]
    return report["trainable_rows"], digest


def pan_frames(img, frames=TRAIN_FRAMES, w=TRAIN_W, h=TRAIN_H):
    """Slow zoom pan over a still, so image pairs carry real frame delta.
    Repeating one frame 33 times teaches the model to freeze."""
    from PIL import Image
    scale = max(w / img.width, h / img.height) * 1.12
    big = img.resize((round(img.width * scale), round(img.height * scale)),
                     Image.LANCZOS)
    max_x, max_y = big.width - w, big.height - h
    out = []
    for i in range(frames):
        p = i / max(1, frames - 1)
        ease = p * p * (3 - 2 * p)
        x = round(max_x * (0.35 + 0.3 * ease))
        y = round(max_y * (0.35 + 0.3 * ease))
        out.append(big.crop((x, y, x + w, y + h)))
    return out


def save_adapter(pipe, transformer, out_dir):
    """Save LoRA weights and prove the file landed.

    diffusers save_lora_weights(dir) with no layers passed saves
    nothing (transformer_lora_layers defaults to None), so the old
    call would burn the whole smoke then lose the weights at save.
    Extract the peft state dict explicitly and verify on disk."""
    from peft.utils import get_peft_model_state_dict
    layers = get_peft_model_state_dict(transformer)
    if not layers:
        raise RuntimeError("empty LoRA state dict, adapter not attached")
    pipe.save_lora_weights(out_dir, transformer_lora_layers=layers)
    saved = [f for f in os.listdir(out_dir)
             if f.endswith((".safetensors", ".bin"))]
    if not saved:
        raise RuntimeError(f"save_lora_weights wrote no weights in {out_dir}")
    return saved


def finite_or_abort(value, step):
    """fp16 pure training on T4 can NaN. Without this the loop burns the
    rest of the quota stepping on NaN and saves garbage weights that look
    trained. Abort loud, the half-run checkpoint stays usable."""
    if not math.isfinite(value):
        raise SystemExit(f"loss not finite at step {step}: {value}, "
                         "aborting before quota burns on NaN weights, "
                         "half-run checkpoint is the fallback")
    return value


def grad_norm_or_abort(norm, step):
    """Frozen base plus gradient checkpointing can silently deliver zero
    grads to the LoRA params (reentrant checkpointing with no grad
    requiring input). Then every step is a no-op and the smoke saves
    random init weights that look trained. clip_grad_norm_ already
    computes the total norm, so a zero or non-finite norm aborts loud
    on step 0 instead of burning the whole quota."""
    value = float(norm)
    if not math.isfinite(value) or value == 0.0:
        raise SystemExit(f"LoRA grad norm {value} at step {step}: adapter "
                         "is not receiving gradients, aborting before "
                         "quota burns on untrained weights")
    return value


def load_video_frames(path, frames=TRAIN_FRAMES, w=TRAIN_W, h=TRAIN_H):
    """Sample frames without holding the whole clip in RAM."""
    import imageio.v3 as iio
    from PIL import Image
    try:
        total = iio.improps(path).shape[0]
    except Exception:
        total = None
    if total:
        idx = [round(i * (total - 1) / (frames - 1)) for i in range(frames)]
        picked = [iio.imread(path, index=i) for i in idx]
    else:
        print(f"  warn: frame count unknown for {path}, reading sequentially")
        all_frames = list(iio.imiter(path))
        idx = [round(i * (len(all_frames) - 1) / (frames - 1))
               for i in range(frames)]
        picked = [all_frames[i] for i in idx]
    return [Image.fromarray(f).convert("RGB").resize((w, h)) for f in picked]


def main():
    args = parse_args()
    pairs, manifest_hash = preflight(args)
    plan = {"base": args.base, "steps": args.steps, "lr": args.lr,
            "rank": args.rank, "shift": args.shift, "seed": args.seed,
            "size": [TRAIN_W, TRAIN_H], "frames": TRAIN_FRAMES,
            "pairs": len(pairs), "manifest_sha256_16": manifest_hash,
            "out": args.out, "trigger": TRIGGER}
    print("plan:", json.dumps(plan))
    if args.dry_run:
        print("dry run ok: manifest valid, plan printed, no GPU touched")
        return 0

    import numpy as np
    import torch
    import torch.nn.functional as F
    from diffusers import WanPipeline
    from peft import LoraConfig
    from PIL import Image

    assert torch.cuda.is_available(), "needs Kaggle GPU T4, enable accelerator"
    print("GPU:", torch.cuda.get_device_name(0), flush=True)
    random.seed(args.seed)
    torch.manual_seed(args.seed)

    pipe = WanPipeline.from_pretrained(args.base, torch_dtype=torch.float16)
    vae, transformer = pipe.vae, pipe.transformer
    vae.requires_grad_(False)
    transformer.requires_grad_(False)
    transformer.add_adapter(LoraConfig(
        r=args.rank, lora_alpha=args.rank * 2, init_lora_weights="gaussian",
        target_modules=["to_q", "to_k", "to_v", "to_out.0"]))
    # Jan 1 smoke NaN at step 1: pure-fp16 LoRA params + AdamW, no
    # scaler. Keep LoRA master weights fp32, autocast the forward,
    # scale the backward. Base stays frozen fp16.
    for q in transformer.parameters():
        if q.requires_grad:
            q.data = q.data.float()
    # Non-reentrant checkpointing plus grad-requiring inputs: with the
    # base frozen, reentrant checkpointing can cut grad flow to the
    # LoRA params entirely (grad_norm_or_abort is the loud backstop).
    try:
        transformer.enable_gradient_checkpointing(
            gradient_checkpointing_kwargs={"use_reentrant": False})
    except TypeError:
        transformer.enable_gradient_checkpointing()
    if hasattr(transformer, "enable_input_require_grads"):
        transformer.enable_input_require_grads()
    if hasattr(transformer, "config"):
        transformer.config.use_cache = False

    # Cache text embeddings with only the text encoder on GPU. umt5-xxl is
    # the big resident, transformer stays on CPU until it is deleted.
    embeddings = []
    pipe.text_encoder.cuda().eval()
    with torch.no_grad():
        for p in pairs:
            prompt = f"{TRIGGER}, {p['prompt']}"
            try:
                emb, _ = pipe.encode_prompt(
                    prompt, device="cuda", num_videos_per_prompt=1,
                    do_classifier_free_guidance=False)
            except TypeError:
                emb, _ = pipe.encode_prompt(
                    prompt, num_videos_per_prompt=1,
                    do_classifier_free_guidance=False)
            embeddings.append(emb.detach().to("cpu", torch.float16))
    del pipe.text_encoder, pipe.tokenizer
    torch.cuda.empty_cache()
    print(f"cached {len(embeddings)} text embeddings, text encoder freed")

    # Cache latents with only the VAE on GPU, fp32 VAE for stable encode.
    # latents_mean and latents_std are per channel lists, they must be
    # reshaped to 1,z,1,1,1 or they broadcast against the width axis.
    vae.to("cuda", torch.float32).eval()
    mean = std = None
    if hasattr(vae.config, "latents_mean") and hasattr(vae.config, "latents_std"):
        z = len(vae.config.latents_mean)
        mean = torch.tensor(vae.config.latents_mean).view(1, z, 1, 1, 1).cuda()
        std = torch.tensor(vae.config.latents_std).view(1, z, 1, 1, 1).cuda()
    cache = []
    with torch.no_grad():
        for p, emb in zip(pairs, embeddings):
            path = os.path.join(args.root, p["path"])
            if p["kind"] == "video":
                imgs = load_video_frames(path)
            else:
                imgs = pan_frames(Image.open(path).convert("RGB"))
            x = torch.stack([torch.from_numpy(np.array(im)).float() / 127.5 - 1
                             for im in imgs])
            px = x.permute(3, 0, 1, 2).unsqueeze(0).cuda()  # 1,C,F,H,W
            lat = vae.encode(px).latent_dist.sample()
            if mean is not None and lat.shape[1] == mean.shape[1]:
                lat = (lat - mean) / std
            cache.append((emb, lat.detach().to("cpu", torch.float16)))
            print("cached", p["id"], tuple(lat.shape), flush=True)
    vae.to("cpu")
    torch.cuda.empty_cache()

    transformer.cuda().train()
    params = [q for q in transformer.parameters() if q.requires_grad]
    print(f"trainable LoRA params: {sum(q.numel() for q in params) / 1e6:.1f}M")
    try:
        import bitsandbytes as bnb
        opt = bnb.optim.AdamW8bit(params, lr=args.lr)
        print("optimizer: AdamW8bit")
    except Exception:
        opt = torch.optim.AdamW(params, lr=args.lr)
        print("optimizer: AdamW (bitsandbytes unavailable)")

    # Prove the save path before the loop, not after 100 steps: a broken
    # save must fail in seconds, while quota is still intact.
    import shutil
    import tempfile
    probe = tempfile.mkdtemp(prefix="vima1-save-probe-")
    try:
        print("save probe ok:", save_adapter(pipe, transformer, probe))
    finally:
        shutil.rmtree(probe, ignore_errors=True)
    # A 100 step smoke with checkpoint-every 200 never checkpoints, so a
    # late crash loses everything. Checkpoint at half the run at least.
    if args.checkpoint_every >= args.steps:
        args.checkpoint_every = max(10, args.steps // 2)

    scaler = torch.amp.GradScaler("cuda")
    weights = sample_weights(pairs)
    rng = random.Random(args.seed)
    loss_ema, history, started = None, [], time.time()
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    for step in range(args.steps):
        for group in opt.param_groups:
            group["lr"] = lr_at(step, args.steps, args.lr)
        emb, lat = rng.choices(cache, weights=weights, k=1)[0]
        emb, lat = emb.cuda(), lat.cuda().float()
        noise = torch.randn_like(lat)
        t = shifted_timestep(rng.random(), args.shift)
        noisy = (1 - t) * lat + t * noise
        target = noise - lat
        with torch.autocast("cuda", dtype=torch.float16):
            pred = transformer(hidden_states=noisy.half(),
                               timestep=torch.tensor([t * 1000.0], device="cuda"),
                               encoder_hidden_states=emb,
                               return_dict=False)[0]
        loss = F.mse_loss(pred.float(), target)
        finite_or_abort(loss.item(), step)
        scaler.scale(loss).backward()
        scaler.unscale_(opt)
        grad_norm_or_abort(
            torch.nn.utils.clip_grad_norm_(params, 1.0).item(), step)
        scaler.step(opt)
        scaler.update()
        opt.zero_grad(set_to_none=True)
        item = loss.item()
        loss_ema = item if loss_ema is None else 0.9 * loss_ema + 0.1 * item
        if step % 10 == 0 or step == args.steps - 1:
            elapsed = time.time() - started
            print(f"step {step}/{args.steps} loss {item:.4f} "
                  f"ema {loss_ema:.4f} lr {opt.param_groups[0]['lr']:.2e} "
                  f"peak {torch.cuda.max_memory_allocated() / 1e9:.2f}GB "
                  f"{elapsed / max(1, step + 1):.1f}s/step", flush=True)
            history.append({"step": step, "loss": round(item, 4),
                            "ema": round(loss_ema, 4)})
        if args.checkpoint_every and (step + 1) % args.checkpoint_every == 0 \
                and step + 1 < args.steps:
            ckpt = f"{args.out}-step{step + 1}"
            save_adapter(pipe, transformer, ckpt)
            print("checkpoint", ckpt, flush=True)

    os.makedirs(args.out, exist_ok=True)
    save_adapter(pipe, transformer, args.out)
    state = {**plan, "loss_history": history,
             "final_ema": round(loss_ema, 4) if loss_ema else None,
             "peak_vram_gb": round(torch.cuda.max_memory_allocated() / 1e9, 2),
             "seconds": round(time.time() - started, 1),
             "pair_ids": [p["id"] for p in pairs],
             "next": "judge_compare base vs LoRA same prompts and seeds, "
                     "ship only if LoRA wins judge and own eyes"}
    with open(os.path.join(args.out, "train_state.json"), "w") as f:
        json.dump(state, f, indent=2)
    print("SAVED", args.out, sorted(os.listdir(args.out)))
    print("Stop the Kaggle session now, idle GPU still burns quota.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
