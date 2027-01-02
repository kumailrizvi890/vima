"""Base vs Vima-1 LoRA, same prompts and seeds. Pixel judge plus sheets.

Scores each clip on sampled frames: motion (mean frame delta), luma
(black clip detector, the VACE legs failed at luma 0.2), frozen share
(near static frame pairs), sharpness (mean gradient) and flicker (frame
luma swing). Winner is a composite score, never raw motion: morphing and
flicker produce the biggest frame deltas, so motion alone crowned the
worst clips. Same prompt file names in both folders pair up
for a win count. LoRA ships only if it beats base here and on own eyes
from the contact sheets, else more training or better data.

Usage:
  python3 model/judge_compare.py base/ lora/ [--out compare] [--json]
Generate clips per PROMPTS below on free GPU first, same seed both sides,
file names 00.mp4, 01.mp4, ... in each folder.
"""
import argparse
import hashlib
import json
import math
import os
import subprocess
import sys
import tempfile

# Reference-level specs, not fragments. Jan 1 own-eyes audit of the
# first compare: fragment prompts drifted (neon street became a red
# close-up of a woman, Seattle skyline lost the Space Needle, car
# prompts grew a wing, badge, gibberish plate and extra cars) and
# cast gates mislabelled prompt-faithful saturation as decode cast
# because the prompt never stated its color intent. Each prompt now
# carries composition, camera, color intent and exclusions, so the
# judge's prompt-relative gates measure the clip, not the prompt.
# Jan 2 car compare (notebook147142610b, sheets own-eyes): even
# 'whole car in frame' rendered cropped one-taillight close-ups in
# 3 of 4 clips, car exiting frame; only lora snow held whole car
# (straight rear, unlit lights). T2V reads 'whole car' as subject
# not framing, so car prompts now demand wide/far/small/margin and
# the negative bans close-up/partial/cut-off. Unproven until rerun.
PROMPTS = [
    "photoreal vertical video, one matte black sports sedan only, "
    "wide shot from far back, whole car small in frame with "
    "empty margin on all sides, rear three-quarter angle held, both red "
    "taillights and one side visible, black wheels turning, wet "
    "night street reflections, imperfect handheld phone camera at "
    "taillight height, neutral color, no text",
    "photoreal vertical video, one dark sports car only, whole car "
    "small in frame with empty snow margin on all sides, rear "
    "three-quarter angle, both taillights visible, "
    "parked in falling snow at dusk, snow on the roof and ground, "
    "imperfect handheld phone walkaround, neutral color, no text",
    "photoreal vertical video, rainy Seattle street at night, wet "
    "pavement with red and blue neon reflections, storefronts and "
    "streetlights, no people close to camera, slow dolly in, "
    "handheld phone camera, no readable text",
    "photoreal vertical video, a kid eating food dramatically at a "
    "table, warm restaurant light, cinematic close up, natural skin "
    "tones, shallow depth of field, slow push in",
    "photoreal vertical video, astronaut in dark suit standing on "
    "pale sand under smoky night sky, slow dolly in, cinematic, "
    "neutral color",
    "photoreal vertical video, Seattle skyline with the Space "
    "Needle clearly visible at blue dusk, city lights turning on, "
    "slow orbit, cinematic wide shot, no text",
]


def probe_duration(mp4):
    """Clip length in seconds via ffprobe, None if unreadable."""
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", mp4], check=False, capture_output=True, text=True)
    try:
        d = float(r.stdout.strip())
        return d if d > 0 else None
    except (ValueError, AttributeError):
        return None


def sample_fps(duration, max_frames=90):
    """Sampling rate that covers the WHOLE clip. Motion thresholds were
    calibrated at fps=3 (Porsche bar 25.3), so keep 3fps up to 30s and
    only spread thinner past that. The old fixed 18-frame cap sampled
    just the first 6s: a 12s clip dying at 6s scored 96 with collapse
    ratio 0.996 because the judge never saw the dead half."""
    if not duration or duration <= max_frames / 3.0:
        return 3.0
    return max_frames / duration


def sheet(mp4, out):
    # Four frames spread over the whole clip. The old select picked
    # frames 0/16/32/48, which at 12-16fps is only the first 3-4s, so
    # the own-eyes sheet hid late collapse/morph too, and short clips
    # under 49 frames produced no full tile at all.
    duration = probe_duration(mp4)
    if duration:
        vf = f"fps={3.9 / duration:.6f},scale=256:-1,tile=4x1"
    else:
        vf = ("select='eq(n\\,0)+eq(n\\,16)+eq(n\\,32)+eq(n\\,48)',"
              "scale=256:-1,tile=4x1")
    subprocess.run(["ffmpeg", "-y", "-i", mp4, "-vf", vf,
                    "-frames:v", "1", out], check=False, capture_output=True)


def _warp_ratio(a, b, w=64, h=64):
    """Best affine+perspective alignment of b onto a, residual/base.

    A Ken Burns / 2.5D still is one image under a global warp, so
    alignment explains nearly all frame change (ratio near 0). Real
    handheld footage has parallax and subject motion no global warp
    explains (ratio high). Similarity-only alignment (scale+shift+
    rotation) was evaded Dec 31: perspective and anisotropic warps of
    the Porsche cover scored stills_ratio 0.90/0.88, above real
    winners, at 58-69 points. Coordinate-descent refinement over
    affine (a,b,c,d,dx,dy) + perspective (px,py) from a coarse
    scale/shift grid drops those stills to 0.33/0.22 while real
    winners stay 0.55+ and rejected real takes 0.56+. None when
    frames barely differ (static gate owns that case)."""
    base = sum(abs(x - y) for x, y in zip(a, b)) / (w * h)
    if base < 2:
        return None
    cx, cy = (w - 1) / 2, (h - 1) / 2
    pts = [(x, y) for y in range(0, h, 2) for x in range(0, w, 2)]

    def err(p):
        A, B, C, D, dx, dy, px, py = p
        total, n = 0.0, 0
        for x, y in pts:
            u, v = x - cx, y - cy
            den = 1.0 + px * u / 32.0 + py * v / 32.0
            if den < 0.3:
                continue
            sx = cx + (A * u + B * v) / den + dx
            sy = cy + (C * u + D * v) / den + dy
            x0, y0 = int(math.floor(sx)), int(math.floor(sy))
            if x0 < 0 or x0 >= w - 1 or y0 < 0 or y0 >= h - 1:
                continue
            fx, fy = sx - x0, sy - y0
            i = y0 * w + x0
            val = (b[i] * (1 - fx) * (1 - fy) + b[i + 1] * fx * (1 - fy)
                   + b[i + w] * (1 - fx) * fy + b[i + w + 1] * fx * fy)
            total += abs(a[y * w + x] - val)
            n += 1
        return total / n if n >= len(pts) * 0.5 else base * 2

    p = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0]
    best = err(p)
    for s in (0.75 + 0.05 * k for k in range(12)):
        for dx in range(-8, 9, 4):
            for dy in range(-8, 9, 4):
                q = [s, 0.0, 0.0, s, float(dx), float(dy), 0.0, 0.0]
                e = err(q)
                if e < best:
                    best, p = e, q
    steps = [0.04, 0.04, 0.04, 0.04, 2.0, 2.0, 0.08, 0.08]
    for _ in range(6):
        improved = False
        for i in range(8):
            for sign in (1, -1):
                q = list(p)
                q[i] += sign * steps[i]
                e = err(q)
                if e < best - 1e-9:
                    best, p, improved = e, q, True
        if not improved:
            steps = [s / 2 for s in steps]
    return best / base


def stills_ratio(grays):
    """Median warp ratio over clip thirds. First-vs-last alone misses
    a long pan (shift past the search range); thirds keep each segment
    inside it. Measured Dec 31 (affine+perspective): pan still 0.08,
    zoom 0.28, perspective warp 0.33, anisotropic warp 0.22, real
    winners 0.55-0.90, rejected real takes 0.56-0.87. Median, so one
    still-like segment cannot cap a real clip and a half-still clip
    still trips on two segments."""
    n = len(grays)
    if n < 6:
        return None
    ratios = []
    for i, j in ((0, n // 3), (n // 3, 2 * n // 3), (2 * n // 3, n - 1)):
        r = _warp_ratio(grays[i], grays[j])
        if r is not None:
            ratios.append(r)
    if len(ratios) < 2:
        return None
    ratios.sort()
    return round(ratios[len(ratios) // 2], 3)


def tile_ratio(grays, w=64, h=64):
    """Median per-tile best-shift residual/base over clip thirds.

    A layered parallax still is locally just shifted copies of one
    image, so 16px tiles align under a plain shift even when no
    global warp explains the whole frame. Measured Dec 31: parallax
    + hard handheld shake (motion 10.8, past the handheld floor)
    tile_ratio 0.44, other parallax/shake stills 0.37-0.53, real
    winners 0.62-0.69, rejected real takes 0.51-0.72. Only paired
    with near-constant mean luma (flicker < 6; stills <= 2.3, real
    takes >= 11.9) in clip_score, so a smooth real take is safe."""
    n = len(grays)
    if n < 6:
        return None
    ratios = []
    for i, j in ((0, n // 3), (n // 3, 2 * n // 3), (2 * n // 3, n - 1)):
        a, b = grays[i], grays[j]
        for ty in range(0, h, 16):
            for tx in range(0, w, 16):
                pts = [(x, y) for y in range(ty, ty + 16, 2)
                       for x in range(tx, tx + 16, 2)]
                base = sum(abs(a[y * w + x] - b[y * w + x])
                           for x, y in pts) / len(pts)
                if base < 2:
                    continue

                def err(dx, dy):
                    tot, cnt = 0.0, 0
                    for x, y in pts:
                        sx, sy = x + dx, y + dy
                        if 0 <= sx < w and 0 <= sy < h:
                            tot += abs(a[y * w + x] - b[sy * w + sx])
                            cnt += 1
                    return tot / cnt if cnt >= len(pts) * 0.6 else 1e9

                best, bs = err(0, 0), (0, 0)
                for dy in range(-8, 9, 2):
                    for dx in range(-8, 9, 2):
                        e = err(dx, dy)
                        if e < best:
                            best, bs = e, (dx, dy)
                for dy in (bs[1] - 1, bs[1], bs[1] + 1):
                    for dx in (bs[0] - 1, bs[0], bs[0] + 1):
                        e = err(dx, dy)
                        if e < best:
                            best = e
                ratios.append(best / base)
    if len(ratios) < 8:
        return None
    ratios.sort()
    return round(ratios[len(ratios) // 2], 3)


def _normalized(grays):
    """Per-frame z-scored grays: global gain/offset drift removed."""
    out = []
    for g in grays:
        m = sum(g) / len(g)
        sd = (sum((x - m) ** 2 for x in g) / len(g)) ** 0.5 or 1.0
        out.append([128.0 + (x - m) / sd * 32.0 for x in g])
    return out


def _box_blur(vals, w=64, h=64, r=4):
    """Box blur via integral image, edge replicated."""
    pw, ph = w + 2 * r, h + 2 * r
    sat = [0.0] * ((pw + 1) * (ph + 1))
    for y in range(ph):
        sy = min(max(y - r, 0), h - 1)
        row = 0.0
        for x in range(pw):
            sx = min(max(x - r, 0), w - 1)
            row += vals[sy * w + sx]
            sat[(y + 1) * (pw + 1) + x + 1] = sat[y * (pw + 1) + x + 1] + row
    area = float((2 * r + 1) ** 2)
    out = []
    for y in range(h):
        for x in range(w):
            x0, y0, x1, y1 = x, y, x + 2 * r + 1, y + 2 * r + 1
            out.append((sat[y1 * (pw + 1) + x1] - sat[y0 * (pw + 1) + x1]
                        - sat[y1 * (pw + 1) + x0] + sat[y0 * (pw + 1) + x0])
                       / area)
    return out


def _local_normalized(grays):
    """Per-pixel local contrast normalization, radius 4, eps 8.

    Spatially varying gain (vignette breathing, gradient sweep,
    opposite-gain halves) is locally just a smooth multiplier, so
    (x - local mean) / (local std + 8) removes it while real
    subject motion survives. Scaled x200 so tile_ratio's base
    threshold matches the Dec 31 calibration."""
    out = []
    for g in grays:
        vals = [float(x) for x in g]
        mean = _box_blur(vals)
        sq = _box_blur([x * x for x in vals])
        out.append([128.0 + 200.0 * (x - m) / (max(s - m * m, 0.0) ** 0.5 + 8.0)
                    for x, m, s in zip(vals, mean, sq)])
    return out


def delta_corr(grays):
    """Median correlation of consecutive frame deltas, r=2 blurred.

    Injected temporal noise (low-frequency blotch/grain overlay on a
    still) is uncorrelated frame to frame, so consecutive deltas
    anti-correlate hard: measured Dec 31 blotch fakes -0.37 to -0.48
    on blurred frames while real winners measure -0.18 to +0.07 and
    rejected real takes -0.23/+0.31, because real subject motion
    keeps pushing pixels the same way across sampled frames. Blur
    first so pixel grain and compression noise do not dominate the
    correlation; grain at judge scale is caught by the denoised
    tile ratio instead. None under 4 frames."""
    if len(grays) < 4:
        return None
    blurred = [_box_blur([float(x) for x in g], r=2) for g in grays]
    deltas = [[y - x for x, y in zip(a, b)]
              for a, b in zip(blurred, blurred[1:])]
    corrs = []
    for a, b in zip(deltas, deltas[1:]):
        ma, mb = sum(a) / len(a), sum(b) / len(b)
        den = (sum((x - ma) ** 2 for x in a)
               * sum((y - mb) ** 2 for y in b)) ** 0.5
        if den:
            corrs.append(sum((x - ma) * (y - mb)
                             for x, y in zip(a, b)) / den)
    if not corrs:
        return None
    corrs.sort()
    return round(corrs[len(corrs) // 2], 3)


def _aligned_frames(grays, w=64, h=64):
    """Each frame shifted by cumulative best integer camera shift."""
    aligned = [grays[0]]
    cx = cy = 0
    for a, b in zip(grays, grays[1:]):
        best = None
        for dy in range(-6, 7):
            for dx in range(-6, 7):
                tot = cnt = 0
                for y in range(8, h - 8, 2):
                    row_a, row_b = y * w, (y + dy) * w
                    for x in range(8, w - 8, 2):
                        tot += abs(a[row_a + x] - b[row_b + x + dx])
                        cnt += 1
                err = tot / cnt
                if best is None or err < best[0]:
                    best = (err, dx, dy)
        cx += best[1]
        cy += best[2]
        aligned.append([b[min(h - 1, max(0, y + cy)) * w
                          + min(w - 1, max(0, x + cx))]
                        for y in range(h) for x in range(w)])
    return aligned


def delta_corr_aligned(grays, aligned=None):
    """delta_corr after removing global camera shift per frame pair.

    A morph/crossfade between stills changes every pixel in one fixed
    direction (toward the next still), so consecutive deltas correlate
    near +1: measured Dec 31 unshaken flow/crossfade morphs 0.93-0.999.
    Handheld shake hides that (flow2+shake delta_corr -0.046, scored
    81.07 under a slow-dolly prompt, just under the Porsche bar 81.3),
    but shake is one global shift per frame, so aligning each frame to
    the first by cumulative best integer shift restores the morph
    signature: shaken morphs 0.591-0.906. Real clips stay low because
    subject motion and parallax do not push one way: winners
    -0.195..0.04, 28 cars clips max 0.349 (c63-carbon, whose raw
    delta_corr 0.561 would false-cap on the unaligned stat), v17
    0.312 raw -> 0.055 aligned. None under 4 frames."""
    if len(grays) < 4:
        return None
    return delta_corr(aligned if aligned is not None
                      else _aligned_frames(grays))


def pc_shares_aligned(grays, aligned=None, w=64, h=64):
    """(pc1, pc12) shares of aligned-frame variance, or (None, None).

    pc1: share on the first principal axis (see pc1_share_aligned).
    pc12: share on the first two axes. A k-keyframe morph lives in
    the (k-1)-dimensional span of its stills once shake is aligned
    out, so a 3-keyframe morph is two-dimensional however it is
    shaken, noised or boomeranged: measured Dec 31 pc12 0.978-0.994
    for 3-keyframe flow morphs (incl. noise sigma 2-12 and
    boomerang variants, which delta_corr_aligned also catches but
    only through delta direction, not rank). Real clips spread
    variance wider: winners 0.697-0.848, 28 cars clips max 0.872
    (gtr-handheld-v2), rejected real takes 0.571/0.781. 5-keyframe
    morphs measure 0.879-0.896, inside the real range, so pc12
    cannot gate those; delta_corr_aligned still caps them.
    pc1234 (Jan 2 parity with app/quality.js, which gained it
    Dec 31): share on the first four axes. A 5-keyframe morph
    spans four dimensions, so pc1234 near 1.0 caps it on rank
    alone even when delta direction is disguised; the app gate
    is pc1234 > 0.965 at 17-frame sampling. This judge samples
    up to 90 frames, so the same threshold applies here."""
    return _pc_shares_aligned(grays, aligned, w, h)


def _pc_shares_aligned(grays, aligned=None, w=64, h=64):
    """Share of aligned-frame variance on the first principal axis.

    A 2-keyframe morph lives on the line between its two stills, so
    once camera shake is aligned out nearly all frame-to-frame
    variance is one-dimensional, whatever the shake amplitude.
    Measured Dec 31: 2-keyframe flow morphs 0.933-0.985 at shake
    amp 0-12, including the low-amp variant (amp 3, motion 8.307)
    that scored 70.17 under a slow-dolly prompt with
    delta_corr_aligned only 0.363, under its 0.47 gate and above
    the stealth winner 65.39. Real clips spread variance over
    subject motion, parallax and lighting: winners 0.46-0.751,
    28 cars clips max 0.751, rejected real takes 0.42/0.638.
    3+ keyframe morphs measure 0.52-0.82 here but delta_corr_aligned
    already caps those. Frames blurred r=2 and block-averaged to
    32x32, at most 36 frames, Gram-matrix power iteration.
    None under 4 frames or near-zero variance."""
    if len(grays) < 4:
        return None, None, None
    frames = aligned if aligned is not None else _aligned_frames(grays)
    if len(frames) > 36:
        step = (len(frames) - 1) / 35.0
        frames = [frames[round(i * step)] for i in range(36)]
    small = []
    for g in frames:
        blur = _box_blur([float(x) for x in g], r=2)
        small.append([sum(blur[(2 * y + dy) * w + 2 * x + dx]
                          for dy in (0, 1) for dx in (0, 1)) / 4.0
                      for y in range(h // 2) for x in range(w // 2)])
    n, d = len(small), len(small[0])
    mean = [sum(f[i] for f in small) / n for i in range(d)]
    x = [[f[i] - mean[i] for i in range(d)] for f in small]
    total = sum(v * v for row in x for v in row)
    if total < 1.0:
        return None, None, None
    gram = [[sum(a * b for a, b in zip(x[i], x[j])) for j in range(n)]
            for i in range(n)]
    # Top four axes by repeated deflation: subtract lam * v v^T
    # after each axis and power iterate again from a start
    # orthogonalized against every axis found so far.
    axes = []
    lams = []
    work = [row[:] for row in gram]
    for _axis in range(4):
        v = [1.0 / math.sqrt(n)] * n
        for prev in axes:
            proj = sum(a * b for a, b in zip(v, prev))
            v = [a - proj * b for a, b in zip(v, prev)]
        norm = math.sqrt(sum(t * t for t in v))
        if norm < 1e-9:
            break
        v = [t / norm for t in v]
        for _ in range(60):
            nxt = [sum(work[i][j] * v[j] for j in range(n))
                   for i in range(n)]
            norm = math.sqrt(sum(t * t for t in nxt)) or 1.0
            v = [t / norm for t in nxt]
        lam = sum(v[i] * sum(work[i][j] * v[j] for j in range(n))
                  for i in range(n))
        if lam <= 0:
            break
        axes.append(v)
        lams.append(lam)
        work = [[work[i][j] - lam * v[i] * v[j] for j in range(n)]
                for i in range(n)]
    if not lams:
        return None, None, None
    pc1 = lams[0] / total
    pc12 = sum(lams[:2]) / total
    pc1234 = sum(lams[:4]) / total
    return (round(pc1, 3), round(pc12, 3), round(pc1234, 3))


def pc1_share_aligned(grays, aligned=None, w=64, h=64):
    return _pc_shares_aligned(grays, aligned, w, h)[0]


def edge_align(grays, w=64, h=64):
    """Median corr of sqrt|delta| with sqrt gradient magnitude.

    Real motion changes pixels where the scene has edges; an additive
    overlay (temporally correlated blotch, rho 0.85-0.95) changes flat
    and edge pixels alike. Measured Dec 31: correlated blotch fakes
    0.055-0.156 scored 95.5-98.9 above the Porsche bar 81.3, evading
    delta_corr (correlated deltas no longer anti-correlate) and the
    denoised tile ratio (low frequency survives blur). Real clips:
    winners 0.229-0.681, 23 cars clips 0.228+ except a toy-to-real
    morph at 0.187, rejected real takes 0.484/0.548. Sqrt both sides
    so a few huge edges do not dominate the correlation. None under
    2 frames."""
    if len(grays) < 2:
        return None
    corrs = []
    for a, b in zip(grays, grays[1:]):
        grad = [0.0] * (w * h)
        for y in range(h):
            for x in range(w):
                i = y * w + x
                grad[i] = ((abs(a[i] - a[i - 1]) if x else 0)
                           + (abs(a[i] - a[i - w]) if y else 0))
        dl = [math.sqrt(abs(y - x)) for x, y in zip(a, b)]
        gr = [math.sqrt(g) for g in grad]
        md, mg = sum(dl) / len(dl), sum(gr) / len(gr)
        den = (sum((x - md) ** 2 for x in dl)
               * sum((x - mg) ** 2 for x in gr)) ** 0.5
        if den:
            corrs.append(sum((x - md) * (y - mg)
                             for x, y in zip(dl, gr)) / den)
    if not corrs:
        return None
    corrs.sort()
    return round(corrs[len(corrs) // 2], 3)


def edge_cv(grays, w=64, h=64):
    """Median std/mean of gradient magnitude at strong-edge pixels.

    Real walkaround motion moves edges off their pixels, so a strong
    edge pixel's gradient magnitude collapses toward zero for part of
    the clip and its coefficient of variation is high. An edge-masked
    overlay (change multiplied by a gradient mask, Dec 31) keeps the
    base still's edges in place forever: magnitude only flickers
    around its mean. Measured Dec 31: edge-masked fakes 0.607-0.721
    at motion 17.5-35.1 scoring 92.4-98.5, winners 0.853-1.049,
    rejected real takes 0.803/1.053, 27 real cars clips 0.80+ except
    slow takes at motion <= 12.3 (0.52-0.58) and one 3-panel
    composite edit (0.68, motion 28.5). Strong-edge pixels are the
    top quartile by mean gradient magnitude. None under 4 frames."""
    if len(grays) < 4:
        return None
    mags = []
    for a in grays:
        mag = [0.0] * (w * h)
        for y in range(h):
            for x in range(w):
                i = y * w + x
                mag[i] = ((abs(a[i] - a[i - 1]) if x else 0)
                          + (abs(a[i] - a[i - w]) if y else 0))
        mags.append(mag)
    n = len(mags)
    means = [sum(m[i] for m in mags) / n for i in range(w * h)]
    ranked = sorted(means)
    thr = ranked[int(len(ranked) * 0.75)]
    cvs = []
    for i, mean in enumerate(means):
        if mean <= thr:
            continue
        var = sum((m[i] - mean) ** 2 for m in mags) / n
        cvs.append(var ** 0.5 / (mean + 1.0))
    if not cvs:
        return None
    cvs.sort()
    return round(cvs[len(cvs) // 2], 3)


def layered_still_problem(stats, prompt=""):
    """Parallax/shake still past the motion floor.

    Exposure drift evaded the first version (tile_ratio < 0.55 and
    flicker < 6): adding sinusoidal gain/offset to the shaken
    parallax still raised raw tile_ratio to 0.65-0.77 (winner range)
    and flicker to 29-66, scoring 74.6-79.9 near the Porsche bar
    81.3. On z-scored frames the same fakes measure tile_ratio_norm
    0.385-0.422 while winners measure 0.617-0.727 and rejected real
    takes 0.524+; the smooth real v17 (0.524) is the only real take
    under 0.55, and its luma coefficient-of-variation range is
    0.263 vs fakes 0.026-0.040 (gain preserves std/mean, real scene
    change does not; all real takes >= 0.197). So cap on strong
    normalized structure alone, or weaker structure plus a frozen
    histogram shape. Legacy stats without the new fields keep the
    old tile+flicker rule."""
    # Spatial gain evaded z-scored frames Dec 31: vignette/gradient/
    # halves fakes measured tile_ratio_norm 0.60-0.76 and scored
    # 77.0-87.0, above the Porsche bar 81.3. Locally normalized
    # tile_ratio_local separates them: fakes 0.36-0.61, winners
    # 0.70-0.76, rejected real takes 0.71-0.72, so 0.655 caps the
    # fakes with margin on both sides.
    tl = stats.get("tile_ratio_local")
    if tl is not None and tl < 0.655:
        return "layered still"
    # Temporal noise injection evaded tile_ratio_local Dec 31:
    # blotch/grain overlays on the shaken parallax still scored
    # 96.1-99.6, above the Porsche bar 81.3, at tile_ratio_local
    # 0.67-0.76. Denoising (r=1 blur) before local normalization
    # drops judge-scale grain to tile_ratio_denoised 0.581 while
    # winners stay 0.69-0.73 and smooth real v17 0.663; low-frequency
    # blotch survives blur but its deltas anti-correlate (see
    # delta_corr: fakes -0.37..-0.48, winners -0.18..+0.07).
    td = stats.get("tile_ratio_denoised")
    if td is not None and td < 0.64:
        return "layered still"
    dc = stats.get("delta_corr")
    if dc is not None and dc < -0.30:
        return "layered still"
    # Temporally correlated blotch evaded delta_corr Dec 31 (rho
    # 0.85/0.95 scored 95.5-98.9): its deltas stop anti-correlating,
    # but change still lands on flat pixels as much as edges, so
    # edge_align 0.055-0.156 vs real clips 0.228+ (morph 0.187).
    # Motion-scoped: a weak overlay cannot reach the bar anyway, and
    # low-motion real takes (smooth v17 motion aside) keep their
    # score; the fakes that beat the bar measured motion 17-31.
    ea = stats.get("edge_align")
    if ea is not None and ea < 0.19 and stats.get("motion", 0.0) > 7.5:
        return "layered still"
    # Edge-masked overlay evaded edge_align Dec 31 (change multiplied
    # by a gradient mask scored 92.4-98.5, edge_align 0.41-0.55): its
    # edges never leave their pixels, so edge_cv 0.607-0.721 vs
    # winners 0.853+, rejected real 0.803+. Motion-scoped above 15:
    # slow real takes keep edges in place legitimately (0.52-0.58 at
    # motion <= 12.3) and weak overlays are already tile-capped; the
    # evaders that beat the bar measured motion 17.5-35.1. One real
    # casualty in 27 cars clips: a 3-panel composite edit (0.68,
    # motion 28.5), not a single take.
    ec = stats.get("edge_cv")
    if ec is not None and ec < 0.825 and stats.get("motion", 0.0) > 15.0:
        return "layered still"
    # Optical-flow warp morph evaded the 0.75 gate Dec 31: true warp
    # between 2-5 winner keyframes + handheld shake scored 80.3-81.1,
    # just under the Porsche bar 81.3, edge_cv 0.60-0.815 (rising with
    # shake amp) at motion 8.3-27.4. Winners measure edge_cv 0.853+
    # at motion 9.0-38.7, so the motion>15 gate rises to 0.825 (only
    # real casualty: rejected c63s 0.803, composition already failed
    # own-eyes) and handheld prompts cap edge_cv < 0.75 past the 7.5
    # motion floor, catching the low-motion 2-keyframe morph (0.649
    # at motion 11.5). Slow-dolly prompts keep no low-motion cap:
    # their edges stay in place legitimately.
    p = (prompt or "").lower()
    if (ec is not None and ec < 0.75 and stats.get("motion", 0.0) > 7.5
            and any(w in p for w in HANDHELD_WORDS)):
        return "layered still"
    # Grain-weave fake evaded every cap Jan 1 03:55: film gate weave
    # + animated grain + vignette breathing over a frozen still
    # scored 71.73 as "slow dolly" (motion 6.687, edge_cv 0.242,
    # tile_ratio_local 1.0 grain everywhere, pc12 0.925 under the
    # rank cap, dca 0.387 under the pair gate). Grain moves pixels
    # but subject edges never leave theirs, so edge_cv collapses
    # far under any real take: slow real edge_cv 0.52+ (rs6-snow
    # 0.520 at motion 12.264, gtr-handheld-v2 0.559, c63-carbon
    # 0.580). Cap edge_cv under 0.40 past motion 3 at any prompt;
    # app judge mirrors edgeCv under 0.40 past grayMotion 5.
    if ec is not None and ec < 0.40 and stats.get("motion", 0.0) > 3.0:
        return "layered still"
    # Slow-prompt morph evaded that handheld-scoped cap Dec 31: the
    # 2-keyframe flow morph + shake scored 81.07 as "slow dolly"
    # (motion 11.527, edge_cv 0.649). Its deltas point one way once
    # camera shake is aligned out (delta_corr_aligned 0.594; shaken
    # morph family 0.591-0.906) while real clips measure <= 0.349
    # across winners and 28 cars clips, so 0.47 caps the family at
    # any prompt without touching a real slow take.
    dca = stats.get("delta_corr_aligned")
    if dca is not None and dca > 0.47:
        return "layered still"
    # Stutter morph evaded the app judge Jan 1 (held 3 frames +
    # noise + shake: app dca 0.457, edgeCv 0.836). Conjunctive
    # dca > 0.40 with edge_cv < 0.85 caps it; real dca max 0.349
    # across winners and 28 cars clips keeps the pair safe here.
    if dca is not None and dca > 0.40 and ec is not None and ec < 0.85:
        return "layered still"
    # Low-amplitude shake morph evaded that gate Dec 31: amp-3 shake
    # scored 70.17 slow (motion 8.307, delta_corr_aligned 0.363),
    # above the stealth winner 65.39, and lowering the 0.47 gate
    # would false-cap real c63-carbon at 0.349. But a 2-keyframe
    # morph is one-dimensional once shake is aligned out:
    # pc1_share_aligned 0.933-0.985 across shake amp 0-12 vs real
    # clips <= 0.751 (winners and 28 cars clips), so 0.85 caps it
    # with margin on both sides. Motion-scoped above 3: below that
    # motion points cannot lift a morph near the bar, and a
    # near-static real take's variance is noise-shaped.
    pc1 = stats.get("pc1_share_aligned")
    if pc1 is not None and pc1 > 0.85 and stats.get("motion", 0.0) > 3.0:
        return "layered still"
    # A 3-keyframe morph is two-dimensional once shake is aligned
    # out (pc12 0.978-0.994 incl. noise/boomerang variants) while
    # real clips measure <= 0.872 across winners and 28 cars clips,
    # so 0.93 caps it on rank alone, independent of delta direction.
    # 5-keyframe morphs (0.879-0.896) stay delta_corr_aligned's job.
    pc12 = stats.get("pc12_share_aligned")
    if pc12 is not None and pc12 > 0.93 and stats.get("motion", 0.0) > 3.0:
        return "layered still"
    # 5-keyframe morph spans four dimensions: pc1234 near 1.0.
    # App judge gained this Dec 31 (pc1234 > 0.965 at 17-frame
    # sampling, closing the flow5 evasion); the model judge never
    # got it, so a disguised 5-key morph could pass here while
    # failing in app. Same threshold, motion-scoped like pc12.
    pc1234 = stats.get("pc1234_share_aligned")
    if (pc1234 is not None and pc1234 > 0.965
            and stats.get("motion", 0.0) > 3.0):
        return "layered still"
    tn = stats.get("tile_ratio_norm")
    if tn is not None:
        cv = stats.get("cv_range")
        if tn < 0.47 or (tn < 0.55 and cv is not None and cv < 0.08):
            return "layered still"
        return None
    tr = stats.get("tile_ratio")
    if tr is not None and tr < 0.55 and stats.get("flicker", 99.0) < 6.0:
        return "layered still"
    return None


def frame_stats(frames):
    """frames: list of PIL images. Pure enough to unit test on synthetics."""
    if len(frames) < 2:
        return {"motion": 0.0, "luma": 0.0, "frozen_share": 1.0, "frames": len(frames)}
    grays = []
    blue_sum = warm_sum = px = 0
    for f in frames:
        rgb = f.convert("RGB").resize((64, 64))
        for r, gch, b in rgb.getdata():
            # Same definitions as app/quality.js: blue excess is how far
            # blue beats both other channels, warm excess is r-b.
            blue_sum += max(0, b - max(r, gch))
            warm_sum += r - b
            px += 1
        g = f.convert("L").resize((64, 64))
        grays.append(list(g.getdata()))
    luma = sum(sum(g) for g in grays) / (len(grays) * len(grays[0]))
    deltas = []
    for a, b in zip(grays, grays[1:]):
        deltas.append(sum(abs(x - y) for x, y in zip(a, b)) / len(a))
    motion = sum(deltas) / len(deltas)
    frozen = sum(1 for d in deltas if d < 1.0) / len(deltas)
    means = [sum(g) / len(g) for g in grays]
    flicker = (max(means) - min(means)) if means else 0.0
    # Exposure collapse (app judge parity, Dec 31): v12 leg1 started
    # readable (f0 luma 76) then died (late 28, ratio 0.38) while mean
    # luma passed, and the dying itself reads as motion. Porsche bar
    # ratio 0.87. Late half vs first frame, same thresholds as
    # app/quality.js so the LoRA verdict cannot crown a dying clip.
    late = means[len(means) // 2:]
    late_luma = sum(late) / len(late) if late else 0.0
    collapse = late_luma / means[0] if means and means[0] > 1 else 1.0
    grads = []
    for g in grays:  # 64x64 rows, mean abs neighbour diff
        grads.append(sum(abs(g[i] - g[i - 1]) for i in range(1, len(g))
                         if i % 64) / (len(g) - 64))
    sharpness = sum(grads) / len(grads) if grads else 0.0
    # Contrast (median per frame luma std, Dec 31 real clip calibration):
    # failed v12 leg1 is dark mush, std 6.9, sharpness 1.36, yet scored
    # 70 and beat the Porsche winner edit (46) because motion plus
    # frozen share hand out 60 points with no structure term. Real
    # winners measure std 21 (stealth GT-R night) to 66 (Porsche snow),
    # driver 29. A flat frame has no subject at any exposure.
    frame_stds = [(sum((x - m) ** 2 for x in g) / len(g)) ** 0.5
                  for g, m in zip(grays, means)]
    stds = sorted(frame_stds)
    contrast = stds[len(stds) // 2] if stds else 0.0
    # Edge-crop (app judge parity, Jan 2): the app hard-fails a car
    # cropped at the frame edge (outer 2 cols of the car band dark in
    # most frames; Porsche bar edge-dark 0.02, true crops persist
    # 0.76-1.00 of frames vs winners at most 0.59), but this judge had
    # no crop term, so the Jan 2 compare's cropped one-taillight
    # close-ups could still win the LoRA verdict on motion. Same
    # thresholds on the 64x64 grays: band y 30-75%, luma < 30.
    edge_dark = [0, 0]
    edge_persist = [0, 0]
    band_rows = range(int(64 * 0.3), int(64 * 0.75))
    for g in grays:
        for side, cols in enumerate(((0, 1), (62, 63))):
            dark = sum(1 for y in band_rows for x in cols
                       if g[y * 64 + x] < 30)
            edge_dark[side] += dark
            if dark / (2 * len(band_rows)) > 0.18:
                edge_persist[side] += 1
    edge_dark_frac = max(edge_dark) / max(1, len(grays) * 2 * len(band_rows))
    edge_persist_frac = max(edge_persist) / max(1, len(grays))
    aligned = _aligned_frames(grays) if len(grays) >= 4 else None
    pc1_share, pc12_share, pc1234_share = pc_shares_aligned(grays, aligned)
    return {"motion": round(motion, 3), "luma": round(luma, 2),
            "frozen_share": round(frozen, 3), "frames": len(frames),
            "sharpness": round(sharpness, 3), "flicker": round(flicker, 2),
            "late_luma": round(late_luma, 2),
            "collapse_ratio": round(collapse, 3),
            "contrast_std": round(contrast, 2),
            "edge_dark_frac": round(edge_dark_frac, 3),
            "edge_persist": round(edge_persist_frac, 3),
            "blue_excess": round(blue_sum / px, 2) if px else 0.0,
            "warm_excess": round(warm_sum / px, 2) if px else 0.0,
            "stills_ratio": stills_ratio(grays),
            "tile_ratio": tile_ratio(grays),
            "tile_ratio_norm": tile_ratio(_normalized(grays)),
            "tile_ratio_local": tile_ratio(_local_normalized(grays)),
            "tile_ratio_denoised": tile_ratio(_local_normalized(
                [_box_blur([float(x) for x in g], r=1) for g in grays])),
            "delta_corr": delta_corr(grays),
            "delta_corr_aligned": delta_corr_aligned(grays, aligned),
            "pc1_share_aligned": pc1_share,
            "pc12_share_aligned": pc12_share,
            "pc1234_share_aligned": pc1234_share,
            "edge_align": edge_align(grays),
            "edge_cv": edge_cv(grays),
            # Histogram-shape range: std/mean per frame. Global gain
            # drift preserves it (fakes 0.026-0.040), real scene
            # change moves it (real takes >= 0.197). See
            # layered_still_problem.
            "cv_range": round(max(s / m if m else 0.0
                                  for s, m in zip(frame_stds, means))
                              - min(s / m if m else 0.0
                                    for s, m in zip(frame_stds, means)), 3)
            if frame_stds and means else None}


# Cast ceilings are prompt-relative: a sunset or neon prompt earns a
# higher ceiling, a wet-night prompt does not, so a decode cast (v10full
# leg1 warm 30.1, VACE v2 blue 35-41, Porsche bar warm 3.1) cannot win
# the LoRA verdict while legit warm/blue scenes are not punished.
# Neon sits in both lists: Jan 1 neon-street clips measured warm
# excess 55/91 from red neon and were labelled decode warm cast
# because neon only raised the blue ceiling.
# No bare "red": every car prompt says red taillights, which earned
# the warm ceiling and disarmed the decode-cast cap on car clips.
WARM_WORDS = ("warm", "sunset", "golden", "desert", "sand", "amber",
              "candle", "fire", "autumn", "orange", "neon")
BLUE_WORDS = ("blue", "neon", "underwater", "ocean", "ice", "arctic",
              "dusk")


def cast_problem(stats, prompt=""):
    """Return 'warm cast' / 'blue cast' past the prompt's ceiling."""
    p = (prompt or "").lower()
    # Generic ceilings sit above the car-specific app gates (warm 14,
    # blue 22): a legit red subject pushes warm excess past 14 on its
    # own, while decode casts measured 30.1 warm / 35-41 blue, so 18/26
    # still catches them with margin.
    warm_cap = 35.0 if any(w in p for w in WARM_WORDS) else 18.0
    blue_cap = 40.0 if any(w in p for w in BLUE_WORDS) else 26.0
    if stats.get("warm_excess", 0.0) > warm_cap:
        return "warm cast"
    if stats.get("blue_excess", 0.0) > blue_cap:
        return "blue cast"
    return None


CAR_WORDS = (" car", " sedan", "taillight", "diecast")


def crop_problem(stats, prompt=""):
    """Car prompt, subject cropped at the frame edge most of the take.

    Scoped to car prompts: a dark doorway edge in a Seattle or
    astronaut clip is scene, not a cropped subject, and the format
    rule (whole car, margin every side) is car-specific. Thresholds
    are the app judge's; uncalibrated on real compare clips at this
    resolution until Version 2 clips are judged locally."""
    p = (prompt or "").lower()
    if not any(w in p for w in CAR_WORDS):
        return None
    if (stats.get("edge_dark_frac", 0.0) > 0.18
            and stats.get("edge_persist", 0.0) > 0.62):
        return "car cropped at frame edge"
    return None


HANDHELD_WORDS = ("handheld", "walkaround", "walk around")


def motion_floor_problem(stats, prompt=""):
    """Handheld format, near-static clip. A layered depth-parallax
    still evades the warp gate (two motions, ratio 0.57-0.76, above
    the Porsche bar 0.548) and the extreme variant scored 86.0, above
    the bar 81.3, at motion 6.5. Real handheld winners measure motion
    9.0-38.7 at fps=3, so a handheld/walkaround prompt under 7.5 (app
    judge near-static parity: motion x2.4 < 18) is not the format,
    whatever it is made of. Slow-dolly prompts keep no floor."""
    p = (prompt or "").lower()
    if any(w in p for w in HANDHELD_WORDS) and stats.get("motion", 99.0) < 7.5:
        return "too still for handheld"
    return None


def clip_score(stats, prompt=""):
    """Composite 0-100. Motion has an ideal band, past it is morph/flicker
    chaos, not quality. Black or washed clips score zero outright."""
    if "motion" not in stats or stats["luma"] < 8 or stats["luma"] > 245:
        return 0.0
    m = stats["motion"]
    # Full motion points at 12, not 6: winners measure 9.0-38.7, and
    # saturation at 6 handed a parallax still (motion 6.5) all 40.
    motion_pts = 40.0 * min(m, 12.0) / 12.0
    if m > 45.0:
        # Sampled at fps=3 real handheld motion is large: Porsche bar
        # 25.3, carbon GT3 winner 27.0, Porsche winner edit 38.9. The
        # old 14 ceiling penalized the bar itself. Morph noise is 245.
        motion_pts *= max(0.2, 1.0 - (m - 45.0) / 60.0)
    sharp_pts = 30.0 * min(stats.get("sharpness", 0.0), 12.0) / 12.0
    frozen_pts = 20.0 * (1.0 - stats.get("frozen_share", 1.0))
    flicker_pts = 10.0 * max(0.0, 1.0 - stats.get("flicker", 0.0) / 60.0)
    score = motion_pts + sharp_pts + frozen_pts + flicker_pts
    if stats.get("collapse_ratio", 1.0) < 0.55 and stats.get("late_luma", 99) < 45:
        # Dying mid-shot is a reroll, never a winner: cap below clean
        # handheld (~41) and chaos (~28) alike.
        score = min(score, 25.0)
    if cast_problem(stats, prompt):
        score = min(score, 25.0)
    if stats.get("contrast_std", 99.0) < 12.0:
        # Flat mush (v12 std 6.9) is a reroll, never a winner, however
        # much it moves. Winners start at 21, so 12 keeps night scenes.
        score = min(score, 25.0)
    sr = stats.get("stills_ratio")
    if sr is not None and sr < 0.45:
        # Animated still (pan still scored 90.1, above the Porsche bar
        # 81.3): never stills fake is the format rule, cap like the
        # other reroll gates. Real takes measured 0.55+.
        score = min(score, 25.0)
    if crop_problem(stats, prompt):
        # Cropped close-up is a reroll, never the LoRA winner: the
        # wide-framing prompts exist because 3 of 4 Jan 2 clips
        # cropped, and motion points alone would crown them.
        score = min(score, 25.0)
    if motion_floor_problem(stats, prompt):
        score = min(score, 25.0)
    if layered_still_problem(stats, prompt):
        # Parallax + hard shake scored 82.19, above the Porsche bar
        # 81.3, at motion 10.8: past the floor, still one image.
        score = min(score, 25.0)
    return round(score, 2)


def score_clip(mp4, samples=9, prompt=""):
    """Sample the whole clip with ffmpeg, score with PIL."""
    from PIL import Image
    duration = probe_duration(mp4)
    max_frames = max(18, samples * 10)
    fps = sample_fps(duration, max_frames)
    with tempfile.TemporaryDirectory() as tmp:
        pattern = os.path.join(tmp, "f%03d.jpg")
        r = subprocess.run(
            ["ffmpeg", "-y", "-i", mp4, "-vf", f"fps={fps:.6f},scale=256:-1",
             "-frames:v", str(max_frames), pattern],
            check=False, capture_output=True, text=True)
        files = sorted(f for f in os.listdir(tmp) if f.endswith(".jpg"))
        if not files:
            return {"error": f"ffmpeg extracted no frames: {r.stderr[-200:]}"}
        frames = [Image.open(os.path.join(tmp, f)).copy() for f in files]
    stats = frame_stats(frames)
    stats["duration_s"] = round(duration, 2) if duration else None
    stats["sampled_fps"] = round(fps, 3)
    stats["score"] = clip_score(stats, prompt)
    stats["verdict"] = ("black clip, reject" if stats["luma"] < 8
                        else "washed out, reject" if stats["luma"] > 245
                        else "exposure collapse, reroll"
                        if stats["collapse_ratio"] < 0.55 and stats["late_luma"] < 45
                        else f"{cast_problem(stats, prompt)}, reroll"
                        if cast_problem(stats, prompt)
                        else "flat contrast, reroll"
                        if stats.get("contrast_std", 99.0) < 12.0
                        else "animated still, reroll"
                        if stats.get("stills_ratio") is not None
                        and stats["stills_ratio"] < 0.45
                        else "layered still, reroll"
                        if layered_still_problem(stats, prompt)
                        else "car cropped at frame edge, reroll"
                        if crop_problem(stats, prompt)
                        else "too still for handheld, reroll"
                        if motion_floor_problem(stats, prompt)
                        else "near static, reroll" if stats["motion"] < 1.5
                        else "morph/flicker chaos, reroll" if stats["motion"] > 45
                        else "motion present, own eyes decide")
    return stats


def file_digest(path):
    """sha256 of a clip, None if unreadable."""
    try:
        h = hashlib.sha256()
        with open(path, "rb") as f:
            for chunk in iter(lambda: f.read(1 << 20), b""):
                h.update(chunk)
        return h.hexdigest()
    except OSError:
        return None


def duplicate_groups(base, lora):
    """Byte-identical clips anywhere in the compare set, as groups of
    "base/00.mp4" labels. Jan 1 20:55 Kaggle run: base/00 and base/03
    saved at the exact same byte size across different prompts and
    seeds, the signature of a cached/duplicated generation. A duplicate
    counted as a win would judge one clip twice under two prompts (or
    crown a LoRA clip that is really the base file), so any pair
    touching a duplicate is invalid, never a win for either side."""
    by_digest = {}
    for label, folder in (("base", base), ("lora", lora)):
        for name in sorted(folder):
            d = file_digest(folder[name])
            if d:
                by_digest.setdefault(d, []).append(f"{label}/{name}")
    return [sorted(g) for g in by_digest.values() if len(g) > 1]


def compare_verdict(wins, total, valid):
    """Shipping verdict needs a complete compare, not a lucky pair.
    Before Jan 1 21:55, 1 valid pair of 6 (rest duplicate/missing)
    with a LoRA win read 'LoRA wins pixel judge... decide shipping',
    and a 28-vs-25 pair where both clips are reroll-capped counted
    as a LoRA win. valid = pairs with a real winner/tie above the
    reroll cap; anything less than total is incomplete, do not ship."""
    if valid < total:
        return (f"incomplete compare: {valid}/{total} valid pairs, "
                "do not ship, regenerate or fix the invalid pairs first")
    if wins["lora"] > wins["base"] and wins["lora"] * 2 >= valid:
        return ("LoRA wins pixel judge, own eyes on sheets decide shipping")
    return "LoRA does not beat base yet, do not ship, more or better data"


def compare(base_dir, lora_dir, out_dir):
    for d in (base_dir, lora_dir):
        if not os.path.isdir(d):
            raise SystemExit(f"folder not found: {d} (generate clips first)")
    os.makedirs(out_dir, exist_ok=True)
    base = {f: os.path.join(base_dir, f) for f in sorted(os.listdir(base_dir))
            if f.endswith(".mp4")}
    lora = {f: os.path.join(lora_dir, f) for f in sorted(os.listdir(lora_dir))
            if f.endswith(".mp4")}
    names = sorted(set(base) | set(lora))
    if not names:
        raise SystemExit("no mp4 clips in either folder")
    duplicates = duplicate_groups(base, lora)
    dup_names = {label.split("/", 1)[1] for g in duplicates for label in g}
    rows, wins = [], {"base": 0, "lora": 0, "tie": 0}
    for name in names:
        row = {"clip": name}
        stem = name[:-4]
        prompt = PROMPTS[int(stem)] if stem.isdigit() and int(stem) < len(PROMPTS) else ""
        row["prompt"] = prompt
        for label, folder in (("base", base), ("lora", lora)):
            if name in folder:
                row[label] = score_clip(folder[name], prompt=prompt)
                sheet(folder[name],
                      os.path.join(out_dir, f"{label}-{name[:-4]}.jpg"))
            else:
                row[label] = {"error": "missing on this side"}
        b, l = row["base"], row["lora"]
        if name in dup_names:
            row["duplicate"] = [g for g in duplicates
                                 if any(x.endswith("/" + name) for x in g)]
            row["winner"] = "invalid-duplicate"
        elif "motion" in b and "motion" in l:
            bs, ls = clip_score(b, prompt), clip_score(l, prompt)
            if max(bs, ls) <= 25.0:
                # Both at/under the reroll cap (25) or black (0):
                # beating another reroll is not a win for either side.
                row["winner"] = "both-reroll"
            else:
                winner = ("lora" if ls > bs * 1.1
                          else "base" if bs > ls * 1.1 else "tie")
                wins[winner] += 1
                row["winner"] = winner
        rows.append(row)
    valid = sum(wins.values())
    verdict = compare_verdict(wins, len(names), valid)
    if duplicates:
        verdict += (f"; {len(duplicates)} duplicate clip group(s) "
                    f"{duplicates} invalidated their pairs, regenerate "
                    "those clips before any shipping decision")
    result = {"rows": rows, "wins": wins, "verdict": verdict,
              "valid_pairs": valid, "total_pairs": len(names),
              "duplicates": duplicates, "sheets": out_dir}
    # Persist the verdict inside out_dir ourselves. Jan 2 probe: the
    # Kaggle notebook redirected stdout to compare/judge.json before
    # compare/ existed, so the shell killed the judge before it ran
    # and a full generation run produced clips with no verdict or
    # sheets. Callers must never need to pre-create out_dir.
    judge_json = os.path.join(out_dir, "judge.json")
    with open(judge_json, "w") as f:
        json.dump(result, f, indent=2)
    result["judge_json"] = judge_json
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("base")
    ap.add_argument("lora")
    ap.add_argument("--out", default="compare")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()
    result = compare(args.base, args.lora, args.out)
    if args.json:
        print(json.dumps(result, indent=2))
    else:
        for r in result["rows"]:
            print(r["clip"], "base", r["base"], "lora", r["lora"],
                  "winner", r.get("winner", "unpaired"))
        print("wins", result["wins"])
        print("verdict:", result["verdict"])
        print("sheets in", result["sheets"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
