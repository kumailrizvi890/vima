"""Vima-1 shared pure logic. Stdlib only, no torch, no network.

Single source of truth that model/train_vima1_lora.py, model/serve_vima1.py,
model/validate_manifest.py and the tests import. It also mirrors the engine
routing that app/page.js runs in the browser (classifyRoute, HF_SPACES,
gateway circuit breaker, quota break), so the fallback matrix can be tested
here before any of it is ported back into the app. If page.js routing
changes, change this file in the same commit or the matrix drifts.

Hard rules baked in: $0, no card, own model first, paid routes are BYOK
only and never an automatic fallback.
"""
import json
import math
import os
import re

TRIGGER = "vima style"
BASE_V0 = "Wan-AI/Wan2.1-T2V-1.3B-Diffusers"
BASE_STAGE2 = "Wan-AI/Wan2.2-TI2V-5B-Diffusers"
TRAIN_W, TRAIN_H, TRAIN_FRAMES = 480, 832, 33  # portrait, 4n+1 frames

# ---------------------------------------------------------------- engines
# cost: what the owner pays. card: whether a card must exist anywhere.
# quota: what a failed call still burns. needs: gate before the route runs.
ENGINES = [
    {"id": "vima1", "name": "Vima-1 (own LoRA)", "kind": "own",
     "cost": "$0", "card": False, "needs": "mf-vima1-endpoint set + trained weights served",
     "quota": "own GPU time only", "input": "text",
     "fail": "reroute silently to next engine, never claim Vima-1"},
    {"id": "pollinations", "name": "Pollinations Wan 2.2 fast", "kind": "free-key",
     "cost": "$0", "card": False, "needs": "free Pollinations key in browser",
     "quota": "per-key rate limit", "input": "text only, drops start frame",
     "fail": "fall through to HF chain; skipped for reference-gated or chained shots"},
    {"id": "wan", "name": "Wan 2.2 Lightning", "kind": "hf-zerogpu",
     "host": "simzy-wan222.hf.space", "ep": "generate_video", "needs_image": True,
     "cost": "$0", "card": False, "needs": "HF token for own ZeroGPU quota",
     "quota": "about 60s ZeroGPU reserved per call, failed calls still burn it",
     "input": "image+text", "fail": "next space, unless quota error then stop chain"},
    {"id": "wanbox", "name": "Wan 2.2 Toolbox", "kind": "hf-zerogpu",
     "host": "patrisius-wan22-video-toolbox.hf.space", "ep": "generate_video",
     "needs_image": True, "cost": "$0", "card": False,
     "needs": "HF token for own ZeroGPU quota",
     "quota": "about 60s ZeroGPU reserved per call, failed calls still burn it",
     "input": "image+text", "fail": "next space, unless quota error then stop chain"},
    {"id": "wanti2v", "name": "Wan 2.2 TI2V-5B", "kind": "hf-zerogpu",
     "host": "mehak2005-wan22-ti2v-5b.hf.space", "ep": "generate",
     "needs_image": True, "cost": "$0", "card": False,
     "needs": "HF token for own ZeroGPU quota",
     "quota": "about 60s ZeroGPU reserved per call, failed calls still burn it",
     "input": "image+text", "fail": "next space, unless quota error then stop chain"},
    {"id": "framepack", "name": "FramePack F1", "kind": "hf-zerogpu",
     "host": "linoyts-framepack-f1.hf.space", "ep": "process",
     "needs_image": True, "cost": "$0", "card": False,
     "needs": "HF token for own ZeroGPU quota",
     "quota": "about 60s ZeroGPU reserved per call, failed calls still burn it",
     "input": "image+text", "fail": "next space, unless quota error then stop chain"},
    {"id": "hunyuan", "name": "HunyuanVideo 1.5", "kind": "hf-zerogpu",
     "host": "multimodalart-hunyuan-video-1-5.hf.space", "ep": "generate",
     "needs_image": True, "cost": "$0", "card": False,
     "needs": "HF token for own ZeroGPU quota, takes no negative prompt",
     "quota": "about 60s ZeroGPU reserved per call, failed calls still burn it",
     "input": "image+text", "fail": "next space, unless quota error then stop chain"},
    {"id": "ltxi2v", "name": "LTX-Video Distilled (image)", "kind": "hf-zerogpu",
     "host": "lightricks-ltx-video-distilled.hf.space", "ep": "image_to_video",
     "needs_image": True, "cost": "$0", "card": False,
     "needs": "HF token for own ZeroGPU quota",
     "quota": "about 60s ZeroGPU reserved per call, failed calls still burn it",
     "input": "image+text", "fail": "next space, unless quota error then stop chain"},
    {"id": "ltx", "name": "LTX-Video Distilled", "kind": "hf-zerogpu",
     "host": "lightricks-ltx-video-distilled.hf.space", "ep": "text_to_video",
     "needs_image": False, "cost": "$0", "card": False,
     "needs": "HF token for own ZeroGPU quota",
     "quota": "about 60s ZeroGPU reserved per call, failed calls still burn it",
     "input": "text", "fail": "last HF space, then Flow handoff"},
    {"id": "flow", "name": "Google Flow handoff", "kind": "manual-free",
     "cost": "$0, 50 free credits/day", "card": False,
     "needs": "user pastes directed prompt in Flow",
     "quota": "Flow daily credits, user driven", "input": "text+photo manual",
     "fail": "never dead-end: prompt and shot spec stay saved for retry"},
    {"id": "ondevice", "name": "On-device camera render", "kind": "local",
     "cost": "$0 forever", "card": False, "needs": "nothing",
     "quota": "none", "input": "photo or idea scene",
     "fail": "always available, camera move only, not AI motion"},
    {"id": "openrouter", "name": "OpenRouter HappyWan/H3 (BYOK)", "kind": "paid-byok",
     "cost": "user key, per second, explicit approvePaid", "card": True,
     "needs": "user OpenRouter key plus per-clip spend approval",
     "quota": "user credits", "input": "image+text or text",
     "fail": "never an automatic fallback, owner is never billed"},
    {"id": "kaggle", "name": "Kaggle batch (VACE/WanGP/TI2V)", "kind": "batch-own",
     "cost": "$0, about 30 GPU-hrs/week", "card": False,
     "needs": "interactive Kaggle session, phone verified account",
     "quota": "weekly GPU hours, idle sessions still burn it",
     "input": "driver clip + gated reference", "fail": "batch only, not a web backend"},
    {"id": "modal", "name": "Modal backend", "kind": "rejected",
     "cost": "free credit but card on file required", "card": True,
     "needs": "card, so it breaks the hard $0/no-card rule",
     "quota": "monthly credit", "input": "image+text",
     "fail": "do not route here until the no-card rule changes"},
]
ENGINE_BY_ID = {e["id"]: e for e in ENGINES}
HF_ORDER_DEFAULT = ["wan", "wanbox", "wanti2v", "framepack", "hunyuan", "ltxi2v", "ltx"]

CAPABILITY = {"wan": "Vima Motion", "wanbox": "Vima Motion", "wanti2v": "Vima Motion",
              "framepack": "Vima Longtake", "ltxi2v": "Vima Draft", "ltx": "Vima Draft",
              "hunyuan": "Vima Cinema", "pollinations": "Vima Motion",
              "vima1": "Vima-1", "image": "Vima Image", "edit": "Vima Edit"}

# Task routing mirrored from classifyRoute in app/page.js. Cars first on
# purpose: snow/street words used to send car legs to Hunyuan, which takes
# no negative prompt and ignores duration.
TASK_ROUTES = [
    ("car", ["diecast", "windowsill", "taillight", "rear three-quarter",
             "black wheels", "amg", "porsche", "mercedes", "car reel", "tunnel drive"],
     ["wan", "wanbox", "wanti2v", "framepack", "ltxi2v", "hunyuan", "ltx"],
     "car identity lock, rear three-quarter"),
    ("anime", ["anime", "manga", "cartoon", "pixar", "ghibli", "animated", "chibi"],
     ["wan", "wanbox", "wanti2v", "hunyuan", "framepack", "ltxi2v", "ltx"],
     "stylized character motion"),
    ("product", ["product", "shoe", "watch", "perfume", "bottle",
                 "car commercial", "advert", "logo", "brand"],
     ["hunyuan", "wan", "wanbox", "wanti2v", "framepack", "ltxi2v", "ltx"],
     "clean cinematic product shot"),
    ("food", ["food", "eating", "chef", "cooking", "burger", "pizza", "coffee", "kitchen"],
     ["wan", "wanbox", "wanti2v", "hunyuan", "framepack", "ltxi2v", "ltx"],
     "appetizing close motion"),
    ("face", ["face", "portrait", "woman", "man", "girl", "boy", "kid",
              "child", "person", "smile", "eyes"],
     ["wan", "wanbox", "wanti2v", "framepack", "hunyuan", "ltxi2v", "ltx"],
     "identity and expression stability"),
    ("landscape", ["landscape", "mountain", "ocean", "beach", "forest", "sunset",
                   "city", "street", "aerial", "drone", "skyline", "desert", "snow"],
     ["hunyuan", "wan", "wanbox", "wanti2v", "ltxi2v", "framepack", "ltx"],
     "cinematic scenery"),
    ("action", ["run", "jump", "fight", "dance", "skate", "surf", "race",
                "chase", "explode", "action", "sport", "drift"],
     ["wan", "wanbox", "wanti2v", "framepack", "hunyuan", "ltxi2v", "ltx"],
     "high motion intensity"),
    ("character", ["robot", "character", "monster", "creature", "hero",
                   "cat", "dog", "animal"],
     ["wan", "wanbox", "wanti2v", "hunyuan", "framepack", "ltxi2v", "ltx"],
     "character consistency"),
]


def classify_route(prompt, spec=None, duration=3, has_image=False):
    """Mirror of classifyRoute in app/page.js. Returns task/order/why."""
    spec = spec or {}
    t = " ".join([prompt or "", spec.get("subject", ""), spec.get("action", ""),
                  spec.get("setting", ""), spec.get("mood", "")]).lower()
    task, order, why = "realistic", list(HF_ORDER_DEFAULT), "real motion default"
    for name, words, route_order, route_why in TASK_ROUTES:
        if any(w in t for w in words):
            task, order, why = name, list(route_order), route_why
            break
    if any(w in t for w in ["fast", "explode", "crash", "race", "spin", "dance", "fight"]):
        motion = "high"
    elif any(w in t for w in ["slow", "calm", "gentle", "still", "quiet", "dreamy"]):
        motion = "low"
    else:
        motion = "medium"
    if duration >= 8 or any(w in t for w in ["long take", "one take", "journey",
                                             "walk through", "continuous"]):
        order = ["framepack"] + [x for x in order if x != "framepack"]
        why = "long continuous motion"
    # Word boundaries here on purpose: substring matching sends every
    # "walk through" prompt to draft because "through" contains "rough".
    # app/page.js still has that bug, see ENGINE_ROUTES.md gaps.
    if re.search(r"\b(draft|quick|preview|fast test|rough)\b", t):
        order = ["ltxi2v", "ltx"] + [x for x in order if not x.startswith("ltx")]
        why = "fast draft first"
    return {"task": task, "motion": motion, "duration": duration,
            "has_image": has_image, "order": order,
            "capability": CAPABILITY[order[0]], "why": why}


def build_chain(prompt, spec=None, duration=3, has_image=False,
                vima1_endpoint=False, pollinations_key=False,
                reference_gate=False, chain_from_prev=False,
                circuit_open_ids=(), free_model="auto"):
    """Full ordered fallback chain for one generation, own model first.

    Pollinations is text only and discards the gated start frame, so it is
    skipped for reference-gated or match-cut chained shots (agent rule).
    Paid BYOK and Modal never appear: they are not automatic fallbacks.
    """
    route = classify_route(prompt, spec, duration, has_image)
    chain = []
    if vima1_endpoint:
        chain.append("vima1")
    if pollinations_key and not reference_gate and not chain_from_prev:
        chain.append("pollinations")
    if free_model != "auto":
        hf = [free_model] if free_model in ENGINE_BY_ID else []
    else:
        hf = route["order"]
    chain += [x for x in hf if x not in set(circuit_open_ids)]
    chain.append("flow")       # manual handoff, never dead-end
    chain.append("ondevice")   # always available last resort
    return {"route": route, "chain": chain}


QUOTA_RE = re.compile(r"quota|rejected|used up", re.I)


def next_action(engine_id, error_message):
    """What to do after one engine fails. Quota errors stop the HF chain:
    ZeroGPU reserves about 60s per call and failed calls still burn it, so
    cascading through every space torches the day quota in one click."""
    msg = error_message or ""
    if engine_id in ("vima1", "pollinations"):
        return "next"  # silent reroute, no quota cascade risk
    if QUOTA_RE.search(msg):
        return "stop_chain_flow_handoff"
    if re.search(r"timed out|timeout", msg, re.I):
        return "next"
    return "next"


def gateway_record(state, engine_id, ok, now_ms, quota_seconds=60):
    """Circuit breaker mirror: 2 fails opens the circuit for 30 minutes."""
    cur = dict(state.get(engine_id) or
               {"fails": 0, "open_until": 0, "calls": 0, "quota_used": 0, "last_ok": 0})
    fails = 0 if ok else cur["fails"] + 1
    cur.update({
        "fails": fails,
        "open_until": now_ms + 30 * 60 * 1000 if (not ok and fails >= 2) else cur["open_until"],
        "calls": cur["calls"] + 1,
        "quota_used": cur["quota_used"] + quota_seconds,
        "last_ok": now_ms if ok else cur["last_ok"],
    })
    return {**state, engine_id: cur}


# ---------------------------------------------------------------- manifest
TIERS = ("gold", "silver", "teacher", "candidate", "reject")
TRAINABLE_TIERS = ("gold", "silver")
KINDS = ("video", "image", "prompt")
TIER_WEIGHT = {"gold": 2.0, "silver": 1.0}
EM_DASH = "\u2014"
# Words that summon text or plates into frames. Captions for training must
# not teach the model to render them.
RISKY_CAPTION_WORDS = ("license plate", "watermark", "subtitle", "caption text",
                       "logo text", "readable text")


def prompt_problems(prompt):
    problems = []
    if not prompt or not isinstance(prompt, str) or len(prompt.strip()) < 12:
        problems.append("prompt missing or under 12 chars")
        return problems
    if EM_DASH in prompt:
        problems.append("prompt contains an em dash")
    if TRIGGER in prompt.lower():
        problems.append("prompt already contains the trigger, trainer adds it")
    low = prompt.lower()
    for w in RISKY_CAPTION_WORDS:
        if w in low:
            problems.append(f"prompt mentions {w!r}, teaches text rendering")
    if len(prompt) > 400:
        problems.append("prompt over 400 chars, caption too long for LoRA pair")
    return problems


def load_manifest(path):
    rows, errors = [], []
    with open(path, encoding="utf-8") as f:
        for i, line in enumerate(f, 1):
            line = line.strip()
            if not line:
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError as e:
                errors.append(f"line {i}: bad JSON ({e.msg})")
    return rows, errors


def validate_manifest(rows, root="."):
    """Schema, file, tier and balance checks. Returns a report dict.

    Trainable means tier gold/silver with a real file on disk. Teacher rows
    are prompts only until a clip is generated and judge-filtered.
    """
    errors, warnings = [], []
    seen_ids, seen_paths, seen_prompts = set(), set(), set()
    tiers, kinds, categories = {}, {}, {}
    trainable = []
    image_pairs = 0
    for row in rows:
        rid = row.get("id", "<no id>")
        for field in ("id", "prompt", "tier", "kind", "category"):
            if field not in row:
                errors.append(f"{rid}: missing field {field}")
        if rid in seen_ids:
            errors.append(f"{rid}: duplicate id")
        seen_ids.add(rid)
        tier, kind = row.get("tier"), row.get("kind")
        if tier not in TIERS:
            errors.append(f"{rid}: tier {tier!r} not in {TIERS}")
        if kind not in KINDS:
            errors.append(f"{rid}: kind {kind!r} not in {KINDS}")
        tiers[tier] = tiers.get(tier, 0) + 1
        kinds[kind] = kinds.get(kind, 0) + 1
        categories[row.get("category")] = categories.get(row.get("category"), 0) + 1
        for p in prompt_problems(row.get("prompt", "")):
            errors.append(f"{rid}: {p}")
        norm = re.sub(r"\s+", " ", (row.get("prompt") or "").strip().lower())
        if norm in seen_prompts:
            warnings.append(f"{rid}: duplicate prompt")
        seen_prompts.add(norm)
        path = row.get("path")
        if tier in TRAINABLE_TIERS:
            if kind == "prompt" or not path:
                errors.append(f"{rid}: trainable tier needs a video or image path")
            elif not os.path.isfile(os.path.join(root, path)):
                errors.append(f"{rid}: file not found: {path}")
            else:
                if path in seen_paths:
                    warnings.append(f"{rid}: same file as another row: {path}")
                seen_paths.add(path)
                if os.path.getsize(os.path.join(root, path)) < 4096:
                    errors.append(f"{rid}: file suspiciously small: {path}")
                trainable.append(row)
            if kind == "image":
                image_pairs += 1
            if row.get("judge") is None and tier == "gold":
                errors.append(f"{rid}: gold tier needs a judge score")
        elif tier == "teacher" and path:
            warnings.append(f"{rid}: teacher row has a path, promote tier "
                            "only after judge filter")
    if image_pairs:
        warnings.append(f"{image_pairs} image pairs, trainer applies slow pan "
                        "so they do not teach a frozen frame")
    n = len(trainable)
    gold = sum(1 for r in trainable if r["tier"] == "gold")
    videos = sum(1 for r in trainable if r["kind"] == "video")
    if n == 0:
        warnings.append("zero trainable pairs, training cannot start")
    if videos == 0 and n:
        warnings.append("no real video pairs yet, image pan pairs teach style "
                        "and camera drift only, not subject motion")
    if gold == 0 and n:
        warnings.append("no gold pairs yet, smoke test only, do not ship weights")
    readiness = {
        "trainable": n, "gold": gold, "video_pairs": videos,
        "smoke_ready": n >= 8 and not errors,
        "full_v0_ready": n >= 20 and videos >= 10 and not errors,
        "verdict": ("full v0 ready" if n >= 20 and videos >= 10 and not errors
                    else "smoke ready (100 steps), full v0 needs 20+ pairs "
                         "with 10+ real videos" if n >= 8 and not errors
                    else "not ready"),
    }
    return {"rows": len(rows), "tiers": tiers, "kinds": kinds,
            "categories": categories, "errors": errors, "warnings": warnings,
            "trainable_rows": trainable, "readiness": readiness}


# ---------------------------------------------------------------- training
def shifted_timestep(u, shift=3.0):
    """Flow-matching timestep with Wan style shift. u uniform in [0,1).
    shift 3.0 is the Wan 480p setting: spends more steps at high noise
    where layout and motion form, instead of uniform t."""
    u = min(max(u, 0.0), 0.999999)
    return shift * u / (1.0 + (shift - 1.0) * u)


def lr_at(step, total_steps, base_lr, warmup_frac=0.05, floor_frac=0.1):
    """Linear warmup then cosine decay to floor_frac of base_lr."""
    if total_steps <= 1:
        return base_lr
    warmup = max(1, int(total_steps * warmup_frac))
    if step < warmup:
        return base_lr * (step + 1) / warmup
    p = (step - warmup) / max(1, total_steps - warmup)
    return base_lr * (floor_frac + (1 - floor_frac) * 0.5 * (1 + math.cos(math.pi * p)))


def sample_weights(rows):
    return [TIER_WEIGHT.get(r.get("tier"), 1.0) for r in rows]


# ---------------------------------------------------------------- serving
ASPECT_SIZES = {"9:16": (480, 832), "16:9": (832, 480), "1:1": (640, 640),
                "4:3": (832, 640), "3:4": (640, 832)}


def serve_spec(body):
    """Validate a /generate body the way the app sends it
    ({prompt, duration, aspect}) and map it to Wan call parameters.
    Frames are 4n+1 at 16fps, clamped so a bad request cannot OOM the T4."""
    if not isinstance(body, dict):
        raise ValueError("body must be a JSON object")
    prompt = (body.get("prompt") or "").strip()
    if not prompt:
        raise ValueError("prompt required")
    if len(prompt) > 2000:
        raise ValueError("prompt over 2000 chars")
    duration = body.get("duration", 3)
    try:
        duration = float(duration)
    except (TypeError, ValueError):
        raise ValueError("duration must be a number")
    duration = min(5.0, max(1.0, duration))
    aspect = body.get("aspect", "9:16")
    if aspect not in ASPECT_SIZES:
        aspect = "9:16"
    width, height = ASPECT_SIZES[aspect]
    frames = int(round(duration * 16))
    frames = max(17, min(81, frames))
    frames = ((frames - 1) // 4) * 4 + 1  # Wan needs 4n+1
    seed = body.get("seed", 42)
    try:
        seed = int(seed)
    except (TypeError, ValueError):
        seed = 42
    steps = body.get("steps", 30)
    try:
        steps = int(steps)
    except (TypeError, ValueError):
        steps = 30
    steps = min(50, max(10, steps))
    return {"prompt": f"{TRIGGER}, {prompt}" if TRIGGER not in prompt.lower() else prompt,
            "width": width, "height": height, "num_frames": frames,
            "duration": duration, "aspect": aspect, "seed": seed,
            "num_inference_steps": steps, "guidance_scale": 5.0,
            "negative_prompt": ("blurry, low quality, deformed, morphing, "
                                "static, frozen, still image, watermark, text, "
                                "captions, logo, gibberish plate")}


def weights_problem(lora_path):
    """Honest serving gate: no weights on disk, no Vima-1 claim."""
    if not lora_path:
        return "VIMA_LORA is not set, no trained weights, do not serve or claim Vima-1"
    if not os.path.exists(lora_path):
        return f"VIMA_LORA path does not exist: {lora_path}"
    if os.path.isdir(lora_path):
        names = os.listdir(lora_path)
        if not any(n.endswith((".safetensors", ".bin")) for n in names):
            return (f"VIMA_LORA directory has no adapter weights file: "
                    f"{lora_path} (found {sorted(names)[:5]})")
    elif not lora_path.endswith((".safetensors", ".bin")):
        return f"VIMA_LORA file is not adapter weights: {lora_path}"
    return None
