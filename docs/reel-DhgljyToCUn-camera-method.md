# Reel DhgljyToCUn — lemon_carpet, HappyWan camera movement prompts
Watched Dec 28, 2026 frame by frame (43 frames, 1fps + transcript).
42.7s, 1440x1080 4:3, 24fps. 67 likes / 27 comments at fetch.
Caption: "I never check my views." The bigger the lie, the more lights
turn on. Made in HappyWan. Comment NEVER for camera movement prompts.
CTA was NOT commented (no approval). Prompt list below is
reverse-engineered from observed motion, not the gated list.

## Dialogue (transcript)
0.6-3.6 "How do I make people watch my videos until the end?"
3.6-6.6 "Give them a rule, create anticipation,"
6.6-8.6 "then break their expectations."
8.6-11.6 "The bigger the lie, the more Christmas lights turn on."
11.6-13.6 "I never check my views." (lie 1, bulb lights)
13.6-17.6 "I don't use the word cinematic anymore." (lie 2)
17.6-23.6 "I made this entire video in one generation." (lie 3, tree fully lit, city)
23.6-29.1 "Do you ever get tired of explaining things to me?"
29.1-36.4 "Never." (biggest lie, planet lights spread)
36.4-38.4 "Merry Christmas."
38.4-42.4 "Comment never, and I'll send you the link to my camera movement prompts."

## Hook / retention method (the real lesson)
- Hook is a meta question every creator wants answered, asked in first 4s
  while camera pushes wide to close-up. Captions build word by word.
- Rule stated by 9s: give them a rule, create anticipation, break expectations.
- Environment is a visual meter: Christmas lights turn on per lie, bulb,
  then tree, then city, then whole planet. Viewer watches the meter, not
  just dialogue. Escalation = retention.
- Each lie is bigger and camera scale grows with it: close-up, wide,
  aerial city, cosmic planet. Scale break is the payoff.
- CTA keyword NEVER is also a dialogue line and the biggest lie, so
  commenting feels like playing along. Keyword in caption + spoken +
  burned caption final 4s on locked hold.
- Characters: teddy bear in mint suit (liar, yellow captions) vs masked
  chainmail figure (rule giver, white captions). Caption color = speaker.
- Sound: dialogue forward, mean -15.3dB, quiet music bed under, no trending
  audio needed because dialogue carries. Pauses before punchlines.

## Camera moves observed, as prompts (now in app/camera.js)
1. 0-4s dolly push-in wide to close-up on question.
2. 4-9s pull-back reveal on rule, finger point, tree and bulb enter frame.
3. 9-12s pan right off speaker to tree, prop becomes subject.
4. 12-14s pan back to profile close-up, then to tree as bulb lights.
5. 14-15s rack/push to glowing bulb close-up, light bloom.
6. 15-18s tilt up torso to face, hero reveal.
7. 18-21s pull-back wide, arc around bear to profile, lit tree left.
8. 21-24s push-in frontal close-up, then aerial pullback over snowy city.
9. 24-30s two-shot slow push-in, both characters framed.
10. 30-36s cosmic pull-back close-up to rotating Earth, lights spread.
11. 36-43s tight close-up slow push then locked CTA hold, bokeh, text space.

## Edit
- One-generation claim, but scene-change detection shows joins at 3.8,
  13.8, 15.1, 20.6, 25.5, 33.4, 35.5s: chained generations or morph cuts
  masked by camera moves. Lesson: chain legs, last frame to first frame,
  move masks the join. Same as Vima leg chaining.
- Word-by-word captions lower left, condensed bold, speaker color coded.
- 4:3 film framing inside reel, snow blue-hour grade, warm practicals.

## Applied to Vima Dec 28
- app/camera.js: 24 named camera prompts (18 existing upgraded from
  generic names to physical move + speed + reveal + end state, 6 new:
  prop-pan, rack-focus, two-shot-push, cosmic-pullback, cta-hold,
  rule-reveal). Prompt builders in page.js now inject the full camera
  prompt, empty film-look word removed.
- Operator playbook: retention rule + one-generation sequence grammar.
- Cars/Seattle use: rule-reveal for model-to-real (rule: diecast becomes
  real, meter: taillight bloom), prop-pan to wheel/taillight detail,
  cta-hold final frame with caption space, cosmic-pullback only for
  launch film scale break, never UGC cars (one kind of real).
