# Vima

Your own Higgsfield-style studio. Image or idea → cinematic video, from your phone.
Built from the reel recipe (Claude-style build → OpenRouter HappyWan → Vercel + Supabase PWA),
with the honest correction the reel skips: **HappyWan is not free**, it's pay-per-second.
So Vima has two engines:

| Engine | Cost | What it does |
|---|---|---|
| **Free (on-device)** | $0 forever | 18 Higgsfield-style camera presets (Dolly In, Crash Zoom, Orbit, FPV Dive, Snorricam…) rendered to a real downloadable video in your browser. Photo, sample scene, or idea-only typography scene. No key, no account. |
| **AI (OpenRouter)** | ~$0.25 / 5s clip at 480p | Alibaba **HappyWan** / HappyWan Prime / Wan 3.0 via OpenRouter's video API, image-to-video or text-to-video. Your own key, stored only in your browser, explicit spend approval per clip. A $29 Higgsfield month ≈ 116 clips here. |

Plus an experimental `alibaba/wan-2.6:free` option (listed $0, rate-limited, may fail, 
it is not in OpenRouter's current video catalog, so treat it as a lottery ticket, not a plan).

## Run / deploy

```bash
npm install
npm run dev        # local
npm run build      # production build
```

Deploy: import this repo in Vercel (framework auto-detected: Next.js). No env vars required.
Open the URL on your phone → Share → **Add to Home Screen** → it runs as an app (PWA).

## Optional: Supabase library sync

1. Create a free Supabase project, run `supabase/schema.sql` in the SQL editor.
2. In Vercel → Settings → Environment Variables, add `SUPABASE_URL` and
   `SUPABASE_SERVICE_ROLE_KEY` (server-only; never `NEXT_PUBLIC_`).
3. Redeploy. Generation metadata now syncs to Supabase; without it, the library
   lives in the phone's IndexedDB. The table has RLS on with no public policies, 
   only this app's server route can touch it.

Optional `OPENROUTER_API_KEY` server env var if you don't want to paste a key in the app.

## Optional: truly-free AI on Kaggle

`kaggle/wan_i2v_kaggle.py` is a starting script for Wan image-to-video on Kaggle's free
2×T4 (~30 GPU-hrs/week). It is **not yet verified end-to-end**, first run is a test:
expect slow generation and possible OOM at higher resolutions; start at 480p, 49 frames.
Kaggle terms are personal/non-commercial and sessions are interactive, so this is a
batch toy, not a backend for the web app.

## Security notes

- OpenRouter key: browser localStorage → request header → forwarded once → never stored/logged server-side.
- Paid generation requires `approvePaid` in the UI **and** is re-checked + re-priced server-side
  against an allowlisted model table. The client cannot invent a cheaper price.
- Model/resolution/duration/aspect are allowlisted server-side.

## V3: all the free stones combined
- **Free AI Video (default)**: prompt → free AI image (Pollinations) → Wan 2.2 Lightning
  image-to-video on Hugging Face ZeroGPU, auto-fallback HunyuanVideo 1.5 → LTX-Video.
  Needs a free Hugging Face token (5 GPU-min/day, no card); anonymous quota is usually rejected.
- **AI image** from prompt, **Instant camera** on-device render (unlimited),
  **Google Flow** 50 free credits/day prompt handoff, **WanGP** Kaggle/Windows guide,
  **Paid AI** HappyWan/H3 via OpenRouter as zero-queue fallback.

## Generated work pipeline
Gallery reads public/work/work.json first. Each judge approved generation: save clip or poster to public/work/, add item {id, kind: "video"|"image", src: "/work/file.mp4", poster: "/work/file.jpg", prompt, judge, cat}. It appears first labeled Made with Vima and pushes one Showcase stock slot out. Stock posters in public/hero/ are Pexels free license, sources in public/hero/SOURCES.md.

## Vima Agent: creative operator
Canvas tab, Vima Agent button. Plain outcome in, finished content pack out:
plan (hook, shots, camera, emotion, audio, caption, hashtags, seed comment,
checklist), approve gate, generate each shot through the router, judge score,
reroll near-static shots once, stitch in Library, download pack as zip.
Knowledge packs (app/agent-packs.js, editable in app, localStorage):
Creative Operator (any user), Seattle Page (primary example, @sea_ai_ playbook),
Product Launch, UGC Ad, Music Visual. Instagram posting is not automated:
export pack plus checklist is the handoff.

### Brains, connected honestly
Brain status node in Agent shows server brains, your browser keys, and a live
test button with the real response. No fake connected claims.
Order: server env keys, your browser keys, free Pollinations brain, local
playbook planner.
- Server (Vercel env, never exposed): ANTHROPIC_API_KEY, OPENAI_API_KEY,
  GEMINI_API_KEY, GROQ_API_KEY. Routes: /api/agent (plan), /api/brain (director).
- Recommended free brain: Gemini AI Studio key, no card, aistudio.google.com/apikey,
  paste in Backstage. Groq free key: console.groq.com/keys.
- Pro brains: Claude (console.anthropic.com) and GPT-6.3 Astra
  (platform.openai.com/api-keys), your key or credits, never billed silently.
- Free Pollinations brain is rate limited per network and can be exhausted;
  when it is, Agent says so and plans from the local playbook instead.
