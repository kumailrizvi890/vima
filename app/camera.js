// Camera movement prompt library. Source method: lemon_carpet reel
// DhgljyToCUn (Dec 28, 2026), HappyWan one-generation dialogue film,
// watched frame by frame. The gated prompt list was NOT fetched (no CTA
// comment); these prompts are reverse-engineered from observed motion.
// Rule from the reel itself: never write the empty word for film look;
// name the physical move, its speed, what it reveals, and where it ends.

export const CAMERA_PROMPTS = {
  "dolly-in": "slow dolly push-in from medium shot to close-up over the full clip, subject grows in frame, background parallax slides gently, ends holding on the face, no zoom, camera physically moves forward",
  "dolly-out": "slow dolly pull-back from close-up to wide shot, subject shrinks as the full environment is revealed around them, ends on the widest framing, no zoom, camera physically moves backward",
  "crash-zoom": "fast crash zoom snap from wide to tight close-up in under half a second, slight overshoot then settle, background compresses hard",
  "dolly-zoom": "dolly zoom: camera pushes in while zooming out, subject stays the same size, background stretches away behind them, vertigo warp",
  "orbit": "slow 360 degree orbit around the subject at constant distance and eye height, subject stays centered, background rotates behind them, one full circle",
  "arc": "gentle arc move sweeping 45 degrees around the subject from front three-quarter to side profile, constant distance, parallax across foreground props",
  "crane": "crane up from low angle rising above the subject, tilting down as it rises, revealing the full scene and horizon behind them",
  "fpv": "FPV drone dive plunging forward and down toward the subject, banking slightly, foreground streaks past, ends close and low",
  "whip": "whip pan: fast horizontal swing with motion blur streaking the frame, landing sharp on the new subject, blur only during the swing",
  "pan": "smooth horizontal pan following the subject across the scene, steady speed, background slides opposite, ends as subject exits or settles",
  "tilt": "slow tilt up from the subject's hands and torso to their face, hero reveal, ends holding eye level",
  "dutch": "dutch angle roll, horizon tilted 15 degrees, slow roll back toward level as tension resolves",
  "handheld": "natural imperfect handheld phone camera, slight random shake, micro corrections, small reframing drift, operator lag, never smooth orbit, never gimbal glide",
  "snorricam": "snorricam body-mounted camera locked to the subject, face stays fixed in frame while the world bounces and sways behind them as they move",
  "bullet": "bullet time: subject frozen mid-action while camera arcs 90 degrees around them, particles and cloth suspended in air",
  "aerial": "aerial pullback rising and retreating, subject shrinks into the landscape, full environment and skyline revealed, ends on the widest scale",
  "yoyo": "yo-yo zoom pulse pushing in then pulling back out in one smooth breath, subject grows then shrinks, ends on the starting framing for a loop",
  "static": "locked-off static camera, no movement, only the subject and environment move, subtle breathing of light and particles",
  // Moves observed in DhgljyToCUn, added Dec 28:
  "prop-pan": "camera pans away from the speaker to a foreground prop as the line lands, prop becomes the subject, speaker exits frame, hold on the prop reacting, then pan back",
  "rack-focus": "rack focus shift from the subject to a glowing foreground object, subject softens into bokeh while the object snaps sharp, light blooms as it catches focus",
  "two-shot-push": "slow dolly push-in on a two-shot of both characters seated side by side, framing tightens from wide to medium, both stay in frame, ends before either is cropped",
  "cosmic-pullback": "continuous pull-back from close-up through the environment into space, subject shrinks to a point of light, planet revealed rotating with city lights spreading across the night side, ends holding on the planet",
  "cta-hold": "very slow push-in to a tight close-up then hold completely still for the final seconds, subject centered, background bokeh lights, clean negative space at lower left for text",
  "rule-reveal": "pull-back reveal timed to a spoken rule: start tight on the speaker, widen as each clause lands, environment element visibly reacts on the final word",
  // Kill showcase grammar DhRcYJPA7q1 Descension (Dec 28): locked wide
  // spotlight stage, animation does all work, POV replay is only move.
  "kill-stage": "locked-off wide static camera, dark void studio, single circular spotlight pool on floor, full bodies in frame, monster already in contact with victim frame one, grab lift tear throw, remains flung out of the light, ends monster alone idle breathing in spotlight hold, no camera movement at all",
  "victim-pov": "first-person victim point of view, monster torso fills frame, head lunges down toward camera, mouth and teeth fill the whole screen, victim arm blocks foreground, violent shake, cut to black as eaten",
  "idle-hold": "locked static wide, subject alone in spotlight after action, slow breathing sway, empty black around, hold two full seconds, dread through stillness",
};

export function cameraPrompt(preset) {
  return CAMERA_PROMPTS[preset] || CAMERA_PROMPTS["dolly-in"];
}

// One-generation dialogue sequence grammar from DhgljyToCUn: a single
// continuous take feel built from chained camera moves, each move timed
// to a dialogue beat, environment reacting as a visual meter.
export const ONE_GENERATION_SEQUENCE = [
  "Hook question (0-4s): wide establishing, dolly push-in to close-up while the question is asked, captions build word by word lower left.",
  "Rule (4-9s): cut or morph to second character, pull-back reveal as the rule is stated, finger point on the key word.",
  "Visual meter (9-14s): pan to environment prop, prop reacts and escalates with each lie or claim, escalation is the retention device.",
  "Lie beats (14-24s): alternating close-ups, tilt-up reveal, arc to profile, each false claim visibly changes the environment, lights or weather intensify.",
  "Scale break (24-33s): two-shot slow push, then cosmic pull-back to planet scale, expectation break at maximum size.",
  "CTA hold (33-43s): return to tight close-up, slow push then locked hold, comment keyword spoken and captioned, negative space lower left.",
].join(" ");

export const RETENTION_RULE =
  "Give them a rule, create anticipation, then break their expectations. " +
  "State a simple rule in the first 9 seconds, make the environment visibly " +
  "obey it as a meter the viewer can watch, escalate until the rule breaks " +
  "at the largest scale, end on a one-word comment keyword that is also a " +
  "line of dialogue in the film.";
