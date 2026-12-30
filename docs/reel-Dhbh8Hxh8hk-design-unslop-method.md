# Design unslop (Dhbh8Hxh8hk @aimn.dev, Dec 29)

43s, 292k views at fetch. Hook frame1: "Hey Claude, don't let it look vibe coded", numbered 1-17 list on screen, countdown 41, bad-vs-good visual per rule, CTA comment DESIGN for free skill (never commented, no approval). Evidence: transcript + on-screen text + thumbnail via Instagram connector; video bytes unavailable (media null), so per-rule bad/good frames not own-eyes verified. Rules below are from transcript/on-screen text, paraphrased.

## 17 rules, as reusable checks
1. Align everything to same 2-3 edges. Audit: count distinct left edges per section.
2. Every page title + link preview (OG/Twitter image, description).
3. Animation smooth or none. One easing/duration family, no jank, respect reduced motion.
4. One kind of grey. Single neutral family tinted to brand, no warm+cool mix.
5. Button text one line. nowrap, min height, never wraps.
6. Soft gradients, no visible banding stripes. Add grain/dither or wider stops.
7. Slashed zeros. font-variant-numeric: slashed-zero tabular-nums.
8. Fade colours together. Transitions animate related props together, no hard pop.
9. Readable text. Contrast-check muted text on bg, floor it.
10. Use brand colours. One accent family, not rainbow defaults.
11. Keep the outline. Never outline:none without visible focus-visible replacement.
12. No side scroll. overflow-x hidden + max-width media, rails intentional only.
13. No thin small text. Floor 12px, weight 500+ under 14px.
14. Say what's wrong. Errors name cause + next action, never raw status alone.
15. No jumping page. Reserve aspect-ratio/min-height for media/async.
16. Coloured shadows. Shadow tinted brand hue, not pure black.
17. Hang quotes outside text block. text-indent negative / hanging-punctuation.

## Vima audit Dec 29 (before)
- No OG/Twitter preview in layout.js (rule2 fail).
- Grey families mixed: neutral #a1a1aa/#2c2c33, warm cream #f3ead8/#a49a8a, violet #a8a3b8 (rule4 fail).
- 10px/10.5px/11px text present, 9px editor tag (rule13 fail, editor density exception noted).
- No slashed-zero anywhere (rule7 fail).
- outline:0 on inputs, focus ring exists but buttons/links no focus-visible (rule11 partial).
- Buttons: only some nowrap (rule5 partial).
- Shadows mostly rgba(0,0,0) pure black (rule16 partial, some violet already).
- overflow-x hidden present, aspect ratios present, errors mostly cause+action (12/15/14 pass-ish).
- Radius sprawl 3-26px + pills (rule3-adjacent consistency fail).

## Applied
Global unslop layer end of globals.css + OG/Twitter metadata layout.js. See commit. Remaining honest: hard-coded legacy colours/radii inside components not fully tokenised; dense editor microtype stays under 12px by design; gradient banding needs own-eyes screenshot gate on device.
