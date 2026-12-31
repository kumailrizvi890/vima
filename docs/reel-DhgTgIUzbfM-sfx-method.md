# Reel DhgTgIUzbfM SFX method, applied to Vima

Buck @buck.the.aikami, 65s. Comment keyword SFX was the offer. Not commented.

## Learned
- AI video bakes music into the shot. A perfect shot with bad baked music is not a reroll.
- Separate stems first, then read the spectrogram (frequency map) to see which scene sounds belong and which are mush.
- Rebuild lost effects crisp from library sounds instead of accepting stem bleed.
- Add chosen music back as its own track, never fused into the clip.
- Place every SFX frame accurate on the visible action (the /sfx placement step).
- Film principle: dialogue, effects, score are three separate tracks to export.

## Applied in Vima (free only, hard $0)
- `app/quality.js`: `SFX_TRACKS` (DIA/SFX/MUS), `SFX_RULES`, `sfxCueAtFrame`, `sfxAudit` gate. Baked AI music, missing track, off-frame cue, clicks, or no listen-back all fail closed with a fix that keeps the shot.
- `app/page.js` editor timeline: single VOICE lane replaced by DIA, SFX, MUS lanes. Effects lane shows sparse hits on action frames, score lane its own color.
- Free routes: Demucs open source stem separation, ffmpeg spectrogram audit (`showspectrumpic`), Openverse and Real Sound effects, IG library or Openverse chosen music, earshot listen-back.
- No paid Epidemic, Higgsfield, or ElevenLabs subscription. Paid names never billed to Kumail.

## Use everywhere (Kumail: do this for everything)
- @survivelcf trailer and reels: strip AI music, real suspense open, violent end, knock and screech on action frames.
- Cars: engine, wind, tire as effects track, trending audio as score track.
- Seattle and Roblox cutscenes: ambience, footsteps, knock, elevator, hotel break as effects, score separate, no baked AI music.
- Verify listen-back clean, no clicks or glitches, before any post.
