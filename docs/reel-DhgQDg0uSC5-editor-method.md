# Reel DhgQDg0uSC5 editor method

Source: Instagram reel DhgQDg0uSC5, Nick Sullivan / @nick.knows.ai, 111.6s, 1080x1920.
Caption: build your own Claude video editor in five steps. Four tools, a rough cut player, a storyboard, the editor itself, then one reusable skill. CTA comment EDITOR, not commented.
Watched 223 frames at 2fps in 6 contact sheets plus full-res opening crops. Burned captions and pause-to-copy prompt cards read frame by frame. Faster-whisper transcript attempted; model download throttled, so exact audio transcript is not claimed.

## What made the prior Vima gate trash
It copied surface labels: generic bot cards, candy timeline, fake monitor. His opening is a dense working editor: preview left, EDIT_PLAN.py code center, execution log right, colored wires from code lines down to exact timeline clips, ruler, purple beat blocks, cyan cut labels, red pause/drop filmstrip, green voice waveform. The work is visible and connected. Vima must show plan lines causing timeline changes while bots run, not decorative bots beside a spinner.

## Exact five steps
1. Setup (0:08-0:38): download four tools and folder structure. HyperFrames motion graphics, faster-whisper transcription, FFmpeg cut and join, Playwright check frames. Together edit video and turn code into motion graphics. Project folder with raw, references, B-roll subfolders. Setup prompt: keep originals intact, check/install tools, create folders, use test clip for word timings, trim a copy, render short title, capture frame, show folder tree/test frame/failures.
2. Rough cut player (0:38-0:55): transcribe recording with word timings, keep hook and last complete take, remove false starts/dead air/repeats, keep deliberate pauses, flag uncertain cuts. Local player with synced video, waveform, draggable clip edges, split, undo, restore words. Cut list saved separately, every join checked, approval before proceeding. Visual: filmstrip clips, scissors, waveform, pause block draggable.
3. Storyboard (0:55-1:09): in parallel with rough cut review, storyboard using reference for pacing/style. Split transcript into beats; each beat spoken line, still of proposed visual, what will move. Anchor beat to opening words so trims carry over, flag missing footage, update board after trims, wait approval before animating. Preview each beat one at a time.
4. Build the editor (1:09-1:31): approved cut + storyboard into HyperFrames at size/frame rate. Break entire video into beats, each beat separate clip with stable ID and cache. Player with preview, timeline, timestamped notes, jump to any beat. Edit one beat, re-render only affected clip, join with FFmpeg, check sync across every cut. One change never re-renders whole video.
5. Save as skill/template (1:31-1:52): turn workflow into reusable skill with trigger, inputs, steps, working scripts, rough cut/storyboard/final review checkpoints. Save fonts, colors, motion, captions as named style; footage and notes stay separate per video. Test skill on new clip and show first rough cut. Decide template at end of every video.

## Vima mapping, free and real
- Setup: HyperFrames-style canvas motion, faster-whisper word timings where available, FFmpeg/browser MediaRecorder cut-join, Playwright/frame judge checks. Folders become raw takes, references, B-roll in Library.
- Rough cut: real library/result/film clips on timeline, select, trim in/out, split, drop/restore, pause blocks, waveform, cut list JSON.
- Storyboard: beats from prompt/agent/film plan, editable spoken line, visual, motion, still, approval gate.
- Editor: preview + EDIT_PLAN code + execution log + wires to clips, timestamped notes per beat, rerender selected beat only, export edit plan.
- Skill: save style template in browser, download reusable SKILL.md + edit-plan JSON.
- Canvas stays beside Editor as its own tab. Editor is the working surface while generation runs; bots are execution log agents tied to plan lines and clips.
