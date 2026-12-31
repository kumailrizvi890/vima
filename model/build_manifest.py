"""Build model/data/manifest.jsonl from assets that really exist in repo.

Silver rows: the 16 Pexels posters in public/hero (free license, ids in
public/hero/SOURCES.md), captioned from looking at each frame. Image pairs
get a slow pan in the trainer so they teach style and camera drift, not a
frozen frame. They are silver, never gold: no judge score, no real motion.

Teacher rows: the 24 prompts in model/data/pairs.jsonl. Those clip files
never existed, so they stay tier teacher until a clip is generated on free
GPU and passes the judge. Promoting a teacher row without a judged clip
would poison training with unverified motion.

Gold rows: none yet. Gold needs a real clip, a judge score, and own eyes.
The C63 VACE legs stay out until a leg passes judge and own eyes, plate
flaw and all. Contact sheets in cycle folders are judge evidence, not
training frames, and are never manifest rows.

Usage: python3 model/build_manifest.py [--check]
"""
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# file, pexels id, category, caption. Captions describe the actual frame
# plus the camera move the trainer pan will simulate.
SILVER = [
    ("astronaut.jpg", 7169854, "space",
     "astronaut in dark suit standing on pale sand under smoky night sky, slow dolly in"),
    ("canyon.jpg", 18188767, "nature",
     "red sunset over dark desert canyon ridges, slow aerial push in"),
    ("chef.jpg", 7205249, "food",
     "chef tossing a pan with tall flames in a dark kitchen, handheld close up"),
    ("concert.jpg", 1105666, "life",
     "concert crowd hands up in warm stage light and haze, crash zoom"),
    ("desert.jpg", 15997406, "nature",
     "huge sun setting over desert horizon, locked off then slow push in"),
    ("face.jpg", 3408350, "city",
     "woman with umbrella on rainy neon city street at night, handheld follow"),
    ("forest.jpg", 13837312, "nature",
     "misty green mountain valley with thin waterfall, slow crane up"),
    ("horse.jpg", 27948125, "action",
     "rider on horse silhouetted in golden dust at sunset, tracking shot"),
    ("kitten.jpg", 16821500, "life",
     "small kitten peeking from a cardboard box in grass, slow dolly in"),
    ("mic.jpg", 36650871, "product",
     "vintage chrome microphone on black background, slow orbit"),
    ("mountain.jpg", 29877247, "nature",
     "granite valley with waterfall and morning light, aerial pullback"),
    ("seattle.jpg", 336512, "seattle",
     "Seattle skyline and Space Needle at night, slow orbit"),
    ("skate.jpg", 1996969, "sport",
     "skateboarder mid air trick under concrete arches, handheld follow"),
    ("surfer.jpg", 17685537, "sport",
     "surfer on a small ocean wave near shore at dusk, aerial pullback"),
    ("waterfall.jpg", 594969, "nature",
     "waterfall in foggy dark green forest, slow push in"),
]
# Dense signage in frame teaches gibberish signs. Candidate until cropped
# clean or replaced, not trainable as silver.
CANDIDATE = [
    ("tokyo.jpg", 4344758, "city",
     "narrow Tokyo alley at night after rain, dolly in",
     "dense signs in frame, crop or replace before training"),
]


def build_rows():
    rows = []
    for name, pexels_id, category, caption in SILVER:
        rows.append({
            "id": f"silver-{name[:-4]}", "prompt": caption, "tier": "silver",
            "kind": "image", "category": category,
            "path": f"public/hero/{name}", "judge": None,
            "source": f"pexels {pexels_id} free license, public/hero/SOURCES.md",
            "note": "image pair, trainer slow pan, style and camera drift only",
        })
    for name, pexels_id, category, caption, note in CANDIDATE:
        rows.append({
            "id": f"candidate-{name[:-4]}", "prompt": caption,
            "tier": "candidate", "kind": "image", "category": category,
            "path": f"public/hero/{name}", "judge": None,
            "source": f"pexels {pexels_id} free license, public/hero/SOURCES.md",
            "note": note,
        })
    pairs_path = os.path.join(HERE, "data", "pairs.jsonl")
    with open(pairs_path, encoding="utf-8") as f:
        for line in f:
            if not line.strip():
                continue
            p = json.loads(line)
            rows.append({
                "id": f"teacher-{p['id']:02d}", "prompt": p["prompt"],
                "tier": "teacher", "kind": "prompt",
                "category": p.get("category", "life"), "path": None,
                "judge": None, "judge_min": p.get("judge_min", 45),
                "source": "model/data/pairs.jsonl teacher prompt, no clip yet",
                "note": "generate on free GPU, judge filter, then promote",
            })
    return rows


def main():
    rows = build_rows()
    out = os.path.join(HERE, "data", "manifest.jsonl")
    text = "".join(json.dumps(r) + "\n" for r in rows)
    if "--check" in sys.argv:
        current = open(out, encoding="utf-8").read() if os.path.exists(out) else ""
        if current != text:
            print("manifest.jsonl is stale, run: python3 model/build_manifest.py")
            return 1
        print(f"manifest.jsonl current, {len(rows)} rows")
        return 0
    with open(out, "w", encoding="utf-8") as f:
        f.write(text)
    tiers = {}
    for r in rows:
        tiers[r["tier"]] = tiers.get(r["tier"], 0) + 1
    print(f"wrote {out}: {len(rows)} rows, tiers {tiers}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
