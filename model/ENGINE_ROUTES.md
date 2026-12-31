# Vima engine routes and fallback matrix

Source of truth in code: `model/vima_common.py` (`ENGINES`, `classify_route`,
`build_chain`, `next_action`, `gateway_record`), tested by
`model/tests/test_lane_a.py`. It mirrors `app/page.js` (`classifyRoute`,
`HF_SPACES`, gateway circuit breaker) so routing can be verified without a
browser. Change both in the same commit or the matrix drifts.

Hard rules: $0, no card anywhere, own model first, paid routes are BYOK
only and never an automatic fallback, quota errors stop the chain instead
of cascade-burning free GPU minutes.

## Chain for one generation

1. `vima1` when `mf-vima1-endpoint` is set. Own LoRA weights, routed
   first, silent reroute on failure, never claimed when it did not run.
2. `pollinations` when a free key is saved. Text only, it discards the
   start frame, so agent shots that are reference-gated or match-cut
   chained skip it and go straight to image-to-video.
3. HF ZeroGPU spaces in task order (table below), skipping any space
   whose circuit is open. First success wins, clip is judged raw before
   finish effects so shake cannot fake motion.
4. `flow` manual handoff with the directed prompt saved. Never dead-end.
5. `ondevice` camera render, always available, camera move only.

Never in the automatic chain: `openrouter` (paid, user key plus explicit
per-clip approval), `modal` (free credit but card on file, breaks the
no-card rule), `kaggle` (batch sessions, not a web backend).

## Task order inside the HF chain

| Task | Order | Why |
|---|---|---|
| car | wan, wanbox, wanti2v, framepack, ltxi2v, hunyuan, ltx | identity lock, rear three-quarter. Cars checked first so snow and street words cannot send car legs to Hunyuan |
| anime | wan, wanbox, wanti2v, hunyuan, framepack, ltxi2v, ltx | stylized character motion |
| product | hunyuan, wan, wanbox, wanti2v, framepack, ltxi2v, ltx | clean cinematic product shot |
| food | wan, wanbox, wanti2v, hunyuan, framepack, ltxi2v, ltx | appetizing close motion |
| face | wan, wanbox, wanti2v, framepack, hunyuan, ltxi2v, ltx | identity and expression stability |
| landscape | hunyuan, wan, wanbox, wanti2v, ltxi2v, framepack, ltx | cinematic scenery |
| action | wan, wanbox, wanti2v, framepack, hunyuan, ltxi2v, ltx | high motion intensity |
| character | wan, wanbox, wanti2v, hunyuan, framepack, ltxi2v, ltx | character consistency |
| realistic (default) | wan, wanbox, wanti2v, framepack, hunyuan, ltxi2v, ltx | real motion default |

Overrides: duration 8s or long-take words put `framepack` first. Draft or
preview words put `ltxi2v`, `ltx` first. A manual engine pick replaces the
HF order with that one space.

## Engines

| Id | Engine | Cost | Card | Needs | Failure behavior |
|---|---|---|---|---|---|
| vima1 | Vima-1 own LoRA | $0 | no | endpoint set, trained weights served | silent reroute, no false claim |
| pollinations | Pollinations Wan 2.2 fast | $0 | no | free key in browser | fall through to HF chain |
| wan | Wan 2.2 Lightning | $0 | no | HF token, start image | next space, quota error stops chain |
| wanbox | Wan 2.2 Toolbox | $0 | no | HF token, start image | next space, quota error stops chain |
| wanti2v | Wan 2.2 TI2V-5B | $0 | no | HF token, start image | next space, quota error stops chain |
| framepack | FramePack F1 | $0 | no | HF token, start image | next space, quota error stops chain |
| hunyuan | HunyuanVideo 1.5 | $0 | no | HF token, start image, takes no negative prompt | next space, quota error stops chain |
| ltxi2v | LTX-Video Distilled image | $0 | no | HF token, start image | next space, quota error stops chain |
| ltx | LTX-Video Distilled text | $0 | no | HF token | last HF space, then Flow handoff |
| flow | Google Flow handoff | $0, 50 credits/day | no | user pastes directed prompt | prompt and spec stay saved |
| ondevice | On-device camera render | $0 forever | no | nothing | always available |
| openrouter | HappyWan and H3 BYOK | user key per second | yes, user card | user key plus approvePaid | never automatic |
| kaggle | Kaggle batch VACE, WanGP, TI2V | $0, about 30 GPU-hrs/week | no | interactive session | batch only, idle burns quota |
| modal | Modal backend | free credit | yes | card on file | rejected by no-card rule |

## Quota and circuit rules

- ZeroGPU reserves about 60 seconds per call and failed calls still burn
  it. A quota or rejected error stops the HF chain immediately and goes
  to the Flow handoff. Cascading through five spaces torches the day.
- Circuit breaker per space: 2 failures open the circuit for 30 minutes,
  success resets the fail count. Quota ledger adds 60s per call.
- Gradio calls time out at 12 minutes in the app.
- Kaggle: about 30 GPU-hrs/week, idle sessions burn quota, stop the
  session when done. With about 1h left, preflight and the LoRA smoke
  come before any exploratory generation.

## Known gaps for the app lane (not changed here)

- The `vima1` and `pollinations` fetches in `app/page.js` have no timeout.
  A hung own-model endpoint stalls the whole chain instead of rerouting.
  Add an AbortController timeout, about 180s for vima1, 120s for
  pollinations, then fall through on abort.
- No `/health` check before routing to `vima1`. One cheap GET would skip
  a dead tunnel instantly and show honest status in Backstage.
- Draft override in `app/page.js` substring-matches "rough", so every
  "walk through" prompt routes to draft LTX first. `vima_common.py`
  uses word boundaries. Port that one-line fix to the app.
- Serve side now sends CORS for vima1.vercel.app and localhost, honors
  duration and aspect, and returns 429 while busy. The app should treat
  429 as reroute, not error.
