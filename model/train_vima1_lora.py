"""Vima-1 LoRA training on free Kaggle T4. Real training loop, not scaffold.

Base choice (honest): Wan2.1-T2V-1.3B-diffusers trains LoRA at 480p inside
16GB T4. Wan2.2-TI2V-5B inference already proven on Kaggle, but LoRA
training it on T4 is not proven and likely OOMs; it is stage 2 once v0
weights exist and step time/VRAM are measured. Apache-2.0 base either way.

Flow matching: sample t, noisy = (1-t)*latent + t*noise, target = noise-latent.
LoRA on transformer attention only, base frozen, gradient checkpointing,
fp16 (T4 has no bf16 tensor cores worth using), 8-bit Adam if available.

Smoke: VIMA_STEPS=100. Full v0: VIMA_STEPS=800-1500 on 20-50 pairs.
Output: /kaggle/working/vima1-lora/ (pytorch_lora_weights.safetensors)
"""
import json, os, random
import torch
import torch.nn.functional as F
from diffusers import AutoencoderKLWan, WanPipeline
from peft import LoraConfig
from PIL import Image

BASE = os.environ.get("VIMA_BASE", "Wan-AI/Wan2.1-T2V-1.3B-Diffusers")
STEPS = int(os.environ.get("VIMA_STEPS", "100"))
LR = float(os.environ.get("VIMA_LR", "1e-4"))
RANK = int(os.environ.get("VIMA_RANK", "16"))
W, H, FRAMES = 480, 832, 33
DATA = os.environ.get("VIMA_DATA", "dataset/manifest.jsonl")
OUT = os.environ.get("VIMA_OUT", "/kaggle/working/vima1-lora")
TRIGGER = "vima style, "

def load_frames(path):
    import imageio.v3 as iio
    frames = list(iio.imiter(path))
    idx = [round(i * (len(frames) - 1) / (FRAMES - 1)) for i in range(FRAMES)]
    imgs = [Image.fromarray(frames[i]).convert("RGB").resize((W, H)) for i in idx]
    return imgs

def to_tensor(imgs):
    import numpy as np
    x = torch.stack([torch.from_numpy(np.array(im)).float() / 127.5 - 1 for im in imgs])
    return x.permute(3, 0, 1, 2).unsqueeze(0)  # 1,C,F,H,W

def main():
    assert torch.cuda.is_available(), "needs Kaggle GPU T4"
    pairs = [json.loads(l) for l in open(DATA) if l.strip()]
    pairs = [p for p in pairs if p.get("tier") in ("gold", "silver")]
    assert pairs, "no gold/silver pairs in manifest"
    print(f"{len(pairs)} pairs, base={BASE}, steps={STEPS}, rank={RANK}")
    pipe = WanPipeline.from_pretrained(BASE, torch_dtype=torch.float16)
    vae, transformer = pipe.vae, pipe.transformer
    vae.requires_grad_(False); transformer.requires_grad_(False)
    transformer.add_adapter(LoraConfig(
        r=RANK, lora_alpha=RANK * 2, init_lora_weights="gaussian",
        target_modules=["to_q", "to_k", "to_v", "to_out.0"]))
    transformer.enable_gradient_checkpointing()
    transformer.cuda().train()
    vae.cuda().eval()
    # cache text embeddings + latents once, frees text encoder VRAM
    cache = []
    with torch.no_grad():
        for p in pairs:
            emb, _ = pipe.encode_prompt(TRIGGER + p["prompt"], device="cuda",
                                        num_videos_per_prompt=1, do_classifier_free_guidance=False)
            if p["kind"] == "video":
                px = to_tensor(load_frames(p["path"])).cuda().half()
            else:
                img = Image.open(p["path"]).convert("RGB").resize((W, H))
                px = to_tensor([img] * FRAMES).cuda().half()
            lat = vae.encode(px).latent_dist.sample()
            lat = (lat - vae.config.latents_mean) / vae.config.latents_std if hasattr(vae.config, "latents_mean") else lat
            cache.append((emb.half(), lat.half()))
            print("cached", p["path"], tuple(lat.shape))
    del pipe.text_encoder, pipe.tokenizer
    torch.cuda.empty_cache()
    params = [q for q in transformer.parameters() if q.requires_grad]
    print(f"trainable LoRA params: {sum(q.numel() for q in params)/1e6:.1f}M")
    try:
        import bitsandbytes as bnb
        opt = bnb.optim.AdamW8bit(params, lr=LR)
    except Exception:
        opt = torch.optim.AdamW(params, lr=LR)
    for step in range(STEPS):
        emb, lat = random.choice(cache)
        noise = torch.randn_like(lat)
        t = torch.rand(1, device="cuda")
        noisy = (1 - t) * lat + t * noise
        target = noise - lat
        pred = transformer(hidden_states=noisy, timestep=(t * 1000).long(),
                           encoder_hidden_states=emb, return_dict=False)[0]
        loss = F.mse_loss(pred.float(), target.float())
        loss.backward()
        torch.nn.utils.clip_grad_norm_(params, 1.0)
        opt.step(); opt.zero_grad(set_to_none=True)
        if step % 10 == 0 or step == STEPS - 1:
            print(f"step {step}/{STEPS} loss {loss.item():.4f} "
                  f"peak {torch.cuda.max_memory_allocated()/1e9:.2f}GB", flush=True)
        if (step + 1) % 200 == 0:
            pipe.save_lora_weights(f"{OUT}-step{step+1}")
    os.makedirs(OUT, exist_ok=True)
    pipe.save_lora_weights(OUT)
    print("SAVED", OUT, os.listdir(OUT))

if __name__ == "__main__":
    main()
