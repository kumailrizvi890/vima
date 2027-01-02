// Vima quality loop: reference gate, shot legs, judge gates, handheld finish.
// Pure helpers so the loop is testable without a browser.
import { blockoutSpec, blockoutJudgeSpec } from "./blockout";
export { BLOCKOUT_STEPS, VACE_ROUTE, BACKUP_ROUTE, KAGGLE_ROUTE, DRIVER_PAIR } from "./blockout";

export const HANDHELD_PROFILE =
  "natural imperfect handheld phone camera, slight shake, micro corrections, " +
  "small reframing drift, never smooth orbit, never gimbal glide, never perfect dolly";

export const IDENTITY_LOCK =
  "same exact car every frame, same color, same black wheels, same body, " +
  "tapered sedan glasshouse with fastback roof slope into the trunk, " +
  "no wing or spoiler appearing, no parts morphing in, rear bumper with no license plate at all";

export const QUALITY_NEGATIVES =
  "no text, no watermark, no logo, no captions, no plate letters, no smooth orbit, no gimbal, " +
  "no warped wheels, no extra wheels, no morphing car body, no color change, no studio, " +
  "no showroom, no cartoon, no static frame, " + IDENTITY_LOCK;

export const REFERENCE_GATE = {
  // 4 = vision API max per call. Pass rate measured Dec 27 evening was
  // ~1 in 9 clean, so 3 candidates/round usually burned round 2 anyway.
  candidates: 4,
  minScore: 60,
  must: ["rear three-quarter angle", "black wheels visible", "rainy windowsill", "diecast scale model"],
  reject: ["front view", "side profile only", "bright daylight", "text or watermark",
    "gibberish plate letters", "studio or showroom background", "wing appearing",
    "slab cabin or pickup cab", "roof reading as spoiler or wing", "floating roof", "floating pillars or cut-off window frame",
    "car under 70 percent frame width", "empty bottom composition over 35 percent plain road",
    "floating lamp heads", "chimney poles", "floating window squares above rooflines",
    "plank-like foreground dashes", "pale grey slab rear instead of black body",
    "cropped right taillight at hook or settle", "silver or grey reference car", "license plate visible in reference", "top-down reference angle", "only one taillight visible", "provider watermark on reference"],
};

// Expand a cars plan into transition leg + drive leg. Leg 2 starts from the
// last frame of leg 1, so the scale change reads as one match cut.
export function expandLegs(plan, packId) {
  const shots = plan?.shots || [];
  if (packId !== "cars-redline") return shots.map((s, i) => ({ ...s, leg: "shot", legOf: i }));
  const first = shots[0] || {};
  // Matte black tested far better than charcoal wording: charcoal primed
  // silver drift, and negation words (no plate, never silver) primed plates.
  const subject = (first.subject || "matte black Mercedes-AMG C63 S")
    .replace(/near-black charcoal|dark gr[ae]y|charcoal|silver|gr[ae]y/gi, "matte black")
    .replace(/(matte black )+/gi, "matte black ");
  return [
    {
      ...first, leg: "transition", legOf: 0, label: "Leg 1: model to real transition",
      camera: "handheld", duration: 4, referenceGate: true,
      blockout: blockoutSpec(subject, "model-to-real"),
      // Format spec + blockout identity together: identity alone lost the
      // diecast/windowsill/transition criteria leg 1 must be judged on.
      judgeSpec: `${carFormat("model-to-real").judge}; identity lock: ${blockoutJudgeSpec(subject)}`,
      format: "model-to-real", subject,
      image_prompt: carFormat("model-to-real").image(subject),
      video_prompt: carFormat("model-to-real").video(subject),
    },
    {
      ...(shots[1] || first), leg: "drive", legOf: 0, label: "Leg 2: wet tunnel drive",
      camera: "handheld", duration: 5, chainFromPrev: true,
      blockout: blockoutSpec(subject, "tunnel-drive"),
      judgeSpec: `${carFormat("tunnel-drive").judge}; identity lock: ${blockoutJudgeSpec(subject)}`,
      image_prompt: carFormat("tunnel-drive").image(subject),
      format: "tunnel-drive",
      video_prompt: carFormat("tunnel-drive").video(subject),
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
  // Too-dark cap (Dec 27 20:55): square-crop candidate scored 85 while sill/
  // rain/city were unreadable black. Mean luminance under 18 cannot pass.
  return Math.round(Math.min(sharp + night + wheels + contrast, sharp < 5 ? 35 : 100, mean < 18 ? 40 : 100));
}

// Judge from sampled frames (arrays of RGBA). Gates: motion, angle
// consistency (color histogram stays close start to end), wheel-zone motion
// (lower third moves), text/watermark risk (hard bright edges in bottom strip).
export function judgeFrames(frames, w, h) {
  // Fail closed on unreadable input (Dec 29): empty frames used to throw
  // and a single frame scored like a take. No frames, no pass, score 0.
  if (!Array.isArray(frames) || frames.length < 2 || !(w > 0) || !(h > 0)
    || frames.some((f) => !f || f.length < w * h * 4)) {
    return { motion: 0, angle: 0, wheel: 0, textRisk: 0, flicker: 0, loop: null,
      meanLuma: null, lateLuma: null, collapseRatio: null, blueExcess: null,
      warmExcess: null, roadRedExcess: null, barRunFrac: null, edgeDarkFrac: null, edgePersist: null, edgeCropGate: null,
      redY: null, dupRedRatio: null, darkHoleFrac: null, minLuma: null,
      upperBlueFrac: null, purpleFrac: null, bottomDarkFrac: null, slabRunFrac: null,
      paleUpperFrac: null, upperGrad: null, bandDarkFrac: null, alignResidual: null,
      zoomRatio: null, affineRatio: null, warpRatio: null, score: 0,
      fails: ["insufficient frames"], pass: false,
      verdict: "reroll: insufficient frames to judge" };
  }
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
  let motionRaw = 0, wheelRaw = 0; const stepDiffs = [];
  for (let i = 1; i < frames.length; i++) {
    const d = diff(frames[i - 1], frames[i]); stepDiffs.push(d);
    motionRaw += d;
    wheelRaw += diff(frames[i - 1], frames[i], Math.floor(h * 0.55), h);
  }
  const meanStep = stepDiffs.reduce((a, b) => a + b, 0) / Math.max(1, stepDiffs.length);
  const flicker = meanStep > 1 ? Math.min(100, Math.round(
    (Math.sqrt(stepDiffs.reduce((a, d) => a + (d - meanStep) ** 2, 0) / Math.max(1, stepDiffs.length)) / meanStep) * 70)) : 0;
  const loop = transitionMatch(frames[0], frames[frames.length - 1], w, h);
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
  // Exposure gate (Dec 28 15:55): first VACE leg1 passed identity but mean
  // luma 18.5/255, body/wheels unreadable crushed black vs Porsche bar.
  // Sampled-frame mean luma under 30 hard-fails and forces a reroll.
  let lumSum = 0, lumN = 0;
  for (const f of frames) for (let i = 0; i < f.length; i += 16) {
    lumSum += 0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2]; lumN++;
  }
  const meanLuma = Math.round((lumSum / Math.max(1, lumN)) * 10) / 10;
  // Exposure-collapse gate (Dec 29 10:55): v12 leg1 starts readable
  // (f0 luma 76) then collapses (late-half 28, ratio 0.38; decodeA
  // late 4.1) while mean luma 38 passed the exposure gate. Porsche
  // bar ratio 0.87, v10full legs 0.97/0.90. Late-half/first under
  // 0.55 with late luma under 45 hard-fails: a take that dies
  // mid-shot is not saved by a bright first frame.
  const frameLumas = frames.map((f) => {
    let s = 0, n = 0;
    for (let i = 0; i < f.length; i += 16) {
      s += 0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2]; n++;
    }
    return s / Math.max(1, n);
  });
  const lateFrames = frameLumas.slice(Math.floor(frameLumas.length / 2));
  const lateLuma = Math.round((lateFrames.reduce((s, v) => s + v, 0)
    / Math.max(1, lateFrames.length)) * 10) / 10;
  const collapseRatio = frameLumas[0] > 1
    ? Math.round((lateLuma / frameLumas[0]) * 1000) / 1000 : 1;
  // Blue-saturation gate (Dec 28 18:55): VACE leg1 v2 sky/road went pure
  // saturated blue (mean blue excess 35-41) vs leg2 tunnel ~5 and the
  // Porsche snow bar neutral dusk. Excess over 22 hard-fails to reroll;
  // finish grade desat is a safety net, never the fix.
  let blueSum = 0, blueN = 0;
  for (const f of frames) for (let i = 0; i < f.length; i += 16) {
    blueSum += Math.max(0, f[i + 2] - Math.max(f[i], f[i + 1])); blueN++;
  }
  const blueExcess = Math.round((blueSum / Math.max(1, blueN)) * 10) / 10;
  // Silhouette gate (Dec 28 21:55): mean luma alone passes a bright tunnel
  // with a pure-black car (v2 leg2 silhouette, wheels lost). Car band
  // (y 30-75%) dark fraction: ref 0.289, Porsche bar 0.018, failed legs
  // 0.885+. Over 0.55 hard-fails even when mean luma passes.
  let bandDark = 0, bandN = 0;
  const y0 = Math.floor(h * 0.3), y1 = Math.floor(h * 0.75);
  for (const f of frames) for (let y = y0; y < y1; y++) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4;
    if (0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2] < 18) bandDark++;
    bandN++;
  }
  const bandDarkFrac = Math.round((bandDark / Math.max(1, bandN)) * 1000) / 1000;
  // Warm/red gate (Dec 29 07:55): v10full leg1 decoded raw-no-norm and
  // went burgundy/beige daytime, leg2 floor saturated red, yet every
  // pixel gate passed (blueExcess negative reads as fine). Measured
  // at judge res: leg1 warm r-b 30.1, leg2 roadRed 38.4, Porsche bar
  // warm 3.1 roadRed 0.7, gated ref warm 3.5. Warm over 14 or road
  // red excess (y>62%) over 18 hard-fails to reroll.
  let warmSum = 0, warmN = 0, roadRedSum = 0, roadRedN = 0;
  const roadY = Math.floor(h * 0.62);
  for (const f of frames) for (let y = 0; y < h; y++) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4;
    warmSum += f[i] - f[i + 2]; warmN++;
    if (y >= roadY) { roadRedSum += Math.max(0, f[i] - Math.max(f[i + 1], f[i + 2])); roadRedN++; }
  }
  const warmExcess = Math.round((warmSum / Math.max(1, warmN)) * 10) / 10;
  const roadRedExcess = Math.round((roadRedSum / Math.max(1, roadRedN)) * 10) / 10;
  // Light-bar + edge-crop gates (Dec 29 08:55): v10full legs kept a
  // full-width neon light bar (C63 has segmented taillights) and the
  // car cropped at frame edge, both passing every gate. At judge res
  // bright-red run width: leg1 0.39, leg2 0.72, Porsche bar 0. Over
  // 0.35 hard-fails. Edge dark fraction (outer 2 cols, car band):
  // legs mean ~0.25, Porsche 0.02. Over 0.18 hard-fails (whole car
  // with margin rule); tunnel pillars alone rarely fill the band.
  let barRunFrac = 0, edgeDarkL = 0, edgeDarkR = 0, edgeN = 0;
  let edgePersistL = 0, edgePersistR = 0;
  for (const f of frames) {
    for (let y = Math.floor(h * 0.2); y < Math.floor(h * 0.75); y++) {
      let run = 0;
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        run = (f[i] > 60 && f[i] - f[i + 1] > 25 && f[i] - f[i + 2] > 25) ? run + 1 : 0;
        if (run / w > barRunFrac) barRunFrac = run / w;
      }
    }
    let frameDarkL = 0, frameDarkR = 0, frameEdgeN = 0;
    for (let y = y0; y < y1; y++) for (const x of [0, 1, w - 2, w - 1]) {
      const i = (y * w + x) * 4;
      if (0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2] < 30) {
        if (x < 2) { edgeDarkL++; frameDarkL++; } else { edgeDarkR++; frameDarkR++; }
      }
      edgeN++; frameEdgeN++;
    }
    if (frameDarkL / Math.max(1, frameEdgeN / 2) > 0.18) edgePersistL++;
    if (frameDarkR / Math.max(1, frameEdgeN / 2) > 0.18) edgePersistR++;
  }
  barRunFrac = Math.round(barRunFrac * 1000) / 1000;
  const edgeDarkFrac = Math.round(Math.max(edgeDarkL, edgeDarkR) / Math.max(1, edgeN / 2) * 1000) / 1000;
  // Edge-crop scope (Jan 1 05:55): aggregate edgeDark capped winners
  // carbon/sightings/edit2 (0.217-0.356) whose dark edge is transitional
  // (diecast-to-real scale grow, dark background only part of the take).
  // Per-frame persistence separates: winners dark-edge in at most 0.59 of
  // frames, true crops c63s/stealth/gtrfinal in 0.76-1.00. Crop fail now
  // needs edgeDark over 0.18 AND persistence over 0.62. A crop present in
  // under 62 percent of frames evades this gate (other gates still apply).
  const edgePersist = Math.round(Math.max(edgePersistL, edgePersistR) / Math.max(1, frames.length) * 1000) / 1000;
  const edgeCropGate = edgeDarkFrac > 0.18 && edgePersist > 0.62;
  // Stills-fake gate (Dec 28 22:55): a panned still passed every pixel
  // gate (synthetic Ken Burns on ref: motion 53, angle 53, wheel 34).
  // A translated still aligns away: best integer shift (-5..5 at judge
  // resolution) leaves residual/base diff ~0.001 measured, vs 0.58+
  // worst step on real clips (driver, v2 legs, Porsche bar 0.85+).
  // Zoom stills overlap real (0.6-0.95) and stay vision's job.
  // Speed (Dec 29): the stills search below is most of judge cost
  // (about 58ms per take at 64px in node). When a cheap cap gate has
  // already forced a reroll and capped the score at 40, the search
  // cannot change pass or score, so skip it and report null ratios.
  // Takes that clear the cheap gates still get the full search.
  const capDoomed = meanLuma < 30 || (collapseRatio < 0.55 && lateLuma < 45)
    || blueExcess > 22 || warmExcess > 14 || roadRedExcess > 18
    || barRunFrac > 0.35 || edgeCropGate || bandDarkFrac > 0.55;
  const gray = capDoomed ? [] : frames.map((f) => {
    const g = new Float32Array(w * h);
    for (let i = 0, p = 0; p < w * h; i += 4, p++)
      g[p] = 0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2];
    return g;
  });
  const alignRatio = (a, b) => {
    let base = 0;
    for (let p = 0; p < w * h; p++) base += Math.abs(a[p] - b[p]);
    base /= w * h;
    if (base < 2) return null; // near-static handled by motion gate
    let best = base;
    for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
      if (!dx && !dy) continue;
      let s = 0, n = 0;
      for (let y = Math.max(0, dy); y < h + Math.min(0, dy); y++)
        for (let x = Math.max(0, dx); x < w + Math.min(0, dx); x++) {
          s += Math.abs(a[y * w + x] - b[(y - dy) * w + (x - dx)]); n++;
        }
      if (n) best = Math.min(best, s / n);
    }
    return best / base;
  };
  const ratios = [];
  for (let i = 1; i < gray.length; i++) {
    const r = alignRatio(gray[i - 1], gray[i]);
    if (r !== null) ratios.push(r);
  }
  const alignResidual = ratios.length
    ? Math.round((ratios.reduce((s, r) => s + r, 0) / ratios.length) * 1000) / 1000 : null;
  // Zoom-still gate (Dec 29 04:55): pure Ken Burns zoom evaded shift
  // alignment. First-vs-last frame scale alignment (bilinear, center,
  // scale 0.80-1.25) measured: zoom stills 0.09 (1.18x) / 0.15 (1.08x)
  // vs leg drivers 0.87/0.89 and Porsche bar 0.97. Under 0.45 hard
  // fails. Pan+zoom stills evade (0.97) and stay vision's job.
  const zoomRatio = (() => {
    if (capDoomed) return null;
    const a = gray[0], b = gray[gray.length - 1];
    let base = 0;
    for (let p = 0; p < w * h; p++) base += Math.abs(a[p] - b[p]);
    base /= w * h;
    if (base < 2) return null;
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    let best = base;
    for (let s = 0.8; s <= 1.251; s += 0.01) {
      let sum = 0, n = 0;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const sx = cx + (x - cx) / s, sy = cy + (y - cy) / s;
        const x0 = Math.floor(sx), y0 = Math.floor(sy);
        if (x0 < 0 || x0 >= w - 1 || y0 < 0 || y0 >= h - 1) continue;
        const fx = sx - x0, fy = sy - y0, i = y0 * w + x0;
        const v = b[i] * (1 - fx) * (1 - fy) + b[i + 1] * fx * (1 - fy)
          + b[i + w] * (1 - fx) * fy + b[i + w + 1] * fx * fy;
        sum += Math.abs(a[y * w + x] - v); n++;
      }
      if (n > w * h * 0.5) best = Math.min(best, sum / n);
    }
    return Math.round((best / base) * 1000) / 1000;
  })();
  // Similarity still gate (Dec 29 05:55 affine, 06:55 rotation added):
  // pan+zoom Ken Burns evaded shift-only and center-zoom alignment,
  // rotated stills evaded scale+shift (0.81). First-vs-last
  // scale+shift+rotation search (coarse stride 3, staged refine
  // stride 2) measured: pan+zoom stills 0.19/0.10, rotated still
  // under 0.35, vs leg drivers 0.83/0.47 and Porsche bar 0.88.
  // Under 0.35 hard fails. Perspective stills: warp gate below.
  const affineFit = (() => {
    if (capDoomed) return null;
    const a = gray[0], b = gray[gray.length - 1];
    let base = 0;
    for (let p = 0; p < w * h; p++) base += Math.abs(a[p] - b[p]);
    base /= w * h;
    if (base < 2) return null;
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    let best = base, bs = 1, bdx = 0, bdy = 0, bth = 0;
    const scan = (scales, shifts, angles, stride) => {
      for (const deg of angles) {
        const th = deg * Math.PI / 180, cos = Math.cos(th), sin = Math.sin(th);
        for (const s of scales) for (const [dx, dy] of shifts) {
          let sum = 0, n = 0;
          for (let y = 0; y < h; y += stride) for (let x = 0; x < w; x += stride) {
            const u = (x - cx - dx) / s, v = (y - cy - dy) / s;
            const sx = cx + u * cos + v * sin, sy = cy - u * sin + v * cos;
            const x0 = Math.floor(sx), y0 = Math.floor(sy);
            if (x0 < 0 || x0 >= w - 1 || y0 < 0 || y0 >= h - 1) continue;
            const fx = sx - x0, fy = sy - y0, i = y0 * w + x0;
            const val = b[i] * (1 - fx) * (1 - fy) + b[i + 1] * fx * (1 - fy)
              + b[i + w] * (1 - fx) * fy + b[i + w + 1] * fx * fy;
            sum += Math.abs(a[y * w + x] - val); n++;
          }
          if (n > w * h * 0.5 / (stride * stride) && sum / n < best) {
            best = sum / n; bs = s; bdx = dx; bdy = dy; bth = deg;
          }
        }
      }
    };
    const coarse = [];
    for (let dx = -8; dx <= 8; dx += 4) for (let dy = -8; dy <= 8; dy += 4) coarse.push([dx, dy]);
    scan(Array.from({ length: 10 }, (_, k) => 0.8 + 0.05 * k), coarse,
      [-8, -6, -4, -2, 0, 2, 4, 6, 8], 3);
    // Staged refine: angle+scale at best shift, then shift+scale at best angle.
    scan(Array.from({ length: 9 }, (_, k) => bs - 0.04 + 0.01 * k), [[bdx, bdy]],
      Array.from({ length: 9 }, (_, k) => bth - 2 + 0.5 * k), 2);
    const fine = [];
    for (let dx = bdx - 3; dx <= bdx + 3; dx++) for (let dy = bdy - 3; dy <= bdy + 3; dy++) fine.push([dx, dy]);
    scan(Array.from({ length: 5 }, (_, k) => bs - 0.01 + 0.005 * k), fine, [bth], 2);
    return { ratio: Math.round((best / base) * 1000) / 1000, bs, bdx, bdy, bth, base };
  })();
  const affineRatio = affineFit ? affineFit.ratio : null;
  // Warp-still gate (Dec 29 11:55): keystone/perspective stills evaded
  // similarity alignment, and a global homography search at 64px judge
  // resolution could not separate them (resampling blur, keystone 0.78
  // vs real 0.60-0.83). Block-shift field does: median per-block
  // best-shift residual/base, synthetic keystone still 0.376 vs real
  // clips leg1 0.539 leg2 0.449 Porsche 0.611 v12 0.865. Under 0.40
  // hard fails. Half-strength keystone (0.598) still evades: vision.
  const warpRatio = (() => {
    if (!affineFit) return null;
    const a = gray[0], b = gray[gray.length - 1];
    const ratios = [];
    for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) {
      let base = 0;
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const i = (by * 8 + y) * w + bx * 8 + x; base += Math.abs(a[i] - b[i]);
      }
      base /= 64; if (base < 3) continue;
      let best = base;
      for (let dy = -7; dy <= 7; dy++) for (let dx = -7; dx <= 7; dx++) {
        let s = 0, n = 0;
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
          const X = bx * 8 + x + dx, Y = by * 8 + y + dy;
          if (X < 0 || X >= w || Y < 0 || Y >= h) continue;
          s += Math.abs(a[(by * 8 + y) * w + bx * 8 + x] - b[Y * w + X]); n++;
        }
        if (n > 40) best = Math.min(best, s / n);
      }
      ratios.push(best / base);
    }
    if (ratios.length < 16) return null;
    ratios.sort((x, y) => x - y);
    return Math.round(ratios[Math.floor(ratios.length / 2)] * 1000) / 1000;
  })();
  // Empty-foreground gate (Dec 29 15:55): v15 exposure finally passed
  // but taillights sat mid-frame (late red-Y median 0.49, driver 0.53)
  // leaving ~45% empty road below, vs gated ref red-Y 0.78. Symmetric
  // driver crop preserved it. Late-half bright-red median Y under
  // 0.58 hard-fails when enough red exists to locate the car.
  const redYs = [];
  for (const f of frames.slice(Math.floor(frames.length / 2))) {
    const ys = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (f[i] > 60 && f[i] - f[i + 1] > 25 && f[i] - f[i + 2] > 25) ys.push(y / h);
    }
    if (ys.length > w * h * 0.0005) { ys.sort((a, b) => a - b); redYs.push(ys[Math.floor(ys.length / 2)]); }
  }
  redYs.sort((a, b) => a - b);
  const redY = redYs.length ? Math.round(redYs[Math.floor(redYs.length / 2)] * 1000) / 1000 : null;
  // Foreground-texture scope (Jan 1 04:55): redY alone rejects the
  // Porsche snow bar itself (redY 0.453, carbon/sightings/edit2 same,
  // rs6 0.484), so the reroll loop could never recognize reference
  // level composition; the gate was calibrated on the diecast ref
  // (redY 0.78). What made v15 wrong was empty road below the car,
  // not taillight height. Mean abs luma gradient under y=0.62:
  // winners 5.94-8.08, rs6 13.07, synthetic empty foreground from
  // Porsche frames flat 1.12 / blurred 3.36, stealth dark 0.8 (caps
  // elsewhere). Empty-foreground fail now needs redY under 0.58 AND
  // fgGrad under 4.5; textured snow/road foreground passes.
  let fgGradSum = 0, fgGradN = 0;
  const fgY = Math.floor(h * 0.62);
  for (const f of frames) {
    const lum = (x, y) => { const i = (y * w + x) * 4;
      return 0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2]; };
    for (let y = fgY; y < h; y++) for (let x = 0; x < w; x++) {
      if (x < w - 1) { fgGradSum += Math.abs(lum(x, y) - lum(x + 1, y)); fgGradN++; }
      if (y < h - 1) { fgGradSum += Math.abs(lum(x, y) - lum(x, y + 1)); fgGradN++; }
    }
  }
  const fgGrad = Math.round((fgGradSum / Math.max(1, fgGradN)) * 100) / 100;
  const emptyFgGate = redY !== null && redY < 0.58 && fgGrad < 4.5;
  // Second-car gate (Dec 29 16:55): v15 grew a second car right of frame
  // late. Its taillights form a bright-red column run separated from the
  // main car, >=25% of main red count, median Y offset >0.04 (farther
  // car sits higher). Legit paired taillights share Y within ~0.02, so
  // they never trip it. Median over late frames.
  const dupRatios = [];
  for (const f of frames.slice(Math.floor(frames.length / 2))) {
    const bins = new Map();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (f[i] > 60 && f[i] - f[i + 1] > 25 && f[i] - f[i + 2] > 25) {
        const b = Math.floor(x / Math.max(1, w / 60));
        if (!bins.has(b)) bins.set(b, []);
        bins.get(b).push(y / h);
      }
    }
    const runs = []; let cur = [];
    for (const b of [...bins.keys()].sort((a, c) => a - c)) {
      if (cur.length && b - cur[cur.length - 1] > 2) { runs.push(cur); cur = []; }
      cur.push(b);
    }
    if (cur.length) runs.push(cur);
    const stats = runs.map((r) => {
      const ys = r.flatMap((b) => bins.get(b)).sort((a, c) => a - c);
      return { n: ys.length, yMed: ys[Math.floor(ys.length / 2)] };
    }).filter((r) => r.n > w * h * 0.0005).sort((a, c) => c.n - a.n);
    if (stats.length >= 2) {
      const sameCar = stats.filter((r) => Math.abs(r.yMed - stats[0].yMed) <= 0.04)
        .reduce((sum, r) => sum + r.n, 0);
      const dup = stats.filter((r) => Math.abs(r.yMed - stats[0].yMed) > 0.04)
        .reduce((mx, r) => Math.max(mx, r.n), 0);
      dupRatios.push(dup / Math.max(1, sameCar));
    } else dupRatios.push(0);
  }
  dupRatios.sort((a, b) => a - b);
  const dupRedRatio = dupRatios.length ? Math.round(dupRatios[Math.floor(dupRatios.length / 2)] * 1000) / 1000 : 0;
  // Dark-hole gate (Dec 29 17:55): v16 leg1 mean luma 39 passed every
  // exposure gate, yet frames 5-16 sit near-black (luma 12-17, 23% of
  // the clip) between a bright ref frame and a readable late half:
  // the diecast hook dies in a black hole mid-transition. Porsche bar
  // sampled min luma 84, zero near-black frames. Over 10% of sampled
  // frames under luma 18 hard-fails; needs 9-frame sampling (page.js)
  // or the hole hides between the old 5 samples.
  const darkHoleFrac = Math.round((frameLumas.filter((v) => v < 18).length
    / Math.max(1, frameLumas.length)) * 1000) / 1000;
  const minLuma = Math.round(Math.min(...frameLumas) * 10) / 10;
  // Building-mass gate (Dec 29 18:55): v16 depth buildings filled the
  // upper frame, VACE rendered them as saturated blue facades over 60%
  // of the shot and the car shrank to a silhouette. Upper-45% pixels
  // that are blue-dominant (b>r+25) and dark (luma<110), late median:
  // v16 0.72, Porsche bar 0.00. Over 0.35 hard-fails; fix is depth
  // (recede building mass), not grade. Upper-detail edge metric was
  // rejected Dec 29 17:55, it scored the bar higher than v16.
  const upperBlueVals = frames.slice(Math.floor(frames.length / 2)).map((f) => {
    let hit = 0, n = 0;
    for (let y = 0; y < Math.floor(h * 0.45); y++) for (let x = 0; x < w; x += 2) {
      const i = (y * w + x) * 4;
      const luma = 0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2];
      if (f[i + 2] > f[i] + 25 && luma < 110) hit++;
      n++;
    }
    return hit / Math.max(1, n);
  }).sort((a, b) => a - b);
  const upperBlueFrac = Math.round((upperBlueVals[Math.floor(upperBlueVals.length / 2)] || 0) * 1000) / 1000;
  // Purple + black sill band gates (Dec 29 19:55): v17 fixed buildings
  // and the dark hole, yet late frames carry purple/magenta reflections
  // (decodeA late median 0.018 of pixels r>60,b>60,g<0.75*min(r,b)) and
  // a black windowsill band still fills the bottom strip late (decodeA
  // bottom-dark 0.33, raw decode 0.11) when it should be wet street.
  // Porsche bar: purple 0.000, bottom-dark late 0.00. Purple over
  // 0.008 or bottom-dark over 0.08 (late medians) hard-fails.
  const lateHalf = frames.slice(Math.floor(frames.length / 2));
  const purpleVals = lateHalf.map((f) => {
    let hit = 0;
    for (let i = 0; i < f.length; i += 4)
      if (f[i] > 60 && f[i + 2] > 60 && f[i + 1] < 0.75 * Math.min(f[i], f[i + 2])) hit++;
    return hit / Math.max(1, w * h);
  }).sort((a, b) => a - b);
  const purpleFrac = Math.round((purpleVals[Math.floor(purpleVals.length / 2)] || 0) * 1000) / 1000;
  const bottomDarkVals = lateHalf.map((f) => {
    let hit = 0, n = 0;
    for (let y = Math.floor(h * 0.81); y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2] < 25) hit++;
      n++;
    }
    return hit / Math.max(1, n);
  }).sort((a, b) => a - b);
  const bottomDarkFrac = Math.round((bottomDarkVals[Math.floor(bottomDarkVals.length / 2)] || 0) * 1000) / 1000;
  // Mirror-slab gate (Dec 29 20:55): v18 depth vertical planes rendered
  // as giant mirror/glass slabs with hard straight borders filling the
  // upper frame, yet every prior gate that fired was about color or the
  // sill. Pale-upper fraction cannot separate slabs from the Porsche
  // snow sky (bar 0.44 pale). Longest same-sign straight vertical luma
  // edge run in the upper 65%, late median: v18 shipped decode 0.405,
  // Porsche bar 0.095, v17 decodeA 0.262. Over 0.30 hard-fails; fix is
  // depth (no vertical planes, v19), not grade.
  const slabVals = lateHalf.map((f) => {
    const rows = Math.floor(h * 0.65);
    const lum = (x, y) => { const i = (y * w + x) * 4; return 0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2]; };
    let best = 0;
    for (let x = 1; x < w; x++) {
      let run = 0, mx = 0, sign = 0;
      for (let y = 0; y < rows; y++) {
        const d = lum(x, y) - lum(x - 1, y);
        const s = Math.abs(d) > 55 ? Math.sign(d) : 0;
        if (s && s === sign) run++; else { run = s ? 1 : 0; sign = s; }
        if (run > mx) mx = run;
      }
      if (mx > best) best = mx;
    }
    return best / Math.max(1, rows);
  }).sort((a, b) => a - b);
  const slabRunFrac = Math.round((slabVals[Math.floor(slabVals.length / 2)] || 0) * 1000) / 1000;
  // Washed-fog gate (Dec 29 20:55): v18 alpha025 decode evaded every
  // cap (score 49) as pale fog with no structure. Upper-60% pale
  // low-saturation fraction plus mean horizontal luma gradient, late
  // medians: alpha025 pale 0.532 grad 2.38, v18C 0.511/3.96, Porsche
  // bar pale 0.439 but grad 9.97 (snow, trees, car detail). Pale over
  // 0.45 with grad under 4.5 hard-fails.
  const fogVals = lateHalf.map((f) => {
    const rows = Math.floor(h * 0.6);
    let pale = 0, grad = 0, gc = 0;
    const lum = (x, y) => { const i = (y * w + x) * 4; return 0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2]; };
    for (let y = 0; y < rows; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (lum(x, y) > 100 && Math.max(f[i], f[i + 1], f[i + 2]) - Math.min(f[i], f[i + 1], f[i + 2]) < 55) pale++;
      if (x > 0) { grad += Math.abs(lum(x, y) - lum(x - 1, y)); gc++; }
    }
    return { pale: pale / Math.max(1, rows * w), grad: grad / Math.max(1, gc) };
  });
  const paleUpperFrac = Math.round((fogVals.map((v) => v.pale).sort((a, b) => a - b)[Math.floor(fogVals.length / 2)] || 0) * 1000) / 1000;
  const upperGrad = Math.round((fogVals.map((v) => v.grad).sort((a, b) => a - b)[Math.floor(fogVals.length / 2)] || 0) * 100) / 100;
  // Grey-sky / pale-taillight / first-frame-wash gates (Dec 30 02:55):
  // v24 leg1 passed exposure yet read grey daytime: late sky saturation
  // 7.6 at sky luma 99 vs gated ref 34 at 43, taillight red excess 21
  // vs ref 52 (pale pink, not deep red), and frame 0 washed warm
  // (warm 9.9 vs late -3.5, red grid) while every gate passed. Sky
  // sat under 12 with sky luma over 75, taillight excess under 30
  // when red pixels are present, or first-frame warm over late warm
  // by 8+ all hard-fail. Grade v5 in the Kaggle finish lifts sky and
  // taillight saturation; app-side engines have no such grade, so the
  // judge must catch the raw take.
  const skyVals = lateHalf.map((f) => {
    const rows = Math.floor(h * 0.4);
    let sat = 0, lum = 0;
    for (let y = 0; y < rows; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      sat += Math.max(f[i], f[i + 1], f[i + 2]) - Math.min(f[i], f[i + 1], f[i + 2]);
      lum += 0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2];
    }
    return { sat: sat / Math.max(1, rows * w), lum: lum / Math.max(1, rows * w) };
  });
  const med = (vals) => vals.sort((a, b) => a - b)[Math.floor(vals.length / 2)] || 0;
  const skySat = Math.round(med(skyVals.map((v) => v.sat)) * 10) / 10;
  const skyLuma = Math.round(med(skyVals.map((v) => v.lum)) * 10) / 10;
  let tailSum = 0, tailN = 0, bandN2 = 0;
  for (const f of lateHalf) for (let y = Math.floor(h * 0.45); y < Math.floor(h * 0.75); y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4; bandN2++;
    if (f[i] > 50 && f[i] - f[i + 1] > 15 && f[i] - f[i + 2] > 15) { tailSum += f[i] - f[i + 1]; tailN++; }
  }
  const tailSat = tailN > 5 ? Math.round((tailSum / tailN) * 10) / 10 : null;
  const tailFrac = Math.round((tailN / Math.max(1, bandN2)) * 1000) / 1000;
  const warmOf = (f) => {
    let s = 0, n = 0;
    for (let i = 0; i < f.length; i += 16) { s += f[i] - f[i + 2]; n++; }
    return s / Math.max(1, n);
  };
  const firstWarm = Math.round(warmOf(frames[0]) * 10) / 10;
  const lateWarm = Math.round(med(lateHalf.map(warmOf)) * 10) / 10;
  // Soft-car gate (Dec 30 04:55, v26 spec): v24 leg1 read soft vs the
  // Porsche bar while every gate passed. Car-band (y .45-.75) mean abs
  // horizontal luma gradient at judge res: gated ref 3.02, v24 late
  // frames 1.54-1.82. Under 2.2 hard-fails. The v24 scanline grid
  // (full-res sky row std 1.88 vs ref 0.17) vanishes at 64px judge
  // res (0.52-0.57 vs ref 0.54), so grid is gated full-res in the
  // Kaggle script, not here; a 64px grid gate would be a false gate.
  const carBandGrad = Math.round(med(lateHalf.map((f) => {
    let g = 0, n = 0;
    for (let y = Math.floor(h * 0.45); y < Math.floor(h * 0.75); y++)
      for (let x = 0; x < w - 1; x++) {
        const i = (y * w + x) * 4;
        g += Math.abs((0.299 * f[i + 4] + 0.587 * f[i + 5] + 0.114 * f[i + 6]) -
                      (0.299 * f[i] + 0.587 * f[i + 1] + 0.114 * f[i + 2])); n++;
      }
    return g / Math.max(1, n);
  })) * 100) / 100;
  // Morph-still gate (Dec 31 20:55, ported from model/judge_compare.py):
  // a crossfade/flow morph between stills evaded every gate above in
  // the app while the model judge capped it. Align each frame by
  // cumulative best integer camera shift, then (a) median correlation
  // of consecutive blurred deltas: morphs push every pixel one way,
  // (b) PC1/PC12 variance shares: a k-keyframe morph lives in a
  // (k-1)-dim span. Calibrated at the app's 9-frame sampling on
  // 13 morph fakes vs 5 winners + 2 rejected real: winners dca max
  // -0.23, pc1 max 0.66, pc12 max 0.80; flow2/flow3 morphs dca
  // 0.70-0.97, pc12 0.99. Same thresholds as the model judge
  // (dca > 0.47, pc1 > 0.85, pc12 > 0.93). Dec 31 21:55: sampling
  // raised to 17 frames (page.js) and pc1234 > 0.965 added, closing
  // the 5-keyframe shaken morph evasion (12/15 fakes at 9 frames to
  // 13/15; winners/rejected-real fail counts unchanged at 17).
  // Blotch morphs evaded this gate; edge gate below closes them.
  const morph = (() => {
    if (capDoomed || gray.length < 4 || w < 32 || h < 32)
      return { dca: null, pc1: null, pc12: null, pc1234: null };
    const aligned = [gray[0]];
    let cx = 0, cy = 0;
    for (let i = 1; i < gray.length; i++) {
      const a = gray[i - 1], b = gray[i];
      let best = Infinity, bdx = 0, bdy = 0;
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
        let tot = 0, cnt = 0;
        for (let y = 8; y < h - 8; y += 2) for (let x = 8; x < w - 8; x += 2) {
          tot += Math.abs(a[y * w + x] - b[(y + dy) * w + x + dx]); cnt++;
        }
        const err = tot / cnt;
        if (err < best) { best = err; bdx = dx; bdy = dy; }
      }
      cx += bdx; cy += bdy;
      const out = new Float32Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
        out[y * w + x] = b[Math.min(h - 1, Math.max(0, y + cy)) * w
          + Math.min(w - 1, Math.max(0, x + cx))];
      aligned.push(out);
    }
    const blur = (vals, r) => {
      const pw = w + 2 * r, ph = h + 2 * r;
      const sat = new Float64Array((pw + 1) * (ph + 1));
      for (let y = 0; y < ph; y++) {
        const sy = Math.min(Math.max(y - r, 0), h - 1);
        let row = 0;
        for (let x = 0; x < pw; x++) {
          row += vals[sy * w + Math.min(Math.max(x - r, 0), w - 1)];
          sat[(y + 1) * (pw + 1) + x + 1] = sat[y * (pw + 1) + x + 1] + row;
        }
      }
      const area = (2 * r + 1) ** 2, out = new Float32Array(w * h), s = 2 * r + 1;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++)
        out[y * w + x] = (sat[(y + s) * (pw + 1) + x + s] - sat[y * (pw + 1) + x + s]
          - sat[(y + s) * (pw + 1) + x] + sat[y * (pw + 1) + x]) / area;
      return out;
    };
    const blurred = aligned.map((g) => blur(g, 2));
    const corrs = [];
    for (let i = 2; i < blurred.length; i++) {
      let ma = 0, mb = 0;
      const da = new Float32Array(w * h), db = new Float32Array(w * h);
      for (let p = 0; p < w * h; p++) {
        da[p] = blurred[i - 1][p] - blurred[i - 2][p];
        db[p] = blurred[i][p] - blurred[i - 1][p];
        ma += da[p]; mb += db[p];
      }
      ma /= w * h; mb /= w * h;
      let num = 0, va = 0, vb = 0;
      for (let p = 0; p < w * h; p++) {
        num += (da[p] - ma) * (db[p] - mb);
        va += (da[p] - ma) ** 2; vb += (db[p] - mb) ** 2;
      }
      const den = Math.sqrt(va * vb);
      if (den) corrs.push(num / den);
    }
    corrs.sort((a, b) => a - b);
    const dca = corrs.length
      ? Math.round(corrs[Math.floor(corrs.length / 2)] * 1000) / 1000 : null;
    // PC shares: blur, block-average to half res, Gram power iteration.
    const hw = Math.floor(w / 2), hh = Math.floor(h / 2), d = hw * hh;
    const small = blurred.map((g) => {
      const out = new Float64Array(d);
      for (let y = 0; y < hh; y++) for (let x = 0; x < hw; x++)
        out[y * hw + x] = (g[(2 * y) * w + 2 * x] + g[(2 * y) * w + 2 * x + 1]
          + g[(2 * y + 1) * w + 2 * x] + g[(2 * y + 1) * w + 2 * x + 1]) / 4;
      return out;
    });
    const n = small.length;
    const mean = new Float64Array(d);
    for (const f of small) for (let i = 0; i < d; i++) mean[i] += f[i] / n;
    let total = 0;
    for (const f of small) for (let i = 0; i < d; i++) { f[i] -= mean[i]; total += f[i] * f[i]; }
    if (total < 1) return { dca, pc1: null, pc12: null, pc1234: null };
    const gram = Array.from({ length: n }, () => new Float64Array(n));
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      let s = 0;
      for (let k = 0; k < d; k++) s += small[i][k] * small[j][k];
      gram[i][j] = s;
    }
    const power = (g, v) => {
      for (let it = 0; it < 60; it++) {
        const nxt = v.map((_, i) => g[i].reduce((s, gv, j) => s + gv * v[j], 0));
        const norm = Math.sqrt(nxt.reduce((s, t) => s + t * t, 0)) || 1;
        v = nxt.map((t) => t / norm);
      }
      const lam = v.reduce((s, vi, i) =>
        s + vi * g[i].reduce((t, gv, j) => t + gv * v[j], 0), 0);
      return { v, lam };
    };
    // Deflate to 4 axes: pc1234 catches 5-keyframe morphs (4-dim span)
    // that pc12 cannot. Needs the 17-frame sampling in page.js: at 9
    // frames flow5-shaken pc1234 0.936-0.965 overlaps rejected real
    // v17 0.951; at 17 frames flow5 0.977-0.993 vs winners max 0.932
    // (sightings), rejected real max 0.956 (v17), gate 0.965.
    // Blotch morphs evade rank (0.848/0.855); edge gate below.
    const axes = [];
    let g = gram;
    for (let k = 0; k < Math.min(4, n - 1); k++) {
      let u = new Array(n).fill(1 / Math.sqrt(n));
      for (const a of axes) {
        const proj = u.reduce((s, ui, i) => s + ui * a.v[i], 0);
        u = u.map((ui, i) => ui - proj * a.v[i]);
      }
      const un = Math.sqrt(u.reduce((s, t) => s + t * t, 0));
      if (un < 1e-9) break;
      const axis = power(g, u.map((t) => t / un));
      axes.push(axis);
      g = g.map((row, i) => row.map((gv, j) => gv - axis.lam * axis.v[i] * axis.v[j]));
    }
    const share = (k) => Math.round(
      (axes.slice(0, k).reduce((s, a) => s + Math.max(a.lam, 0), 0) / total) * 1000) / 1000;
    return { dca, pc1: share(1), pc12: share(2), pc1234: share(4) };
  })();
  // Edge gate (Dec 31 22:55, ported from model/judge_compare.py
  // edge_align + edge_cv): blotch morphs evaded the morph gate above
  // because the additive blotch breaks the low-rank span. But blotch
  // change lands on flat pixels as much as edges (edgeAlign = median
  // corr of sqrt|delta| with sqrt gradient magnitude) and its edges
  // never leave their pixels (edgeCv = median std/mean of gradient
  // magnitude at strong-edge pixels). Conjunctive on purpose: at
  // 17-frame sampling neither metric alone separates (winner edit2
  // edgeAlign 0.144, Porsche 0.160; fake flow5-shake12 edgeCv
  // 0.825), but blotch fakes fail both (0.109/0.705, 0.103/0.763)
  // while 5 winners + 2 real + 2 rejected real fail neither pair
  // (real edgeCv 0.812+, and every real clip with edgeAlign < 0.16
  // has edgeCv 0.888+). Motion-scoped past gray motion 7.5 like the
  // model judge: a weak overlay cannot reach the bar anyway.
  const edge = (() => {
    if (capDoomed || gray.length < 4)
      return { align: null, cv: null, grayMotion: null };
    const gradOf = (a) => {
      const g = new Float64Array(w * h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x;
        g[i] = (x ? Math.abs(a[i] - a[i - 1]) : 0)
          + (y ? Math.abs(a[i] - a[i - w]) : 0);
      }
      return g;
    };
    const corrs = [];
    let motionSum = 0;
    for (let k = 1; k < gray.length; k++) {
      const a = gray[k - 1], b = gray[k], gr = gradOf(a);
      let md = 0, mg = 0;
      const dl = new Float64Array(w * h), gg = new Float64Array(w * h);
      for (let p = 0; p < w * h; p++) {
        dl[p] = Math.sqrt(Math.abs(b[p] - a[p]));
        gg[p] = Math.sqrt(gr[p]);
        md += dl[p]; mg += gg[p];
        motionSum += Math.abs(b[p] - a[p]);
      }
      md /= w * h; mg /= w * h;
      let num = 0, vd = 0, vg = 0;
      for (let p = 0; p < w * h; p++) {
        num += (dl[p] - md) * (gg[p] - mg);
        vd += (dl[p] - md) ** 2; vg += (gg[p] - mg) ** 2;
      }
      const den = Math.sqrt(vd * vg);
      if (den) corrs.push(num / den);
    }
    corrs.sort((x, y) => x - y);
    const align = corrs.length
      ? Math.round(corrs[Math.floor(corrs.length / 2)] * 1000) / 1000 : null;
    // Per-frame magnitude normalization (Dec 31 23:55): stacked
    // shake+blotch+exposure-pulse morph evaded the raw gate, gain
    // inflated edgeCv to 0.816 past 0.78. Global gain scales every
    // gradient equally, so divide each frame's magnitudes by their
    // mean first (cv denominator rescales +1 to +0.01). Normalized
    // probe, 17 frames: ea<0.16 fakes ec max 0.805 (stack3), blotch
    // 0.702/0.766, stack1 0.770; real ea<0.16 clips ec 0.903+
    // (edit2), Porsche 0.160/0.905. Gate ec < 0.84.
    const mags = gray.map((g) => {
      const m = gradOf(g);
      const mean = m.reduce((s2, v) => s2 + v, 0) / m.length;
      return mean > 0 ? m.map((v) => v / mean) : m;
    }), n = gray.length;
    const means = new Float64Array(w * h);
    for (const m of mags) for (let i = 0; i < w * h; i++) means[i] += m[i] / n;
    const thr = [...means].sort((x, y) => x - y)[Math.floor(w * h * 0.75)];
    const cvs = [];
    for (let i = 0; i < w * h; i++) {
      if (means[i] <= thr) continue;
      let v = 0;
      for (const m of mags) v += (m[i] - means[i]) ** 2;
      cvs.push(Math.sqrt(v / n) / (means[i] + 0.01));
    }
    cvs.sort((x, y) => x - y);
    const cv = cvs.length
      ? Math.round(cvs[Math.floor(cvs.length / 2)] * 1000) / 1000 : null;
    const grayMotion = Math.round(
      (motionSum / ((gray.length - 1) * w * h)) * 100) / 100;
    return { align, cv, grayMotion };
  })();
  const fails = [];
  if (alignResidual !== null && alignResidual < 0.35) fails.push("stills fake");
  if ((morph.dca !== null && morph.dca > 0.47)
    || (morph.pc1 !== null && morph.pc1 > 0.85)
    || (morph.pc12 !== null && morph.pc12 > 0.93)
    || (morph.pc1234 !== null && morph.pc1234 > 0.965)) {
    if (!fails.includes("stills fake")) fails.push("stills fake");
  }
  if (edge.align !== null && edge.align < 0.16
    && edge.cv !== null && edge.cv < 0.84
    && edge.grayMotion !== null && edge.grayMotion > 7.5
    && !fails.includes("stills fake")) fails.push("stills fake");
  // Stutter gate (Jan 1 00:55): morph held 3 frames + noise10 + shake6
  // evaded every stills gate (dca 0.457 just under 0.47, edgeAlign
  // 0.198 past the conjunctive edge gate, pc1234 0.936). Its deltas
  // still point one way and its edges still stay put, so dca over
  // 0.40 with edgeCv under 0.85 hard-fails. Neither half alone is
  // safe: real dca reaches 0.349 across 28 cars clips (model judge)
  // and rejected-real edgeCv reaches 0.831, but no winner/real clip
  // in corpus fails both (winners dca max -0.031 at 17 frames,
  // edgeCv min 0.858). Sweep/temp/chroma/grain fakes the same cycle
  // were already caught by dca/warp/align gates.
  const dcaEdgeGate = morph.dca !== null && morph.dca > 0.40
    && edge.cv !== null && edge.cv < 0.85;
  if (dcaEdgeGate && !fails.includes("stills fake")) fails.push("stills fake");
  // Frozen-edge gate (Jan 1 01:55): particle/warp overlays on a frozen
  // still evaded every stills gate in production and cap-bypass.
  // Snowfall + shake6 scored motion 100 with edgeAlign 0.478 (snow
  // breaks the low-align conjunctive gate) and dca -0.357; ripple
  // warp + shake4 likewise (0.496, -0.172). But the subject edges
  // never leave their pixels, so edgeCv stays 0.549/0.575 while
  // grayMotion runs 21.85/16.52. Breathing zoom and local glow/smoke
  // fakes the same cycle measured edgeCv 0.599/0.620 at grayMotion
  // 15.87/19.26 (warp-caught only when cap-bypassed). Winners
  // measure edgeCv 0.858+ and the lowest real edgeCv past grayMotion
  // 15 across all 28 cars clips is 0.792 (gtr-rain-final), except
  // the finix 3-panel composite edit (0.655 at grayMotion 34.95),
  // already stills-capped before this gate and not a single take.
  // Real clips under 0.70 run grayMotion 14.91 or less (rs6-snow
  // 0.533/14.91, gtr-handheld-v2 0.566/12.55, c63-carbon
  // 0.585/9.78), so the motion scope keeps slow real takes safe,
  // with rs6-snow the thin margin. Gate edgeCv
  // under 0.70 past grayMotion 15, mirroring the model judge
  // edge_cv cap the app judge lacked.
  const frozenEdgeGate = edge.cv !== null && edge.cv < 0.70
    && edge.grayMotion !== null && edge.grayMotion > 15;
  if (frozenEdgeGate && !fails.includes("stills fake")) fails.push("stills fake");
  // Slow-overlay gate (Jan 1 02:55): a depth-of-field rack fake
  // (sharp band sweeping a blurred frozen still + shake4) evaded
  // every stills gate cap-bypassed: motion 48, edgeAlign 0.660
  // (blur change lands on edges), edgeCv 0.503, but grayMotion
  // only 10.01, under the frozen-edge motion scope. Lowering that
  // scope false-caps slow real takes (rs6-snow edgeCv 0.533 at
  // grayMotion 14.91, c63-carbon 0.585/9.78, gtr-handheld-v2
  // 0.566/12.55). What separates them is shift alignment: the
  // frozen subject plus shake aligns away (alignResidual 0.537)
  // while real subject motion does not (all 28 cars clips
  // alignResidual 0.698+, winners 0.911+; the low-edgeCv real
  // clips measure 0.698-0.968). Rain streaks, parallax bokeh,
  // lens flare, reflection shimmer and camera-roll fakes the same
  // cycle were already caught (frozen-edge / affine / warp).
  // Gate alignResidual under 0.67 (widened Jan 1 03:55, below) with edgeCv under 0.65 past
  // grayMotion 7.5; model judge already caps this profile via
  // tile_ratio_local 0.446.
  const slowOverlayGate = alignResidual !== null && alignResidual < 0.67
    && edge.cv !== null && edge.cv < 0.65
    && edge.grayMotion !== null && edge.grayMotion > 7.5;
  if (slowOverlayGate && !fails.includes("stills fake")) fails.push("stills fake");
  // Sky-drift widening (Jan 1 03:55): upper-frame-only scroll over a
  // frozen car + shake4 evaded cap-bypassed (alignResidual 0.637 past
  // the 0.62 gate, edgeCv 0.600, grayMotion 14.72 under the
  // frozen-edge scope; band-motion share does not separate it, shake
  // moves every band). Real clips with edgeCv under 0.65 measure
  // alignResidual 0.698-0.968 across 28 cars clips, so 0.67 caps
  // sky-drift with margin on both sides, gtr-handheld-v2 (0.698)
  // the thin real margin. Model judge already caps this profile
  // via tile_ratio_local 0.523.
  // Grain-weave gate (Jan 1 03:55): film gate weave + animated
  // grain + vignette breathing over a frozen still evaded both
  // judges (app edgeCv 0.280, grayMotion 7.96, alignResidual 0.929
  // grain-broken, pc1234 0.965 at the rank gate; model score 71.73
  // slow, edge_cv 0.242, tile_ratio_local 1.0). Grain moves pixels
  // but subject edges never leave theirs, so edgeCv collapses far
  // under any real take (28 cars clips min 0.533, slow real model
  // edge_cv 0.52+). Gate edgeCv under 0.40 past grayMotion 5;
  // model judge mirrors edge_cv under 0.40 past motion 3.
  const grainWeaveGate = edge.cv !== null && edge.cv < 0.40
    && edge.grayMotion !== null && edge.grayMotion > 5;
  if (grainWeaveGate && !fails.includes("stills fake")) fails.push("stills fake");
  if (zoomRatio !== null && zoomRatio < 0.45 && !fails.includes("stills fake")) fails.push("stills fake");
  if (affineRatio !== null && affineRatio < 0.35 && !fails.includes("stills fake")) fails.push("stills fake");
  if (warpRatio !== null && warpRatio < 0.40 && !fails.includes("stills fake")) fails.push("stills fake");
  if (bandDarkFrac > 0.55) fails.push("silhouette blacks");
  if (meanLuma < 30) fails.push(`crushed blacks underexposed (mean luma ${meanLuma})`);
  if (collapseRatio < 0.55 && lateLuma < 45) fails.push(`exposure collapse (late luma ${lateLuma}, ratio ${collapseRatio})`);
  if (blueExcess > 22) fails.push(`oversaturated blue (blue excess ${blueExcess})`);
  if (warmExcess > 14) fails.push(`warm color shift (warm excess ${warmExcess})`);
  if (roadRedExcess > 18) fails.push(`saturated red road (road red excess ${roadRedExcess})`);
  if (barRunFrac > 0.35) fails.push(`full-width light bar (bar run ${barRunFrac})`);
  if (edgeCropGate) fails.push(`car cropped at frame edge (edge dark ${edgeDarkFrac}, persist ${edgePersist})`);
  if (emptyFgGate) fails.push(`empty foreground subject too high (redY ${redY}, fgGrad ${fgGrad})`);
  if (dupRedRatio > 0.25) fails.push(`second car duplicate taillights (dupRed ${dupRedRatio})`);
  if (darkHoleFrac > 0.10) fails.push(`dark hole mid-shot (darkHole ${darkHoleFrac}, min luma ${minLuma})`);
  if (upperBlueFrac > 0.35) fails.push(`buildings dominate upper frame (upperBlue ${upperBlueFrac})`);
  if (purpleFrac > 0.008) fails.push(`purple magenta reflections (purple ${purpleFrac})`);
  if (bottomDarkFrac > 0.08) fails.push(`black sill band late (bottomDark ${bottomDarkFrac})`);
  if (slabRunFrac > 0.30) fails.push(`mirror glass slabs upper frame (slabRun ${slabRunFrac})`);
  if (paleUpperFrac > 0.45 && upperGrad < 4.5) fails.push(`washed fog upper frame (pale ${paleUpperFrac}, grad ${upperGrad})`);
  if (skySat < 12 && skyLuma > 75) fails.push(`grey daytime sky void (skySat ${skySat}, skyLuma ${skyLuma})`);
  if (tailSat !== null && tailFrac > 0.003 && tailSat < 30) fails.push(`pale pink taillights (tailSat ${tailSat})`);
  if (firstWarm > 5 && firstWarm - lateWarm > 8) fails.push(`washed first frame (firstWarm ${firstWarm}, lateWarm ${lateWarm})`);
  if (carBandGrad < 2.2) fails.push(`soft car band (carBandGrad ${carBandGrad})`);
  if (motion < 18) fails.push("near-static");
  // Angle demoted from hard fail (Jan 1 06:55): first-vs-last luma
  // histogram is the transition itself. Winners Porsche angle 21 and
  // carbon 0 could never pass, so every good transition leg burned all
  // 3 rerolls and the reroll fix prompt fought the format ("hold exact
  // angle, no angle change"). It also never saw color: a channel-swap
  // morph keeps the luma sum, angle 73. Identity/angle authority is the
  // vision judge dims; vision down is unverified, never a pass.
  // Angle out of the score too (Jan 1 07:55): motion and wheel saturate
  // at 100 on every winner, so the 25 percent angle term was the only
  // differentiator in best-take picking and it ranked the least
  // transition highest (carbon angle 0 scored 72, edit2 angle 45 scored
  // 84, rejected c63s angle 77). Weight moved to motion, wheel and
  // flicker; pixel score saturates on real takes and the vision judge
  // (55 percent of combined) ranks realism. Angle stays reported.
  if (wheel < 10) fails.push("wheel zone still");
  if (textRisk > 55) fails.push("possible text or watermark");
  if (flicker > 78) fails.push("flicker");
  const rawScore = Math.round(motion * 0.45 + wheel * 0.3 + (100 - textRisk) * 0.1 + (100 - flicker) * 0.15);
  const score = (meanLuma < 30 || (collapseRatio < 0.55 && lateLuma < 45) || blueExcess > 22 || warmExcess > 14 || roadRedExcess > 18 || barRunFrac > 0.35 || edgeCropGate || emptyFgGate || dupRedRatio > 0.25 || darkHoleFrac > 0.10 || upperBlueFrac > 0.35 || purpleFrac > 0.008 || bottomDarkFrac > 0.08 || slabRunFrac > 0.30 || (paleUpperFrac > 0.45 && upperGrad < 4.5) || (skySat < 12 && skyLuma > 75) || (tailSat !== null && tailFrac > 0.003 && tailSat < 30) || (firstWarm > 5 && firstWarm - lateWarm > 8) || carBandGrad < 2.2 || bandDarkFrac > 0.55 || fails.includes("stills fake")) ? Math.min(rawScore, 40) : rawScore;
  return { motion, angle, wheel, textRisk, flicker, loop, meanLuma, lateLuma, collapseRatio, blueExcess, warmExcess, roadRedExcess, barRunFrac, edgeDarkFrac, edgePersist, edgeCropGate, redY, fgGrad, emptyFgGate, dupRedRatio, darkHoleFrac, minLuma, upperBlueFrac, purpleFrac, bottomDarkFrac, slabRunFrac, paleUpperFrac, upperGrad, skySat, skyLuma, tailSat, tailFrac, firstWarm, lateWarm, carBandGrad, bandDarkFrac, alignResidual, zoomRatio, affineRatio, warpRatio, morphDca: morph.dca, morphPc1: morph.pc1, morphPc12: morph.pc12, morphPc1234: morph.pc1234, edgeAlign: edge.align, edgeCv: edge.cv, grayMotion: edge.grayMotion, dcaEdgeGate, frozenEdgeGate, slowOverlayGate, grainWeaveGate, score, fails, pass: fails.length === 0,
    verdict: fails.length ? `reroll: ${fails.join(", ")}` : motion > 45 ? "strong real motion" : "real motion" };
}

export const AUDIO_CUE_SLOT =
  "Trending audio slot: add in Instagram at posting, melodic phonk or original vocal synth, " +
  "beat drop on the transition frame. Never bake copyrighted tracks.";

// ---- Learned from rejected C63S v1 (Kumail: nothing like the reel) ----
export const V1_LESSONS = [
  "v1 failed angle: rear straight-on, not rear three-quarter. Gate start frame with vision, reject side profile and straight rear hard.",
  "v1 failed duration: 6s assembled, reference beat is 12s. Two legs 4s transition + 5s drive minimum, extend drive leg, never pad with stills.",
  "v1 failed wheels: turning not readable. Wheel-zone motion gate plus prompt wheels turning with road speed, black wheels visible frame 1.",
  "v1 failed transition: legs assembled, scale change not seamless. Last frame leg 1 feeds leg 2, transition match score must pass before ship.",
  "v1 failed realism: below Porsche snow bar. Vision judge realism dimension, reroll under threshold, finish grade never rescues a weak take.",
];

// ---- Car format templates: prompt, gate spec, judge spec per format ----
export const CAR_FORMATS = {
  "model-to-real": {
    label: "Model to real transition",
    gate: "rear three-quarter angle, black wheels visible, rainy windowsill at night, diecast scale model, deep near-black charcoal paint never silver, smooth rear bumper with no license plate at all, no text, no watermark",
    judge: "diecast model becomes real car seamlessly, rear three-quarter held, wheels turning, wet night reflections, handheld imperfect, zero text",
    // Positive-only: every negation word removed. Flux primed on "plate"
    // and "silver" and produced exactly those; matte black + silence won.
    image: (car) => `Vertical phone photo at night, ${car} diecast model car on a wet wooden windowsill, rain droplets on window glass, blurred city lights behind the glass, rear three-quarter view, glowing red taillights, gloss black wheels, whole car in lower half of frame, dark moody, shallow depth of field, photorealistic`,
    video: (car) => `one continuous shot, first second the ${car} diecast model sits on the rainy windowsill rear three-quarter, then its black wheels begin turning and it rolls forward growing seamlessly into the real car same color same black wheels same angle, windowsill becomes wet night street under it, taillights bloom, rain streaks slide off frame, ends driving away rear three-quarter, ${HANDHELD_PROFILE}`,
  },
  "snow-sighting": {
    label: "Snow sighting walkaround",
    gate: "rear three-quarter angle, snow on car and ground, night or blue hour, real car not model, no text",
    judge: "real car in snow, handheld walkaround, snow detail, reflections, zero text, photoreal",
    image: (car) => `Vertical phone photo at night, ${car} parked in fresh snow, rear three-quarter view, snow on roof, streetlight glow, falling snow, dark moody, photorealistic`,
    video: (car) => `${car} in fresh snow at night, handheld phone walkaround starting close on taillight pulling back to rear three-quarter reveal, snow falling, breath of exhaust vapor, ${HANDHELD_PROFILE}`,
  },
  "tunnel-drive": {
    label: "Wet tunnel drive",
    gate: "rear three-quarter angle, wet pavement reflections, tunnel lights, black wheels, no text",
    judge: "car driving wet tunnel, wheels turning road speed, taillight reflections streaking, handheld tracking, zero text",
    image: (car) => `Vertical phone photo at night, ${car} in a wet tunnel, rear three-quarter view, glowing red taillights reflecting on wet pavement, tunnel lights streaking, dark moody, photorealistic`,
    video: (car) => `real ${car} driving wet Seattle tunnel at night, rear three-quarter handheld tracking from following car, wheels turning with road speed, reflections streaking, skyline at exit, loop framing, ${HANDHELD_PROFILE}`,
  },
  "garage-reveal": {
    label: "Garage reveal",
    gate: "front three-quarter or rear three-quarter, dark garage, single light source, no text",
    judge: "garage door or cover reveal, headlights on, dust in light beam, handheld, zero text",
    image: (car) => `Vertical phone photo, ${car} in a dark garage under a single warm light, rear three-quarter view, concrete floor reflections, dark moody, photorealistic`,
    video: (car) => `${car} in dark garage, cover slides off, headlights switch on cutting through dust, handheld push in to rear three-quarter hero, ${HANDHELD_PROFILE}`,
  },
  "rolling-shot": {
    label: "Rolling shot",
    gate: "side three-quarter rolling, road motion blur, wheels visible, golden hour or night, no text",
    judge: "rolling car, wheel spin readable, background motion blur, handheld from chase car, zero text",
    image: (car) => `Vertical phone photo at dusk, ${car} rolling on a wet highway, rear three-quarter view, motion blurred background, city lights streaking, photorealistic`,
    video: (car) => `${car} rolling shot from chase car, wheels spinning, wet highway reflections, city lights streaking past, ${HANDHELD_PROFILE}`,
  },
};
export function carFormat(id) { return CAR_FORMATS[id] || CAR_FORMATS["model-to-real"]; }

// Kill showcase formats, DhRcYJPA7q1 Descension (Dec 28). Level = rigged
// animation grammar + hand foley, plain dummy victim, detailed monster.
export const KILL_FORMATS = {
  "kill-stage": {
    label: "Monster kill showcase",
    gate: "detailed wet spiked monster, plain blocky dummy victim, dark void, circular spotlight pool, full bodies, no text except segment label",
    judge: "contact frame one no approach, grab then lift overhead limbs flailing, tear with parts separating as blocks, throw remains out of spotlight, monster alone idle hold, locked static wide camera, foley tear crunch beats on grab tear throw, no music",
    video: (monster) => `${monster} in dark void studio single spotlight pool, locked wide static camera full bodies, already gripping a plain blocky dummy victim frame one, lifts victim overhead limbs flailing, violent shake tears body apart parts separating, flings remains out of the light, stands alone breathing idle hold, hand foley roar tear crunch, no music, no text`,
  },
  "kill-pov": {
    label: "Victim POV kill",
    gate: "monster face teeth close, first person, dark void, victim arm foreground",
    judge: "POV scale explosion, head lunge, mouth teeth fill screen, shake, cut black, roar peak on lunge",
    video: (monster) => `first person victim view, ${monster} torso fills frame in darkness, head lunges down mouth opening needle teeth fill whole screen, victim arm flails foreground, violent shake, cut to black, roar and tear foley, no music, no text`,
  },
};
export const KILL_SEQUENCE = [
  "Kill 1 single victim grab-lift-tear-throw 5s, idle hold.",
  "Kill 1 POV same kill first-person, mouth fill, black.",
  "Kill 2 two victims, lift-throw first, ground smash second, parts scatter.",
  "Kill 3 helmet or head bite-off first, slower tear, head toss, final idle hold.",
].join(" ");

// Start-frame prompt rotation (Dec 27 19:55 cycle): one prompt x 4 seeds
// repeats the same failure mode; rotating three measured phrasings gives
// each round independent chances. B = shipped, G = 1:18 scale cue +
// giant droplets (65, top-down flaw), I = short minimal (92 gate lie,
// side view). None is proven; diversity is the point. Positive-only.
export function imageVariants(car) {
  return [
    carFormat("model-to-real").image(car),
    `Vertical phone photo at night, 1:18 scale ${car} diecast model car on a wet wooden windowsill, giant rain droplets on the window glass beside the tiny car, blurred city lights behind glass, rear three-quarter view with both red taillights glowing, gloss black wheels, whole car centered in lower half, dark moody, shallow depth of field, photorealistic`,
    // Scene-first (Dec 27 21:55, var O): sill/glass/city read correctly in
    // 3 of 3, angle 1 of 3; car came out small, so size cue added. The
    // minimal phrasing it replaces produced side views.
    `Rainy apartment window at night, wet wooden windowsill in the foreground, rain droplets on the glass, blurred warm city lights outside, and on the sill a large matte black ${car.replace(/^matte black /i, "")} diecast model car filling the lower half of frame, seen from rear three-quarter, both red taillights glowing, gloss black wheels, vertical phone photo, dark moody, shallow depth of field, photorealistic`,
  ];
}

// Targeted round-2 fix suffix from vision gate flags (Dec 27 22:55).
// Round 2 used one generic suffix regardless of why round 1 failed, so a
// wrong-color round got angle words and a cropped round got paint words.
// Positive-only phrasing: negation words prime Flux to draw the thing.
export function gateFixSuffix(flags) {
  const fixes = {
    badAngle: "camera behind and to the left of the car, rear and left side both visible, both red taillights glowing",
    badScene: "wet wooden windowsill and rain-covered window glass clearly visible, blurred city lights behind the glass, night",
    wrongColor: "matte black paint, deep near-black body panels",
    cropped: "whole car inside the frame with margin on every side",
    weakComposition: "car large, filling the lower half of the frame",
    highAngle: "camera low at windowsill height, level with the car",
    wing: "smooth flat trunk lid, clean sedan rear",
    wrongWheels: "gloss black wheels, black rims",
    duplicateCar: "one single diecast car alone on the sill",
    tooDark: "warm city light glow illuminating the sill, rain glass and car readable",
    plate: "smooth clean rear bumper",
    text: "clean unmarked car body and bumper",
  };
  const parts = Object.keys(fixes).filter((k) => flags?.[k]).map((k) => fixes[k]);
  return parts.length ? `, ${parts.join(", ")}`
    : ", rear three-quarter view, matte black paint, wet windowsill and rain glass clearly visible, glowing red taillights, whole car inside the frame";
}

// Transition match: last frame of leg 1 vs first frame of leg 2.
// Histogram + luminance grid similarity. 100 = identical framing/color.
export function transitionMatch(a, b, w, h) {
  if (!a || !b) return null;
  const grid = (f) => { const g = []; for (let gy = 0; gy < 8; gy++) for (let gx = 0; gx < 8; gx++) {
    let s = 0, n = 0;
    for (let y = Math.floor(gy * h / 8); y < Math.floor((gy + 1) * h / 8); y += 2)
      for (let x = Math.floor(gx * w / 8); x < Math.floor((gx + 1) * w / 8); x += 2) {
        const i = (y * w + x) * 4; s += (f[i] + f[i + 1] + f[i + 2]) / 3; n++; }
    g.push(s / Math.max(1, n)); } return g; };
  const ga = grid(a), gb = grid(b);
  const d = ga.reduce((s, v, i) => s + Math.abs(v - gb[i]), 0) / ga.length;
  return Math.max(0, Math.min(100, Math.round(100 - d * 1.6)));
}

// Specific reroll fix per judge fail, appended to the leg prompt.
export function rerollFix(judge) {
  const fixes = {
    "near-static": "strong continuous forward motion from first frame, car clearly moving, background streaming past",
    "stills fake": "real video motion, wheels turning, reflections and background changing with parallax, never a panned or zoomed still image",
    "wheel zone still": "wheels clearly turning with road speed, black wheels readable, tire rotation visible",
    "possible text or watermark": "completely clean frame, zero text zero watermark zero logo zero plate letters",
    "vision below bar": "photoreal real car, real camera footage look, wet reflections, no CGI smoothness",
    "identity morph": "same exact car same color same black wheels every frame, no wing or spoiler appearing, no body parts morphing, no license plate at all",
    "wrong environment": "rainy windowsill to wet night street only, wet pavement reflections, never studio never showroom never daylight",
    "smooth camera": "imperfect handheld phone camera with slight shake and micro corrections, never smooth orbit, never gimbal glide",
    "loop break": "end framed exactly like opening frame for seamless loop",
    "transition break": "one continuous seamless transition, diecast grows into the real car same angle same color same position, windowsill melts into wet street, never a jump cut never a morph pop never a scale snap",
    "flicker": "stable exposure, consistent lighting, no flicker no pulsing",
    "silhouette blacks": "car body readable with rim light and panel reflections, wheels and arches visible, never pure black silhouette",
    "crushed blacks": "brighter readable night exposure, lit wet street, car panels and wheels clearly visible",
    "exposure collapse": "bright blue-hour city glow held from first frame to last, clearly lit body panels and wheels in every frame, stable exposure never darkening mid-shot",
    "oversaturated blue": "neutral dusk color, warm streetlight mixed with cool night, never saturated blue wash",
    "warm color shift": "matte black car at night, deep blue-grey night sky, neutral color balance, never beige sky never burgundy paint never daytime",
    "saturated red road": "dark grey wet asphalt, only a faint red reflection under the taillights, neutral tunnel light",
    "full-width light bar": "two separate segmented red taillights with dark trunk panel between them, never a continuous light bar across the rear",
    "car cropped at frame edge": "whole car inside the frame with clear margin on every side, both taillights and nose visible, camera pulled back",
    "second car duplicate taillights": "one single car alone in frame, empty wet street beside it, no other vehicle, no second set of taillights",
    "dark hole mid-shot": "readable lit windowsill from the first frame, warm interior light on the diecast car and rain glass, exposure held through the whole transition, never a black gap between model and real car",
    "buildings dominate upper frame": "car dominates the frame, low distant skyline small behind the car, open dusk sky above, no towering facades filling the upper frame, bright rim light tracing the roofline and rear fender",
    "purple magenta reflections": "neutral wet asphalt reflections in grey and warm streetlight tones only, never purple never magenta never neon glow on the road or glass",
    "black sill band late": "windowsill melts fully into wet street by mid-shot, lit wet pavement filling the bottom of frame to the last frame, never a black band or dark slab under the car",
    "mirror glass slabs upper frame": "open dusk sky and distant low skyline above the car, soft organic background, never mirror panels never glass slabs never blank screens never vertical monoliths",
    "washed fog upper frame": "crisp detailed dusk background with readable skyline, trees and streetlights, clear air, never fog wash never blank pale haze",
    "empty foreground subject too high": "car low in frame filling lower half, taillights in lower third, only a short strip of wet road below the wheels, buildings and sky above",
    // Dec 30 06:55: the Dec 30 02:55/04:55 gates (grey sky, pale tails,
    // washed first frame, soft car) shipped without reroll fixes, so a
    // v24-type take rerolled with only its near-static fix and repeated
    // the other three flaws, burning quota. Every gate needs its fix.
    "grey daytime sky void": "deep saturated blue hour sky with a rich blue gradient above the low horizon, dusk glow held to the last frame, never grey overcast daytime sky",
    "pale pink taillights": "both segmented taillights deep saturated glowing red, strong red bloom, never pale pink washed out taillights",
    "washed first frame": "rich blue hour color already in the first frame, consistent color balance first frame to last, never a washed warm opening frame",
    "soft car band": "crisp sharp detail on the car, readable panel edges, wheel spokes and taillight segments, tack sharp focus locked on the car, never soft blurry mush",
  };
  const parts = (judge?.fails || []).map((f) => fixes[f] || fixes[Object.keys(fixes).find((k) => f.startsWith(k))]).filter(Boolean);
  return parts.length ? ` Fix: ${parts.join(", ")}.` : " Stronger motion, same car identity held, wheels turning, zero text.";
}

// Prompt lint (Dec 29 13:55): v13 leg1 prompt contradicted itself
// (camera pulled back + margin vs car filling frame width) and stacked
// night/dark words, so VACE drifted dark and cropped. Lint before any
// quota burn: contradictory framing or dark stacking fails the prompt.
export function promptLint(prompt) {
  const p = String(prompt || "").toLowerCase(), fails = [];
  const pulled = /pulled back|margin on (both|every)|whole car inside/.test(p);
  const filling = /filling (the )?(frame|lower)|fills the frame|frame width/.test(p);
  if (pulled && filling) fails.push("contradictory framing");
  const dark = (p.match(/\bnight\b|\bdark\b|\bblack\b/g) || []).length;
  if (dark >= 5) fails.push(`dark word stacking ${dark}`);
  if (/model|diecast/.test(p) && !/windowsill|window sill|sill/.test(p))
    fails.push("diecast hook missing windowsill");
  return { pass: fails.length === 0, fails, darkWords: dark };
}

// Clean a prompt the loop assembled (Jan 1 11:55): promptLint existed
// since Dec 29 but nothing called it, and the normal paths stack fix
// text onto a base that already sits at the dark-word budget. Reroll
// seenFails accumulate, so identity+environment+silhouette fixes took
// leg 1 from 4 dark words to 8, the v13 drift-dark failure. Gate
// round 2 did the same (wrongColor+wrongWheels suffix on a 4-dark
// variant) and cropped+weakComposition ordered margin and filling
// the lower half in one prompt. Base prompts pass lint untouched;
// cleaning only removes what stacking added: the filling clause
// (margin wins, crop is the hard fail), dark words past the first
// four swapped for evening/dim/ebony, missing sill appended.
export function cleanPrompt(prompt) {
  let p = String(prompt || "");
  if (!promptLint(p).pass) {
    const lower = p.toLowerCase();
    if (/pulled back|margin on (both|every)|whole car inside/.test(lower) &&
        /filling (the )?(frame|lower)|fills the frame|frame width/.test(lower))
      p = p.split(",").filter((seg) =>
        !/filling (the )?(frame|lower)|fills the frame|frame width/i.test(seg)).join(",");
    let kept = 0;
    p = p.replace(/\b(night|dark|black)\b/gi, (m) => {
      if (++kept <= 4) return m;
      const swap = { night: "evening", dark: "dim", black: "ebony" }[m.toLowerCase()];
      return m[0] === m[0].toUpperCase() ? swap[0].toUpperCase() + swap.slice(1) : swap;
    });
    if (/model|diecast/i.test(p) && !/windowsill|window sill|sill/i.test(p))
      p += ", on a rainy windowsill";
  }
  return p;
}

// Merge pixel judge with vision judge (Gemini frames vs reference spec).
// Vision is the realism authority; pixel gates stay hard fails.
// Hard vision fails by dimension, shared by pixel+vision and vision-only.
export function visionFails(vision, opts = {}) {
  const d = vision?.dims || {}, fails = [];
  // Fail closed (Dec 28 00:55): missing dims defaulted to 100, so a
  // malformed vision reply with only a score passed every dimension.
  // Finite check too (Dec 29): NaN and Infinity are typeof number and
  // every NaN comparison is false, so both passed all dims before.
  const dim = (k) => (Number.isFinite(d[k]) ? d[k] : 0);
  // Realism gated (Jan 1 09:55): realism was scored but never failed,
  // so a CGI take (realism 20, inflated score 92) passed combined 93
  // and beat a clean realism-85 take, exactly the below-Porsche-bar
  // ship this loop exists to stop. Route prompt caps studio CGI
  // realism at 45; gate under 55 like identity/wheels.
  // Transition gated only when the leg expects one (Jan 1 10:55):
  // ungated, a leg 1 take with transition 10 (visible jump cut, the
  // exact failure the model-to-real format exists to avoid) passed
  // combined 94 and beat a clean transition-85 take at 92. Drive
  // leg has no transition, so the caller passes expectTransition
  // from shot.leg/format and leg 2 is never false-failed.
  if (!vision || !Number.isFinite(vision.score) || vision.score < 55 || vision.score > 100 || dim("angle") < 50 || dim("wheels") < 55 || dim("realism") < 55)
    fails.push("vision below bar");
  if (opts.expectTransition && dim("transition") < 55) fails.push("transition break");
  if (dim("identity") < 55) fails.push("identity morph");
  if (dim("environment") < 45) fails.push("wrong environment");
  if (dim("camera") < 40) fails.push("smooth camera");
  if (vision?.text !== false || dim("textFree") < 70) fails.push("possible text or watermark");
  return [...new Set(fails)];
}

// Sanitize a vision model reply before anyone trusts its score
// (Jan 1 08:55): route caps only fired on extreme dims (identity
// <=30) while visionFails fails identity under 55, so a morph take
// (identity 40, score 92) kept combined 93 and beat a clean
// identity-60 take at 81 in best-take picking among failed attempts,
// then chained its morphing last frame into leg 2. Missing dims
// defaulted to 100 in the route caps the same way. Now: every score
// and dim is clamped 0-100, non-finite or missing reads 0, text
// reads true unless exactly false, and any dim under its
// visionFails threshold caps the score at 40-45, so a failing take
// can never outrank a cleaner one on score alone.
export function sanitizeVision(out, mode, opts = {}) {
  const clamp = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : 0);
  if (!out || typeof out !== "object") return out;
  if (mode === "clip") {
    const dims = {};
    for (const k of ["angle", "wheels", "realism", "transition", "identity", "environment", "camera", "textFree"])
      dims[k] = clamp(out.dims?.[k]);
    let cap = 100;
    if (out.text !== false || dims.textFree < 70) cap = Math.min(cap, 40);
    if (dims.realism < 55) cap = Math.min(cap, 40);
    if (opts.expectTransition && dims.transition < 55) cap = Math.min(cap, 40);
    if (dims.identity < 55) cap = Math.min(cap, 40);
    if (dims.environment < 45) cap = Math.min(cap, 40);
    if (dims.camera < 40) cap = Math.min(cap, 45);
    if (dims.wheels < 55) cap = Math.min(cap, 45);
    if (dims.angle < 50) cap = Math.min(cap, 45);
    return { ...out, dims, text: out.text === false ? false : true,
      score: Math.min(clamp(out.score), cap) };
  }
  if (Array.isArray(out.scores)) {
    const scores = out.scores.map((sc, i) => Math.min(clamp(sc),
      out.text?.[i] || out.plate?.[i] ? 40 : 100, out.wrongColor?.[i] ? 45 : 100,
      out.badAngle?.[i] ? 30 : 100, out.badScene?.[i] ? 35 : 100,
      out.cropped?.[i] ? 45 : 100, out.weakComposition?.[i] ? 55 : 100,
      out.highAngle?.[i] ? 35 : 100, out.wing?.[i] ? 40 : 100,
      out.wrongWheels?.[i] ? 45 : 100, out.duplicateCar?.[i] ? 30 : 100,
      out.tooDark?.[i] ? 40 : 100));
    return { ...out, scores, best: scores.indexOf(Math.max(...scores)) };
  }
  return out;
}

export function combineJudge(pixel, vision, opts = {}) {
  // Clamp vision score to 0..100 (Dec 29): a hallucinated 150 or NaN
  // used to inflate the combined score the best take picker compares.
  const vScore = Number.isFinite(vision?.score)
    ? Math.max(0, Math.min(100, vision.score)) : 0;
  if (!pixel) return vision ? { ...vision, score: vScore,
    pass: visionFails(vision, opts).length === 0, fails: visionFails(vision, opts),
    verdict: vision.why || "" } : null;
  // Vision down is unverified, never a pass (Dec 28 00:55): pixel gates
  // cannot see realism, identity morph, or plate gibberish, yet a clean
  // pixel score used to ship as judge-passed. Caller keeps the take
  // without rerolling (reroll would burn quota on a judge outage).
  if (!vision) return { ...pixel, unverified: true, pass: false,
    fails: [...new Set([...pixel.fails, "vision unavailable"])],
    verdict: "unverified: vision judge unavailable, pixel gates only" };
  const fails = [...pixel.fails, ...visionFails(vision, opts)];
  const score = Math.round(pixel.score * 0.45 + vScore * 0.55);
  return { ...pixel, vision: vScore, visionDims: vision.dims || null,
    score, fails: [...new Set(fails)], pass: fails.length === 0,
    verdict: fails.length ? `reroll: ${[...new Set(fails)].join(", ")}` : (vision.why || pixel.verdict) };
}

// Editor stack (reel DhfqWZ6BjiU, Dec 29): five visible bots finish the
// edit while video generates. Free routes only, hard $0: ElevenLabs in
// the reel maps to Openverse + earshot here, never a billed key.
export const EDITOR_STACK = [
  { id: "cutter", label: "Cutter", job: "dead air and filler cut", free: "ffmpeg silencedetect + word gaps" },
  { id: "captions", label: "Captions", job: "word by word karaoke captions", free: "faster-whisper word timestamps" },
  { id: "motion", label: "Motion", job: "number and graphic overlays", free: "canvas code motion render" },
  { id: "sound", label: "Sound", job: "sound effects on action beats", free: "Openverse + Real Sound + earshot verify" },
  { id: "reference", label: "Reference", job: "watch reference, note style, match it", free: "frames + transcript style sheet" },
];
export const EDITOR_RULES = [
  "Show the crew working: labeled bar per bot, tick when its pass lands, never a blank spinner.",
  "Before and after numbers on screen: duration cut, judge score climb, takes rerolled.",
  "Captions karaoke: current word accent, top center, only where speech or hook needs it; zero-text formats override.",
  "One prompt in, finished edit out. Tool names are crew labels, never homework for the user.",
];

// Motion agents (reel Dhgr4EbtuzA, Dec 29): one key, titles/light/color/
// sound each get their own agent, empty timeline in, finished film out.
// Each agent owns one visible timeline track that fills while generating.
export const MOTION_AGENTS = [
  { id: "titles", label: "Titles", track: "T1", job: "giant word per scene, hook and CTA type", free: "canvas code motion overlays" },
  { id: "light", label: "Light", track: "L1", job: "glow, light streaks, vignette, exposure", free: "canvas grade + judge exposure gate" },
  { id: "color", label: "Color", track: "C1", job: "grade, scopes, blue and silhouette check", free: "judge blueExcess + silhouette gates" },
  { id: "sound", label: "Sound", track: "A1", job: "beat cuts, waveform, effects on action", free: "Openverse + Real Sound + earshot verify" },
];
export const MOTION_RULES = [
  "Empty timeline first: sparse tracks readable in one frame, then density fills in seconds, never a progress bar alone.",
  "One agent one layer: titles, light, color and sound tracks fill at their own pace while the preview flashes the finished film.",
  "Editor disappears at the end: finished film full screen, logo hold, no export dialog.",
  "Launch slogan assembles one giant word per real clip. Real clips only, never stills fake.",
];

// MCP editor bridge (reel Dg0I7FGBEan @theaidop, Dec 29): Claude edits
// inside DaVinci/Premiere via MCP, one spoken instruction, watch it cut.
// Honest cost: Resolve Studio and Premiere are paid apps, connector free.
// Vima free route: same duplicate-timeline safety built into the editor,
// agent edits only the duplicate, original locked and restorable, $0.
export const MCP_BRIDGE = [
  { id: "davinci", label: "DaVinci Resolve", setup: "Claude desktop, then File, Setup AI Assistants, Claude, install extension, permission Always allow", cost: "Resolve Studio 21.1+ paid app, connector free" },
  { id: "premiere", label: "Premiere Pro", setup: "Free MCP connector .mcpb from GitHub, double click into Claude, Window, Extensions, MCP Bridge, start", cost: "Premiere paid app, connector free" },
  { id: "vima", label: "Vima editor", setup: "Duplicate timeline, say remove pauses and repeat takes, watch the duplicate cut", cost: "free, no card, original locked" },
];
export const MCP_RULES = [
  "Duplicate timeline always: agent edits the copy, original stays locked and restorable in one tap.",
  "One instruction, visible work: pauses and repeat takes dropped on the duplicate while user watches, never a blank spinner.",
  "Permission explicit: Always allow only inside the duplicate, never on the original file.",
  "Setup shown as numbered steps with app and version, cost named plainly, paid app never sold as free.",
];

// Footage sourcing (reel DhkYy3JCMqG @chrismansour__, Dec 30): pro
// filmmaker mixes own shots with sourced clips. Inspiration first,
// then search the archive that matches the look. Hard $0: Artgrid is
// paid, listed for honesty, never billed to Kumail.
export const FOOTAGE_SOURCES = [
  { id: "cosmos", label: "1. Cosmos", job: "inspiration only, algorithm surfaces the idea", free: "cosmos.so free, color and visual search, save collections" },
  { id: "destockd", label: "2. Destockd", job: "old grainy film style, 20th century archive", free: "destockd.com 41k public domain FedFlix shots, CLIP search, one click download, verify rights per clip" },
  { id: "artgrid", label: "3. Artgrid", job: "reliable 4K commercial footage", free: "paid, pro key or credits only, never Kumail card" },
  { id: "youtube", label: "+ YouTube", job: "specific clip or soundbite", free: "reference and soundbite hunt, rights check before reuse" },
];
export const FILMMAKER_RULES = [
  "Mix own shots with sourced clips: generated hero shot plus real sourced texture beats all generated.",
  "Inspiration before search: moodboard algorithm first, then archive search for the exact look, never prompt blind.",
  "One numbered source per beat, black pill label top center, spoken name matches on screen name.",
  "Answer the repeated DM: caption names the demand, hook promises the list, follow CTA only at end.",
  "Talking head proof: editor timeline visible behind speaker, mic in hand, face fills frame, no studio polish needed.",
];

// UGC marketing (reel DhjxsbVzieS @launchwithlee, Dec 30): two-speaker
// contrast hook, objection kill, proof card per claim, keyword CTA.
// 20k views, 206 comments on a 1.8k account: the funnel is the format.
// Honesty gate: income claims in the reel are unverified promotion.
// Vima proof is a real clip plus judge score, never staged payouts.
export const UGC_MARKETING = [
  { id: "contrast-hook", label: "Contrast hook", job: "relatable pain plus number on screen, first 3 seconds", rule: "persistent top hook text, money or result figure in accent color, karaoke captions low center" },
  { id: "objection-kill", label: "Objection kill", job: "name the scams viewer expects, disown before pitch", rule: "not X, not Y, not a course; meme insert cards over blurred talking head" },
  { id: "proof-card", label: "Proof card per claim", job: "receipt pops top-left while faces stay on screen", rule: "one card per claim: result, app, list, prompt; real screenshots only, never staged balances" },
  { id: "two-step", label: "Two steps max", job: "free tool one, free AI prompt two, submit", rule: "show the exact prompt card, variation count and length cap named" },
  { id: "keyword-cta", label: "Keyword CTA", job: "comment keyword gates the workflow asset", rule: "save ask mid-video, keyword text held last 5 seconds, caption repeats keyword plus disclosure" },
  { id: "daily-journey", label: "Daily journey series", job: "account is a progress bar toward a named goal", rule: "bio states goal, every reel is an episode, prop continuity for feed recognition" },
];
export const UGC_RULES = [
  "Two speakers beat monologue: one asks the viewer question, other answers, feels unscripted.",
  "Specific numbers everywhere: result, price range, length range, count; vague claims do not convert.",
  "Low input promise named early: phone plus one hour, free entry removes the last objection.",
  "Never promise earnings or fake proof: Vima shows real generated clip, judge score, quota limits named.",
  "Partner or paid relationship disclosed in caption hashtag, product named on screen.",
];

// SFX separation (reel DhgTgIUzbfM @buck.the.aikami, Dec 31): AI video
// bakes music into the shot. Never reroll a perfect shot for bad audio.
// Strip baked music by stem separation, audit scene sounds on a
// spectrogram, rebuild lost effects crisp, add chosen music as its own
// track. Film principle: dialogue, effects, score always separate.
// Free only: Demucs (open source) or ffmpeg spectrogram audit, Openverse
// and Real Sound effects, earshot listen-back. No paid Epidemic or
// Higgsfield audio subscription, never billed to Kumail.
export const SFX_TRACKS = [
  { id: "dialogue", label: "DIA", job: "voice and dialogue only, never under baked music", free: "Demucs vocal stem, faster-whisper timing" },
  { id: "effects", label: "SFX", job: "scene sounds rebuilt crisp, placed on the action frame", free: "Openverse + Real Sound, frame accurate cues" },
  { id: "score", label: "MUS", job: "chosen real or trending music, separate track, ducked under dialogue", free: "IG library at posting or Openverse, never AI baked" },
];
export const SFX_RULES = [
  "Perfect shot, bad baked music: separate stems, never reroll the shot.",
  "Spectrogram audit before mix: every scene sound must belong to a visible action, orphans get cut or rebuilt.",
  "Lost effects rebuilt crisp from library sounds, placed frame accurate on the action, /sfx cue per hit.",
  "Dialogue, effects, score stay three tracks to export. One baked track fails the judge.",
  "Chosen music only: real, trending, or licensed free. AI baked music never ships as the score.",
  "Listen back clean before post: no edit clicks, glitches, or stem bleed, earshot verify.",
];

// Frame accurate cue: action frame in, placement seconds out.
export function sfxCueAtFrame(frame, fps) {
  if (!Number.isFinite(frame) || !Number.isFinite(fps) || fps <= 0) return null;
  return Math.round((frame / fps) * 1000) / 1000;
}

// SFX audit gate for the quality loop. Input describes the mix as built:
// bakedMusic (AI music fused into the clip track), tracks present,
// cues placed vs their action frames, click/glitch count, listenBack.
// Fails closed: unknown or missing separation never passes.
export function sfxAudit(mix = {}) {
  const fails = [], fixes = [];
  const tracks = mix.tracks || {};
  if (mix.bakedMusic) { fails.push("baked AI music"); fixes.push("stem separate with Demucs, keep shot, rebuild score track"); }
  for (const t of SFX_TRACKS) {
    if (!tracks[t.id]) { fails.push(`missing ${t.id} track`); fixes.push(`build separate ${t.id} track: ${t.free}`); }
  }
  for (const cue of mix.cues || []) {
    const want = sfxCueAtFrame(cue.frame, cue.fps);
    if (want === null || !Number.isFinite(cue.placedSec) || Math.abs(cue.placedSec - want) > 0.5 / cue.fps) {
      fails.push(`cue off frame: ${cue.label || "sfx"}`);
      fixes.push(`place ${cue.label || "sfx"} at frame ${cue.frame} (${want}s)`);
    }
  }
  if ((mix.clicks || 0) > 0) { fails.push("edit clicks or glitches"); fixes.push("fade every join 5ms, re-render, listen back"); }
  if (!mix.listenBack) { fails.push("no listen back verify"); fixes.push("earshot listen back full clip before post"); }
  return { pass: fails.length === 0, fails: [...new Set(fails)], fixes: [...new Set(fixes)],
    verdict: fails.length ? `fix audio, keep shot: ${[...new Set(fails)].join(", ")}` : "dialogue/effects/score separate, cues on frame, clean" };
}

export const GENERATION_PLAN = {
  driver: "v17 next: v16 crop kept (redY 0.629 fixed), shrink building mass in depth, windowsill slab foreground at diecast scale, rim light on car, kill frames 5-16 dark hole; leg2 only after leg1 own-eyes pass",
  identity: "same exact matte black sedan, segmented tails, black wheels, blank trunk, no second car",
  decode: "alpha sweep 0/0.25/0.5/0.75/1 plus restandardised, pick collapse ratio with mean luma>=25",
  enginesFree: ["Kaggle VACE 1.3B depth", "HF ZeroGPU Wan2.2 Lightning token", "Wan2.2 TI2V-5B Kaggle", "LTX/FramePack fallback"],
  loraSmoke: "100 steps Wan2.1-1.3B rank16 Kaggle T4, then base-vs-LoRA judge before serving",
};

// Single-take notice (Jan 1 14:55): main Generate said "Done" even when
// judge verdict was reroll (text/stills fake capped 40) and judge was
// never saved to Library. Honest label + saved verdict, no quota burn.
export function takeNotice(judge, extra = "") {
  if (!judge) return `Saved to your library, judge unverified (judge unavailable).${extra}`;
  const s = `Judge ${judge.score ?? judge.motion}/100 (${judge.verdict}).`;
  if (judge.pass) return `Done. ${s} Saved to your library.${extra}`;
  if (judge.unverified) return `Saved to your library, judge unverified. ${s}${extra}`;
  return `Saved to your library but below judge bar, not postable, reroll recommended. ${s}${extra}`;
}
export function judgeMeta(judge) {
  return judge ? { motion: judge.motion, score: judge.score ?? judge.motion,
    pass: !!judge.pass, unverified: !!judge.unverified, verdict: judge.verdict,
    fails: judge.fails || [] } : null;
}

// Library label (Jan 1 18:55): card showed only "Judge <motion>", so a
// capped-40 text/stills fake read like any other scored take, derived
// clips showed "Judge undefined" (score, no motion), and unjudged
// agent/OpenRouter takes showed nothing at all. State the verdict.
export function judgeLabel(judge) {
  if (!judge) return " · Judge unverified (no verdict saved)";
  const s = judge.score ?? judge.motion ?? 0;
  if (judge.pass) return ` · Judge ${s}/100 pass`;
  if (judge.unverified) return ` · Judge ${s}/100 unverified`;
  return ` · Judge ${s}/100 below bar, not postable`;
}

// Derived outputs inherit the worst source verdict (Jan 1 17:55):
// remix, scene stitch and film stitch saved no judge at all, so a
// below-bar or unverified take became a clean "done" library item
// just by being remixed or stitched. Worst source wins: any real
// fail makes the derived clip a fail at that score, else any
// missing/unverified source makes it unverified, else it passes at
// the lowest source score. Never upgrades a take.
export function derivedJudge(sources) {
  const list = (sources || []).map((s) =>
    s?.judge ?? (s && ("pass" in s || "verdict" in s || "score" in s) ? s : null));
  if (!list.length) return { score: 0, motion: 0, pass: false, unverified: true,
    fails: ["no source judge"], verdict: "unverified: no source clip judge" };
  const scoreOf = (j) => j?.score ?? j?.motion ?? 0;
  const failed = list.map((j, i) => ({ j, i })).filter(({ j }) => j && !j.pass && !j.unverified);
  if (failed.length) {
    const worst = failed.reduce((a, b) => (scoreOf(b.j) < scoreOf(a.j) ? b : a));
    const fails = failed.flatMap(({ j, i }) =>
      (j.fails?.length ? j.fails : [j.verdict || "below judge bar"]).map((f) => `source ${i + 1}: ${f}`));
    return { score: scoreOf(worst.j), motion: worst.j.motion ?? scoreOf(worst.j),
      pass: false, unverified: false, fails,
      verdict: `reroll: inherited from source ${worst.i + 1}, ${fails.join(", ")}` };
  }
  const unverified = list.map((j, i) => ({ j, i })).filter(({ j }) => !j || j.unverified);
  if (unverified.length) return { score: Math.min(...list.map(scoreOf)), motion: 0,
    pass: false, unverified: true,
    fails: unverified.map(({ i }) => `source ${i + 1}: judge unavailable`),
    verdict: `unverified: source ${unverified.map(({ i }) => i + 1).join(", ")} judge-unverified` };
  const min = Math.min(...list.map(scoreOf));
  return { score: min, motion: min, pass: true, unverified: false, fails: [],
    verdict: `pass: all ${list.length} source clip${list.length > 1 ? "s" : ""} judge-passed, lowest ${min}/100` };
}

// Single Generate reroll (Jan 1 15:55): Film and pack rerolled judge
// fails once, main Generate only said "reroll recommended" and kept
// the below-bar take. Same rule everywhere: one reroll on a real
// judge fail with a generic fix (rerollFix is car-specific), never
// on judge outage, keep the passing or higher-scored take.
export const GENERIC_FIX = " Fix: strong continuous physical motion in every second, real video motion with parallax, same subject and identity every frame, photoreal real camera footage, imperfect handheld camera, completely clean frame, zero text zero watermark zero logo.";
// Reroll suffix by subject (Jan 2 04:55): main Generate always used
// GENERIC_FIX, so a car take failing cropped/pale-taillights rerolled
// without the framing/taillight words that fix exactly that, repeating
// the flaw on scarce quota (Jan 2 compare: 3 of 4 cropped). Car prompts
// get the per-fail rerollFix; other subjects keep the generic fix plus
// subject-neutral versions of the generic gates.
export function rerollSuffix(judge, prompt) {
  const p = String(prompt || "").toLowerCase();
  if (/\b(car|sedan|coupe|taillights?|wheels?)\b/.test(p)) return rerollFix(judge);
  const neutral = {
    "near-static": "strong continuous physical motion from the first frame",
    "stills fake": "real video motion with parallax, never a panned or zoomed still image",
    "possible text or watermark": "completely clean frame, zero text zero watermark zero logo",
    "identity morph": "same exact subject and identity every frame, nothing morphing",
    "smooth camera": "imperfect handheld phone camera with slight shake, never a smooth glide",
    "flicker": "stable exposure, consistent lighting, no flicker",
    "crushed blacks": "brighter readable exposure, subject clearly visible every frame",
    "exposure collapse": "stable exposure held first frame to last, never darkening mid-shot",
    "vision below bar": "photoreal real camera footage, no CGI smoothness",
  };
  const parts = (judge?.fails || [])
    .map((f) => neutral[f] || neutral[Object.keys(neutral).find((k) => f.startsWith(k))])
    .filter(Boolean);
  return parts.length ? ` Fix: ${parts.join(", ")}.` : GENERIC_FIX;
}
export function shouldReroll(judge) {
  return !!judge && !judge.pass && !judge.unverified;
}
export function betterTake(first, retry) {
  if (!retry) return first;
  const a = first?.judge, b = retry?.judge;
  if (!a) return b ? retry : first;
  if (!b) return first;
  if (b.pass && !a.pass) return retry;
  if (!!b.pass === !!a.pass && (b.score ?? b.motion ?? 0) > (a.score ?? a.motion ?? 0)) return retry;
  return first;
}

// Pack zip verdict (Jan 1 19:55): downloadAgentPack shipped caption,
// checklist and shot mp4s with zero judge info, so below-bar or
// unverified legs (and packs missing legs) downloaded as a clean
// postable pack; the verdict lived only in the transient notice.
// The zip now carries judge-report.txt and the checklist opens with
// a do-not-post warning unless every leg passed and none is missing.
export function packJudgeReport(done, totalLegs) {
  const list = done || [];
  const total = totalLegs ?? list.length;
  const lines = list.map((d, i) => {
    const j = d?.judge;
    if (!j) return `shot-${i + 1}.mp4: judge unverified (no verdict saved), not claimed passed`;
    const s = j.score ?? j.motion ?? 0;
    if (j.pass) return `shot-${i + 1}.mp4: judge ${s}/100 pass`;
    if (j.unverified) return `shot-${i + 1}.mp4: judge ${s}/100 unverified (${j.verdict || "judge unavailable"}), not claimed passed`;
    return `shot-${i + 1}.mp4: judge ${s}/100 below bar, not postable (${(j.fails || []).join(", ") || j.verdict || "reroll"})`;
  });
  const missing = Math.max(0, total - list.length);
  if (missing) lines.push(`missing: ${missing} of ${total} legs never finished, pack incomplete`);
  const allPassed = list.length > 0 && missing === 0 && list.every((d) => d?.judge?.pass);
  const header = allPassed
    ? `All ${total} legs judge-passed.`
    : "DO NOT POST AS PASSED: this pack has below-bar, unverified or missing legs (see below). Reroll or finish those legs first.";
  return { allPassed, report: `${header}\n${lines.join("\n")}\n` };
}
