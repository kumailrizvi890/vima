// Vima quality loop: reference gate, shot legs, judge gates, handheld finish.
// Pure helpers so the loop is testable without a browser.

export const HANDHELD_PROFILE =
  "natural imperfect handheld phone camera, slight shake, micro corrections, " +
  "small reframing drift, never smooth orbit, never gimbal glide, never perfect dolly";

export const QUALITY_NEGATIVES =
  "no text, no watermark, no logo, no captions, no smooth orbit, no gimbal, " +
  "no warped wheels, no extra wheels, no morphing car body, no cartoon, no static frame";

export const REFERENCE_GATE = {
  candidates: 3,
  must: ["rear three-quarter angle", "black wheels visible", "rainy windowsill", "diecast scale model"],
  reject: ["front view", "side profile only", "bright daylight", "text or watermark"],
};

// Expand a cars plan into transition leg + drive leg. Leg 2 starts from the
// last frame of leg 1, so the scale change reads as one match cut.
export function expandLegs(plan, packId) {
  const shots = plan?.shots || [];
  if (packId !== "cars-redline") return shots.map((s, i) => ({ ...s, leg: "shot", legOf: i }));
  const first = shots[0] || {};
  const subject = first.subject || "dark grey Mercedes-AMG C63 S with black AMG wheels";
  return [
    {
      ...first, leg: "transition", legOf: 0, label: "Leg 1: model to real transition",
      camera: "handheld", duration: 4, referenceGate: true,
      image_prompt:
        `photoreal vertical 9:16 still, ${subject}, diecast scale model on a rainy Seattle ` +
        `windowsill at night, rear three-quarter angle, black wheels clearly visible, rain ` +
        `streaks on glass, blurred city lights outside, wet reflections, ${QUALITY_NEGATIVES}`,
      video_prompt:
        `${subject} diecast model on rainy windowsill, rear three-quarter angle held, wheels ` +
        `begin turning, model grows seamlessly into the real car, same color, same black wheels, ` +
        `same rear three-quarter angle through the scale change, wet night street appears around ` +
        `it, taillights bloom, ${HANDHELD_PROFILE}, ${QUALITY_NEGATIVES}`,
    },
    {
      ...(shots[1] || first), leg: "drive", legOf: 0, label: "Leg 2: wet tunnel drive",
      camera: "handheld", duration: 5, chainFromPrev: true,
      image_prompt: first.image_prompt || "",
      video_prompt:
        `real ${subject} driving through a wet Seattle tunnel at night, rear three-quarter ` +
        `handheld tracking from a following car, wheels turning with road speed, taillight ` +
        `reflections streaking on wet pavement, tunnel lights passing, Seattle skyline at the ` +
        `exit, ending framed like the opening for a clean loop, ${HANDHELD_PROFILE}, ${QUALITY_NEGATIVES}`,
    },
  ];
}

// Score a start-frame candidate from raw RGBA pixels (heuristic gate when no
// vision brain is available): sharpness, contrast, night mood, dark lower
// third where black wheels sit. Vision brain or user pick overrides.
export function scoreFramePixels(data, w, h) {
  let lum = 0, dark = 0, edge = 0, n = 0, lowerDark = 0, lowerN = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const l = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    lum += l; n++; if (l < 45) dark++;
    if (y > h * 0.62) { lowerN++; if (l < 60) lowerDark++; }
    if (x + 1 < w) edge += Math.abs(l - (0.299 * data[i + 4] + 0.587 * data[i + 5] + 0.114 * data[i + 6]));
  }
  const mean = lum / n, sharp = Math.min(40, (edge / n) * 2.2);
  const night = mean > 25 && mean < 115 ? 25 : mean <= 25 ? 12 : 5;
  const wheels = Math.min(20, (lowerDark / Math.max(1, lowerN)) * 45);
  const contrast = Math.min(15, (dark / n) * 30);
  return Math.round(Math.min(sharp + night + wheels + contrast, sharp < 5 ? 35 : 100));
}

// Judge from sampled frames (arrays of RGBA). Gates: motion, angle
// consistency (color histogram stays close start to end), wheel-zone motion
// (lower third moves), text/watermark risk (hard bright edges in bottom strip).
export function judgeFrames(frames, w, h) {
  const diff = (a, b, y0 = 0, y1 = h) => {
    let s = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4; s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]); n++;
    }
    return s / Math.max(1, n);
  };
  const hist = (f) => {
    const bins = new Array(12).fill(0);
    for (let i = 0; i < f.length; i += 16) bins[Math.min(11, Math.floor((f[i] + f[i + 1] + f[i + 2]) / 64))]++;
    const t = bins.reduce((a, b) => a + b, 0) || 1;
    return bins.map((b) => b / t);
  };
  let motionRaw = 0, wheelRaw = 0;
  for (let i = 1; i < frames.length; i++) {
    motionRaw += diff(frames[i - 1], frames[i]);
    wheelRaw += diff(frames[i - 1], frames[i], Math.floor(h * 0.55), h);
  }
  const steps = Math.max(1, frames.length - 1);
  const motion = Math.min(100, Math.round((motionRaw / steps) * 2.4));
  const wheel = Math.min(100, Math.round((wheelRaw / steps) * 2.4));
  const ha = hist(frames[0]), hb = hist(frames[frames.length - 1]);
  const angle = Math.round(100 - Math.min(100, ha.reduce((s, v, i) => s + Math.abs(v - hb[i]), 0) * 130));
  // Text risk: dense hard horizontal edges in bottom 12 percent strip.
  const last = frames[frames.length - 1];
  let hard = 0, tot = 0;
  for (let y = Math.floor(h * 0.88); y < h - 1; y++) for (let x = 0; x < w - 1; x++) {
    const i = (y * w + x) * 4;
    if (Math.abs(last[i] - last[i + 4]) > 90) hard++;
    tot++;
  }
  const textRisk = Math.min(100, Math.round((hard / Math.max(1, tot)) * 420));
  const fails = [];
  if (motion < 18) fails.push("near-static");
  if (angle < 28) fails.push("angle or color drift"); // transition leg changes scene by design
  if (wheel < 10) fails.push("wheel zone still");
  if (textRisk > 55) fails.push("possible text or watermark");
  const score = Math.round(motion * 0.4 + angle * 0.3 + wheel * 0.2 + (100 - textRisk) * 0.1);
  return { motion, angle, wheel, textRisk, score, fails, pass: fails.length === 0,
    verdict: fails.length ? `reroll: ${fails.join(", ")}` : motion > 45 ? "strong real motion" : "real motion" };
}

export const AUDIO_CUE_SLOT =
  "Trending audio slot: add in Instagram at posting, melodic phonk or original vocal synth, " +
  "beat drop on the transition frame. Never bake copyrighted tracks.";
