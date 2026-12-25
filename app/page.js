"use client";
import { useEffect, useRef, useState } from "react";

const PRESETS = [
  ["dolly-in", "◎", "Dolly In", "slow push to subject"],
  ["dolly-out", "◉", "Dolly Out", "pull back, reveal"],
  ["crash-zoom", "⚡", "Crash Zoom", "fast snap in"],
  ["dolly-zoom", "🌀", "Dolly Zoom", "vertigo warp"],
  ["orbit", "⟳", "360 Orbit", "circle the subject"],
  ["arc", "◐", "Arc Shot", "sweep sideways"],
  ["crane", "⬆", "Crane Up", "rise and reveal"],
  ["fpv", "🚀", "FPV Dive", "drone plunge"],
  ["whip", "💨", "Whip Pan", "blur transition"],
  ["pan", "↔", "Pan", "scan the scene"],
  ["tilt", "↕", "Tilt Up", "hero reveal"],
  ["dutch", "◇", "Dutch Angle", "tilted tension"],
  ["handheld", "✋", "Handheld", "raw, alive"],
  ["snorricam", "🎥", "Snorricam", "body-mounted"],
  ["bullet", "⏳", "Bullet Time", "frozen orbit"],
  ["aerial", "🦅", "Aerial Pullback", "drone reveal"],
  ["yoyo", "↩", "YoYo Zoom", "in-out pulse"],
  ["static", "▣", "Locked Off", "still, breathing"],
];
const MODELS = [
  ["alibaba/happywan", "HappyWan — the reel's model", { "480p": 0.05, "720p": 0.1, "1080p": 0.2 }],
  ["alibaba/happywan-prime", "HappyWan Prime — faster", { "480p": 0.068, "720p": 0.14, "1080p": 0.28 }],
  ["alibaba/wan-3.0", "Wan 3.0", { "480p": 0.05, "720p": 0.1, "1080p": 0.2 }],
  ["minimax/hailuo-3-max", "MiniMax H3 Max — the WanGP reel model", { "480p": 0.05, "720p": 0.08, "1080p": 0.08 }],
  ["alibaba/wan-2.6:free", "Wan 2.6 :free — experimental, may fail", { "480p": 0, "720p": 0, "1080p": 0 }],
];
const SIZES = { "9:16": [720, 1280], "16:9": [1280, 720], "1:1": [960, 960] };
const ease = (t) => t * t * (3 - 2 * t);

function transform(preset, rawT, intensity) {
  const t = ease(Math.min(1, Math.max(0, rawT)));
  const k = intensity; // 0.4 .. 1.6
  const base = { scale: 1.18, x: 0, y: 0, rot: 0, blur: 0 };
  switch (preset) {
    case "dolly-in": return { ...base, scale: 1.12 + 0.55 * k * t };
    case "dolly-out": return { ...base, scale: 1.75 - 0.55 * k * t };
    case "crash-zoom": return { ...base, scale: 1.12 + 0.95 * k * Math.pow(t, 3) };
    case "dolly-zoom": return { ...base, scale: 1.15 + 0.5 * k * t, x: Math.sin(t * Math.PI) * 0.02, rot: (t - 0.5) * 0.03 * k };
    case "orbit": return { ...base, scale: 1.35, x: Math.sin(rawT * Math.PI * 2) * 0.09 * k, y: Math.cos(rawT * Math.PI * 2) * 0.025, rot: Math.sin(rawT * Math.PI * 2) * 0.035 * k };
    case "arc": return { ...base, scale: 1.32, x: (-0.09 + 0.18 * t) * k, rot: (-0.03 + 0.06 * t) * k };
    case "crane": return { ...base, scale: 1.55 - 0.3 * k * t, y: (0.1 - 0.2 * t) * k };
    case "fpv": return { ...base, scale: 1.1 + 1.15 * k * t * t, y: 0.06 * t, rot: Math.sin(t * 9) * 0.012 };
    case "whip": { const p = rawT < 0.45 ? rawT / 0.45 : 1; return { ...base, scale: 1.3, x: (-0.16 + 0.32 * ease(p)) * k, blur: rawT > 0.15 && rawT < 0.6 ? 6 : 0 }; }
    case "pan": return { ...base, scale: 1.38, x: (-0.1 + 0.2 * t) * k };
    case "tilt": return { ...base, scale: 1.38, y: (0.11 - 0.22 * t) * k };
    case "dutch": return { ...base, scale: 1.32, rot: (-0.09 + 0.18 * t) * k };
    case "handheld": return { ...base, scale: 1.24, x: Math.sin(rawT * 21) * 0.008 * k, y: Math.cos(rawT * 17) * 0.008 * k, rot: Math.sin(rawT * 13) * 0.008 * k };
    case "snorricam": return { ...base, scale: 1.3, x: Math.sin(rawT * 25) * 0.02 * k, y: Math.abs(Math.sin(rawT * 12.5)) * -0.02 * k, rot: Math.sin(rawT * 25) * 0.02 * k };
    case "bullet": return { ...base, scale: 1.45, x: Math.sin(rawT * Math.PI) * 0.07 * k, rot: Math.sin(rawT * Math.PI) * 0.05 * k };
    case "aerial": return { ...base, scale: 1.9 - 0.75 * k * t, y: (-0.08 + 0.12 * t) * k };
    case "yoyo": return { ...base, scale: 1.2 + Math.sin(rawT * Math.PI * 2) * 0.28 * k };
    default: return { ...base, scale: 1.16 + Math.sin(rawT * Math.PI * 2) * 0.012 };
  }
}

function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h); }
function themeOf(prompt, seed) {
  const p = prompt.toLowerCase();
  const rules = [
    ["beach", /\b(beach|ocean|sea|island|surf|waves?|coast|tropical)\b/],
    ["forest", /\b(forest|jungle|trees?|nature|woods|waterfall|river|lake)\b/],
    ["desert", /\b(desert|dunes?|sahara|cactus|sand)\b/],
    ["space", /\b(space|galaxy|planet|astronaut|moon|stars?|nebula|rocket)\b/],
    ["alpine", /\b(snow|snowy|winter|mountains?|alps|ski|ice|glacier)\b/],
    ["neon", /\b(neon|cyberpunk|tokyo|future|robot|synthwave)\b/],
    ["road", /\b(car|drive|driving|road|highway|motorcycle|race|racing)\b/],
    ["city", /\b(city|seattle|new york|street|downtown|skyline|urban|rain|rainy)\b/],
    ["sunset", /\b(sunset|golden|field|meadow|farm|valley)\b/],
  ];
  for (const [name, re] of rules) if (re.test(p)) return name;
  const all = rules.map((r) => r[0]);
  return all[(hashStr(p) + seed) % all.length];
}

function makeScene(W, H, prompt, ideaMode, seed = 1) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  let s = (hashStr(prompt || "motion") + seed * 7919) % 2147483646 + 1;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const theme = themeOf(prompt, seed);
  const palettes = {
    beach: [["#0b3d66", "#1b7fa8", "#f6c177"], ["#123a6d", "#2a9d8f", "#ffd9a0"], ["#2b2d5c", "#c65d7b", "#ffb37a"]],
    forest: [["#0d2818", "#1e5c3a", "#b7e4c7"], ["#10251c", "#2d6a4f", "#f4e285"], ["#1a2e1a", "#52796f", "#cad2c5"]],
    desert: [["#3d2c1e", "#c97b3f", "#ffd9a0"], ["#5c2e1e", "#e08a4c", "#ffe8c2"], ["#2e1a47", "#b3546e", "#ffb37a"]],
    space: [["#050510", "#1b1b4d", "#cdb4ff"], ["#0a0a2e", "#3a1c71", "#ff8fab"], ["#020617", "#0f3460", "#7dd3fc"]],
    alpine: [["#1c2f4a", "#7fa8c9", "#ffffff"], ["#2b3a67", "#a8c5e0", "#ffd9a0"], ["#0f2027", "#5b8e9e", "#e8f6ff"]],
    neon: [["#0d0221", "#3a0ca3", "#ff2e88"], ["#050510", "#7209b7", "#00f5d4"], ["#12002f", "#b5179e", "#fee440"]],
    road: [["#1a1a2e", "#e94560", "#ffd9a0"], ["#0f2027", "#f2994a", "#ffe8c2"], ["#232526", "#414345", "#ff6b61"]],
    city: [["#1b2a4a", "#7a2e4d", "#e8763a"], ["#0f2027", "#2c5364", "#f6c177"], ["#232526", "#5c3d5e", "#ffb37a"]],
    sunset: [["#2b2d5c", "#c65d7b", "#ffb37a"], ["#3d2c1e", "#e8763a", "#ffd9a0"], ["#1e3a2f", "#d98a4c", "#ffe8c2"]],
  };
  const [deep, mid, glow] = pick(palettes[theme]);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, deep); g.addColorStop(0.6, mid); g.addColorStop(1, "#0c0a10");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // celestial body
  const sx = W * (0.25 + rnd() * 0.55), sy = H * (0.16 + rnd() * 0.24), sr = W * (0.05 + rnd() * 0.05);
  const rg = x.createRadialGradient(sx, sy, 4, sx, sy, W * 0.6);
  rg.addColorStop(0, glow); rg.addColorStop(0.22, glow + "55"); rg.addColorStop(1, "transparent");
  x.globalAlpha = 0.85; x.fillStyle = rg; x.fillRect(0, 0, W, H); x.globalAlpha = 1;
  x.fillStyle = theme === "space" || theme === "neon" ? "#f5f3ff" : glow;
  x.beginPath(); x.arc(sx, sy, sr, 0, 7); x.fill();
  if (theme === "space") { // ringed planet + stars
    x.strokeStyle = glow; x.lineWidth = W * 0.012;
    x.beginPath(); x.ellipse(sx, sy, sr * 2.1, sr * 0.55, -0.35, 0, 7); x.stroke();
    x.fillStyle = "#fff";
    for (let i = 0; i < 320; i++) { x.globalAlpha = rnd(); x.fillRect(rnd() * W, rnd() * H, 2.2, 2.2); }
    x.globalAlpha = 1;
  }
  const ridge = (base, hMax, color, jag = 0.5) => {
    x.fillStyle = color; x.beginPath(); x.moveTo(-20, H);
    let px = -20;
    while (px < W + 40) { const step = W * (0.08 + rnd() * 0.14); px += step; x.lineTo(px, base - rnd() * hMax * jag - hMax * 0.2); }
    x.lineTo(W + 20, H); x.closePath(); x.fill();
  };
  const buildings = (base, hMax, color, lit) => {
    let px = -20;
    while (px < W + 20) {
      const bw = 36 + rnd() * 95, bh = hMax * (0.3 + rnd() * 0.9);
      x.fillStyle = color; x.fillRect(px, base - bh, bw, bh + H * 0.2);
      if (lit) { x.fillStyle = lit; for (let wy = base - bh + 14; wy < base - 14; wy += 22) for (let wx = px + 8; wx < px + bw - 10; wx += 18) if (rnd() > 0.5) x.fillRect(wx, wy, 7, 10); }
      px += bw + 5 + rnd() * 24;
    }
  };
  const trees = (base, hMax, color) => {
    x.fillStyle = color;
    for (let px = -10; px < W + 20; px += 22 + rnd() * 38) {
      const th = hMax * (0.5 + rnd() * 0.9), tw = th * 0.34;
      x.beginPath(); x.moveTo(px, base - th); x.lineTo(px - tw / 2, base); x.lineTo(px + tw / 2, base); x.closePath(); x.fill();
    }
  };
  if (theme === "beach") {
    ridge(H * 0.62, H * 0.1, deep + "cc");
    const og = x.createLinearGradient(0, H * 0.58, 0, H);
    og.addColorStop(0, mid); og.addColorStop(1, deep);
    x.fillStyle = og; x.fillRect(0, H * 0.58, W, H * 0.42);
    x.strokeStyle = "rgba(255,255,255,.4)"; x.lineWidth = 2.4;
    for (let i = 0; i < 9; i++) { const wy = H * (0.62 + i * 0.04); x.beginPath();
      for (let px = 0; px <= W; px += 16) x.lineTo(px, wy + Math.sin(px / 60 + i * 2 + seed) * 5); x.stroke(); }
    x.fillStyle = "#e8cf9f"; x.beginPath(); x.ellipse(W * 0.5, H * 1.04, W * 0.75, H * 0.16, 0, 0, 7); x.fill();
    // palm silhouettes
    x.strokeStyle = "#0c1a12"; x.lineWidth = W * 0.02; x.lineCap = "round";
    for (const fx of [0.12, 0.88]) { const bx = W * fx, by = H * 0.98, tx = bx + (fx < 0.5 ? 1 : -1) * W * 0.1, ty = H * 0.62;
      x.beginPath(); x.moveTo(bx, by); x.quadraticCurveTo(bx, H * 0.8, tx, ty); x.stroke();
      x.lineWidth = W * 0.012;
      for (let a = 0; a < 6; a++) { const ang = (a / 6) * Math.PI - 0.2; x.beginPath(); x.moveTo(tx, ty);
        x.quadraticCurveTo(tx + Math.cos(ang) * W * 0.14, ty - Math.sin(ang) * H * 0.05 - 18, tx + Math.cos(ang) * W * 0.2, ty - Math.sin(ang) * H * 0.03 + 26); x.stroke(); }
      x.lineWidth = W * 0.02; }
  } else if (theme === "forest") {
    ridge(H * 0.66, H * 0.3, deep);
    trees(H * 0.88, H * 0.34, "#0e2417"); trees(H * 1.02, H * 0.42, "#08170e");
    x.fillStyle = "rgba(255,255,220,.14)";
    for (let i = 0; i < 70; i++) { x.beginPath(); x.arc(rnd() * W, rnd() * H * 0.8, 2 + rnd() * 3, 0, 7); x.fill(); }
  } else if (theme === "desert") {
    ridge(H * 0.7, H * 0.16, mid);
    x.fillStyle = "#d99a5b"; x.beginPath(); x.ellipse(W * 0.2, H * 1.05, W * 0.85, H * 0.34, -0.12, 0, 7); x.fill();
    x.fillStyle = "#b97a42"; x.beginPath(); x.ellipse(W * 0.95, H * 1.08, W * 0.8, H * 0.3, 0.1, 0, 7); x.fill();
    x.strokeStyle = "#173d24"; x.lineWidth = W * 0.035; x.lineCap = "round";
    const cx = W * (0.2 + rnd() * 0.6);
    x.beginPath(); x.moveTo(cx, H * 0.92); x.lineTo(cx, H * 0.66);
    x.moveTo(cx, H * 0.76); x.lineTo(cx - W * 0.09, H * 0.76); x.lineTo(cx - W * 0.09, H * 0.68);
    x.moveTo(cx, H * 0.72); x.lineTo(cx + W * 0.09, H * 0.72); x.lineTo(cx + W * 0.09, H * 0.64); x.stroke();
  } else if (theme === "space") {
    ridge(H * 0.92, H * 0.2, "#14142e"); ridge(H * 1.02, H * 0.16, "#08081a");
    x.fillStyle = "rgba(255,255,255,.25)";
    for (let i = 0; i < 26; i++) { x.beginPath(); x.ellipse(rnd() * W, H * (0.86 + rnd() * 0.13), 12 + rnd() * 42, 4 + rnd() * 8, 0, 0, 7); x.fill(); }
  } else if (theme === "alpine") {
    ridge(H * 0.78, H * 0.52, mid, 1);
    x.fillStyle = "rgba(255,255,255,.92)";
    for (let i = 0; i < 7; i++) { const px = rnd() * W, py = H * (0.34 + rnd() * 0.24);
      x.beginPath(); x.moveTo(px, py); x.lineTo(px - W * 0.07, py + H * 0.07); x.lineTo(px + W * 0.07, py + H * 0.07); x.closePath(); x.fill(); }
    trees(H * 1.0, H * 0.3, "#10202c");
    x.fillStyle = "#fff";
    for (let i = 0; i < 240; i++) { x.globalAlpha = 0.35 + rnd() * 0.65; x.beginPath(); x.arc(rnd() * W, rnd() * H, 1.5 + rnd() * 2.6, 0, 7); x.fill(); }
    x.globalAlpha = 1;
  } else if (theme === "neon" || theme === "city") {
    buildings(H * 0.86, H * 0.42, deep, theme === "neon" ? glow : "rgba(255,205,120,.9)");
    if (/seattle/i.test(prompt)) {
      x.strokeStyle = "#0a0812"; x.lineWidth = W * 0.016;
      x.beginPath(); x.moveTo(W * 0.3, H * 0.9); x.lineTo(W * 0.36, H * 0.44); x.moveTo(W * 0.42, H * 0.9); x.lineTo(W * 0.36, H * 0.44); x.stroke();
      x.fillStyle = "#0a0812"; x.beginPath(); x.ellipse(W * 0.36, H * 0.42, W * 0.11, H * 0.022, 0, 0, 7); x.fill();
      x.fillRect(W * 0.355, H * 0.29, W * 0.01, H * 0.13);
    }
    buildings(H * 1.02, H * 0.3, "#07060c", theme === "neon" ? "#00f5d4" : "rgba(255,205,120,.85)");
    if (theme === "neon") { // neon signs + wet street
      for (let i = 0; i < 8; i++) { x.fillStyle = pick(["#ff2e88", "#00f5d4", "#fee440", "#7b2fff"]);
        x.shadowColor = x.fillStyle; x.shadowBlur = 26;
        x.fillRect(rnd() * W * 0.9, H * (0.42 + rnd() * 0.36), 14 + rnd() * 60, 8 + rnd() * 16); }
      x.shadowBlur = 0;
    }
    const wg = x.createLinearGradient(0, H * 0.86, 0, H);
    wg.addColorStop(0, glow + "44"); wg.addColorStop(1, "transparent");
    x.fillStyle = wg; x.fillRect(0, H * 0.86, W, H * 0.14);
    if (/rain/i.test(prompt)) { x.strokeStyle = "rgba(200,225,255,.5)"; x.lineWidth = 2;
      for (let i = 0; i < 130; i++) { const px = rnd() * W, py = rnd() * H; x.beginPath(); x.moveTo(px, py); x.lineTo(px - 7, py + 26); x.stroke(); } }
  } else if (theme === "road") {
    ridge(H * 0.66, H * 0.24, deep);
    x.fillStyle = "#101014"; x.beginPath();
    x.moveTo(W * 0.42, H * 0.64); x.lineTo(W * 0.58, H * 0.64); x.lineTo(W * 1.05, H); x.lineTo(-W * 0.05, H); x.closePath(); x.fill();
    x.fillStyle = "#ffd23f";
    for (let i = 0; i < 7; i++) { const t = i / 7, wy = H * (0.66 + t * 0.32), ww = 3 + t * 15;
      x.fillRect(W / 2 - ww / 2, wy, ww, H * 0.018 + t * H * 0.03); }
    // car silhouette
    const cw = W * 0.52, ch = H * 0.085, cx = W / 2 - cw / 2, cy = H * 0.8;
    x.fillStyle = "#050507";
    x.beginPath(); x.roundRect(cx, cy, cw, ch, 26); x.fill();
    x.beginPath(); x.roundRect(cx + cw * 0.18, cy - ch * 0.72, cw * 0.64, ch * 0.8, 30); x.fill();
    x.fillStyle = "#ff2e2e"; x.shadowColor = "#ff2e2e"; x.shadowBlur = 30;
    x.fillRect(cx + 12, cy + ch * 0.32, cw * 0.2, 9); x.fillRect(cx + cw * 0.78, cy + ch * 0.32, cw * 0.2, 9);
    x.shadowBlur = 0;
  } else { // sunset hills
    ridge(H * 0.72, H * 0.22, mid); ridge(H * 0.88, H * 0.18, deep); ridge(H * 1.04, H * 0.14, "#120e0a");
    trees(H * 0.94, H * 0.16, "#0c140d");
    x.strokeStyle = "rgba(10,10,16,.85)"; x.lineWidth = 3.4; x.lineCap = "round";
    for (let i = 0; i < 6; i++) { const bx = W * (0.15 + rnd() * 0.7), by = H * (0.18 + rnd() * 0.2), bw = 13 + rnd() * 12;
      x.beginPath(); x.moveTo(bx - bw, by); x.quadraticCurveTo(bx - bw / 2, by - 8, bx, by);
      x.quadraticCurveTo(bx + bw / 2, by - 8, bx + bw, by); x.stroke(); }
  }
  if (ideaMode && prompt.trim()) {
    x.textAlign = "center"; x.fillStyle = "#fff";
    x.shadowColor = "rgba(0,0,0,.65)"; x.shadowBlur = 24;
    const words = prompt.trim().toUpperCase().split(/\s+/).slice(0, 8);
    const lines = []; let line = "";
    for (const w of words) { if ((line + " " + w).trim().length > 14) { lines.push(line.trim()); line = w; } else line += " " + w; }
    if (line.trim()) lines.push(line.trim());
    x.font = `900 ${Math.round(W * 0.105)}px -apple-system, sans-serif`;
    lines.slice(0, 4).forEach((l, i) => x.fillText(l, W / 2, H * 0.16 + i * W * 0.12));
    x.shadowBlur = 0;
  }
  return c;
}

function drawFrame(ctx, W, H, source, preset, t, opts) {
  const tr = transform(preset, t, opts.intensity);
  ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
  const sw = source.width, sh = source.height;
  const cover = Math.max(W / sw, H / sh) * tr.scale;
  const dw = sw * cover, dh = sh * cover;
  ctx.save();
  ctx.translate(W / 2 + tr.x * W, H / 2 + tr.y * H);
  ctx.rotate(tr.rot);
  if (tr.blur) ctx.filter = `blur(${tr.blur}px)`;
  ctx.drawImage(source, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
  ctx.filter = "none";
  if (opts.vignette) {
    const vg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.55)");
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  }
  if (opts.grain) {
    ctx.fillStyle = "rgba(255,255,255,.06)";
    for (let i = 0; i < 260; i++) ctx.fillRect(Math.random() * W, Math.random() * H, 1.6, 1.6);
  }
  if (opts.letterbox) { ctx.fillStyle = "#000"; const b = H * 0.07; ctx.fillRect(0, 0, W, b); ctx.fillRect(0, H - b, W, b); }
  if (opts.caption && opts.prompt.trim()) {
    ctx.font = `700 ${Math.round(W * 0.038)}px -apple-system, sans-serif`;
    ctx.textAlign = "center"; ctx.shadowColor = "rgba(0,0,0,.85)"; ctx.shadowBlur = 12; ctx.fillStyle = "#fff";
    const text = opts.prompt.trim().slice(0, 90);
    ctx.fillText(text, W / 2, H * (opts.letterbox ? 0.885 : 0.94), W * 0.9);
    ctx.shadowBlur = 0;
  }
}

// tiny IndexedDB library
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("motionfield", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("clips", { keyPath: "id" });
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function libAll() {
  const db = await idb();
  return new Promise((res) => {
    const out = []; const cur = db.transaction("clips").objectStore("clips").openCursor();
    cur.onsuccess = () => { const c = cur.result; if (c) { out.push(c.value); c.continue(); } else res(out.sort((a, b) => b.at - a.at)); };
    cur.onerror = () => res([]);
  });
}
async function libAdd(item) {
  const db = await idb();
  return new Promise((res) => { const tx = db.transaction("clips", "readwrite"); tx.objectStore("clips").put(item); tx.oncomplete = res; tx.onerror = res; });
}

export default function Home() {
  const [prompt, setPrompt] = useState("A neon Tokyo street at night in the rain");
  const [preset, setPreset] = useState("dolly-in");
  const [aspect, setAspect] = useState("9:16");
  const [duration, setDuration] = useState(5);
  const [intensity, setIntensity] = useState(1);
  const [mode, setMode] = useState("free");
  const [sourceKind, setSourceKind] = useState("scene"); // scene | photo | idea
  const [seed, setSeed] = useState(1);
  const [fx, setFx] = useState({ vignette: true, grain: true, letterbox: false, caption: true });
  const [busy, setBusy] = useState("");
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState(null);
  const [library, setLibrary] = useState([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [model, setModel] = useState(MODELS[0][0]);
  const [resolution, setResolution] = useState("480p");
  const [approvePaid, setApprovePaid] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const canvasRef = useRef(null);
  const sourceRef = useRef(null);
  const photoRef = useRef(null);
  const stateRef = useRef({});
  stateRef.current = { preset, intensity, fx, prompt, aspect, duration, sourceKind };

  const [W, H] = SIZES[aspect];
  const rates = MODELS.find((m) => m[0] === model)[2];
  const cost = +(rates[resolution] * duration).toFixed(2);

  useEffect(() => {
    setApiKey(localStorage.getItem("mf-or-key") || "");
    libAll().then((items) => setLibrary(items.map((i) => ({ ...i, url: URL.createObjectURL(i.blob) }))));
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);

  // rebuild procedural source when needed
  useEffect(() => {
    if (sourceKind !== "photo") sourceRef.current = makeScene(W, H, prompt, sourceKind === "idea", seed);
  }, [sourceKind, aspect, prompt, seed, W, H]);

  // preview loop
  useEffect(() => {
    let raf; const start = performance.now();
    const loop = (now) => {
      const cv = canvasRef.current, src = sourceKind === "photo" ? photoRef.current : sourceRef.current;
      if (cv && src) {
        const s = stateRef.current;
        const t = ((now - start) / 1000 % s.duration) / s.duration;
        drawFrame(cv.getContext("2d"), cv.width, cv.height, src, s.preset, t,
          { intensity: s.intensity, ...s.fx, prompt: s.prompt });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [sourceKind]);

  function onPhoto(e) {
    const f = e.target.files?.[0]; if (!f) return;
    const img = new Image();
    img.onload = () => { photoRef.current = img; setSourceKind("photo"); setNotice("Photo loaded. Pick a camera move and hit Generate."); };
    img.src = URL.createObjectURL(f);
  }

  async function saveClip(blob, meta) {
    const item = { id: Date.now() + "", at: Date.now(), blob, ...meta };
    await libAdd(item);
    const url = URL.createObjectURL(blob);
    setResult({ url, blob, ...meta });
    setLibrary((l) => [{ ...item, url }, ...l]);
    fetch("/api/library", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, preset, model: meta.model, mode: meta.mode, aspectRatio: aspect, duration }) }).catch(() => {});
  }

  async function generateFree() {
    setError(""); setNotice(""); setBusy("Rendering on your device…"); setProgress(0);
    const src = sourceKind === "photo" ? photoRef.current : sourceRef.current;
    if (!src) { setError("Add a photo first, or use the generated scene."); setBusy(""); return; }
    const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const stream = cv.captureStream(30);
    const mime = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm"]
      .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
    if (!mime) { setError("This browser can't record video. Try Chrome, or use AI mode."); setBusy(""); return; }
    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((res) => (rec.onstop = res));
    rec.start(200);
    const t0 = performance.now();
    await new Promise((resolve) => {
      const tick = (now) => {
        const t = Math.min(1, (now - t0) / (duration * 1000));
        drawFrame(cv.getContext("2d"), W, H, src, preset, t, { intensity, ...fx, prompt });
        setProgress(Math.round(t * 100));
        if (t < 1) requestAnimationFrame(tick); else resolve();
      };
      requestAnimationFrame(tick);
    });
    rec.stop(); await done;
    const blob = new Blob(chunks, { type: mime.split(";")[0] });
    await saveClip(blob, { preset, model: "local-camera", mode: "free", ext: mime.includes("mp4") ? "mp4" : "webm" });
    setBusy(""); setProgress(0);
    setNotice(`Done — real ${duration}s video rendered free on this device. Download it below.`);
  }

  function photoDataUrl() {
    const img = photoRef.current; if (!img) return null;
    const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  }

  async function generateAI() {
    setError(""); setNotice("");
    if (!apiKey.trim()) { setError("Paste your OpenRouter key below (openrouter.ai → Keys). It stays in this browser only."); return; }
    if (cost > 0 && !approvePaid) { setError(`Tick the approval box first — this run is about $${cost.toFixed(2)}.`); return; }
    localStorage.setItem("mf-or-key", apiKey.trim());
    setBusy("Submitting to OpenRouter…"); setProgress(5);
    const presetName = PRESETS.find((p) => p[0] === preset)?.[2] || preset;
    const fullPrompt = `${presetName} camera move. ${prompt}`;
    try {
      const r = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-openrouter-key": apiKey.trim() },
        body: JSON.stringify({ model, prompt: fullPrompt, imageDataUrl: sourceKind === "photo" ? photoDataUrl() : null,
          duration, resolution, aspectRatio: aspect, approvePaid }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || `Failed (${r.status})`);
      setBusy("AI is generating — usually 1–3 minutes. Keep this tab open.");
      for (let i = 0; i < 90; i++) {
        await new Promise((res) => setTimeout(res, 8000));
        setProgress(Math.min(92, 10 + i * 3));
        const pr = await fetch(`/api/generate?id=${encodeURIComponent(data.id)}`,
          { headers: { "x-openrouter-key": apiKey.trim() } });
        const pd = await pr.json();
        if (pd.status === "completed") {
          setBusy("Downloading your clip…"); setProgress(97);
          const vr = await fetch(`/api/generate?id=${encodeURIComponent(data.id)}&download=1`,
            { headers: { "x-openrouter-key": apiKey.trim() } });
          if (!vr.ok) throw new Error("Generation finished but download failed. Check OpenRouter activity.");
          const blob = await vr.blob();
          await saveClip(blob, { preset, model, mode: "ai", ext: "mp4" });
          setNotice("AI clip done and saved to your library below.");
          setBusy(""); setProgress(0); return;
        }
        if (["failed", "cancelled", "expired"].includes(pd.status))
          throw new Error(`Generation ${pd.status}: ${pd.error || "provider error"}. Free models fail often — retry or use Free mode.`);
      }
      throw new Error("Timed out waiting. The job may still finish in your OpenRouter activity page.");
    } catch (e) {
      setError(e.message); setBusy(""); setProgress(0);
    }
  }

  async function copyWanPrompt() {
    const presetName = PRESETS.find((p) => p[0] === preset)?.[2] || preset;
    const text = `${presetName} camera move, ${duration} seconds, ${aspect}. ${prompt}`;
    try { await navigator.clipboard.writeText(text); setNotice("Prompt copied. Paste it into WanGP with your photo and hit generate there."); }
    catch { setNotice(text); }
    setError("");
  }

  async function shareResult() {
    if (!result) return;
    const file = new File([result.blob], `motionfield-${result.preset}.${result.ext || "webm"}`, { type: result.blob.type });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: "MotionField clip" }).catch(() => {});
  }

  return (
    <main className="wrap">
      <div className="top">
        <div className="logo">◎</div>
        <div><h1>MotionField</h1><p>Image &amp; idea → cinematic video. No subscription.</p></div>
        <span className="pill">$0 mode on</span>
      </div>

      <div className="cols">
        <div className="stage">
          <canvas ref={canvasRef} width={W} height={H} />
          <span className="stageTag">● LIVE PREVIEW · <b>{PRESETS.find((p) => p[0] === preset)?.[2]}</b></span>
        </div>

        <div>
          <section className="card">
            <p className="label">1 · Your scene</p>
            <div className="row" style={{ marginBottom: 10 }}>
              <button className={`chip ${sourceKind === "scene" ? "on" : ""}`} onClick={() => setSourceKind("scene")}>✨ Generated scene</button>
              <label className={`chip ${sourceKind === "photo" ? "on" : ""}`} style={{ cursor: "pointer" }}>
                📷 Upload photo
                <input type="file" accept="image/*" hidden onChange={onPhoto} />
              </label>
              <button className={`chip ${sourceKind === "idea" ? "on" : ""}`} onClick={() => setSourceKind("idea")}>💡 Title card</button>
            </div>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe the shot… e.g. slow push-in on a rainy Seattle street, neon reflections" />
            <div className="row" style={{ marginTop: 10 }}>
              <button className="chip" onClick={() => { setSeed(Math.floor(Math.random() * 99999) + 1); if (sourceKind === "photo") setSourceKind("scene"); }}>🎲 Shuffle scene</button>
              {["Tropical beach at sunset", "Astronaut planet in space", "Snowy mountain winter", "Desert dunes golden hour"].map((ex) => (
                <button key={ex} className="chip" onClick={() => { setPrompt(ex); setSeed(Math.floor(Math.random() * 99999) + 1); setSourceKind("scene"); }}>{ex}</button>
              ))}
            </div>
            <p className="small">Free mode generates the scene from your prompt (try beach, space, desert, forest, neon city, snow) and animates it with a real camera move. Shuffle for a new variation. With a photo, it animates your photo instead. AI mode sends this prompt (+ photo) to HappyWan for a true AI video.</p>
          </section>

          <section className="card">
            <p className="label">2 · Camera preset (the Higgsfield trick)</p>
            <div className="presets">
              {PRESETS.map(([id, ic, nm, ds]) => (
                <button key={id} className={`preset ${preset === id ? "on" : ""}`} onClick={() => setPreset(id)}>
                  <span className="ic">{ic}</span><span className="nm">{nm}</span><span className="ds">{ds}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="card">
            <p className="label">3 · Format</p>
            <div className="row">
              {Object.keys(SIZES).map((a) => (
                <button key={a} className={`chip ${aspect === a ? "on" : ""}`} onClick={() => setAspect(a)}>{a}{a === "9:16" ? " Reels" : ""}</button>
              ))}
              {[3, 5, 8].map((d) => (
                <button key={d} className={`chip ${duration === d ? "on" : ""}`} onClick={() => setDuration(d)}>{d}s</button>
              ))}
            </div>
            <p className="label" style={{ marginTop: 14 }}>Move intensity · {intensity.toFixed(1)}×</p>
            <input type="range" min="0.4" max="1.6" step="0.1" value={intensity} onChange={(e) => setIntensity(+e.target.value)} />
            <div className="row" style={{ marginTop: 8 }}>
              {Object.entries({ vignette: "Vignette", grain: "Film grain", letterbox: "Letterbox", caption: "Caption" }).map(([k, nm]) => (
                <button key={k} className={`chip ${fx[k] ? "on" : ""}`} onClick={() => setFx({ ...fx, [k]: !fx[k] })}>{nm}</button>
              ))}
            </div>
          </section>

          <section className="card">
            <p className="label">4 · Engine</p>
            <div className="row">
              <button className={`chip red ${mode === "free" ? "on" : ""}`} onClick={() => setMode("free")}>🆓 Free — on this phone</button>
              <button className={`chip red ${mode === "ai" ? "on" : ""}`} onClick={() => setMode("ai")}>✨ AI — HappyWan</button>
              <button className={`chip red ${mode === "wangp" ? "on" : ""}`} onClick={() => setMode("wangp")}>🆓 Free AI — WanGP</button>
            </div>
            {mode === "wangp" ? (
              <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                <div className="cost">Real free AI video (Wan 2.2 / MiniMax H3) via WanGP, the open-source \u201cGPU Poor\u201d app. It needs an NVIDIA GPU, so it runs on Kaggle\u2019s free T4 or a Windows NVIDIA laptop \u2014 not on this phone, and not on a MacBook Air.</div>
                <p className="small">1. Copy your shot prompt below (camera preset baked in).<br/>2. Open WanGP on Kaggle/Windows using the guide in the repo.<br/>3. Paste prompt + your photo, pick Wan 2.2 or MiniMax H3, generate. $0, no credits.</p>
                <div className="row">
                  <a className="chip" href="https://github.com/deepbeepmeep/Wan2GP" target="_blank" rel="noreferrer">WanGP on GitHub</a>
                  <a className="chip" href="https://github.com/kumailrizvi890/motionfield/blob/main/kaggle/wangp-free-ai.md" target="_blank" rel="noreferrer">Kaggle / Windows guide</a>
                </div>
              </div>
            ) : mode === "free" ? (
              <div className="cost" style={{ marginTop: 12 }}>
                $0.00 · renders a real downloadable video right here. No key, no account, works offline after load.
              </div>
            ) : (
              <div style={{ marginTop: 12, display: "grid", gap: 10 }}>
                <select value={model} onChange={(e) => setModel(e.target.value)}>
                  {MODELS.map(([id, nm]) => <option key={id} value={id}>{nm}</option>)}
                </select>
                <div className="row">
                  {["480p", "720p", "1080p"].map((r) => (
                    <button key={r} className={`chip ${resolution === r ? "on" : ""}`} onClick={() => setResolution(r)}>{r}</button>
                  ))}
                </div>
                <div className={`cost ${cost > 0 ? "paid" : ""}`}>
                  {cost > 0
                    ? `≈ $${cost.toFixed(2)} for this ${duration}s ${resolution} clip — pay-per-clip, no $29/mo. Higgsfield money = ~${Math.max(1, Math.round(29 / cost))} clips here.`
                    : "$0 if the free endpoint accepts it — it's rate-limited and may fail. Free mode always works."}
                </div>
                {cost > 0 && (
                  <label className="check">
                    <input type="checkbox" checked={approvePaid} onChange={(e) => setApprovePaid(e.target.checked)} />
                    <span>I approve spending about <b>${cost.toFixed(2)}</b> from my OpenRouter balance on this one clip.</span>
                  </label>
                )}
                <input type="password" placeholder="OpenRouter API key (sk-or-…) — stored only in this browser"
                  value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" />
                <p className="small">Get a key at <a href="https://openrouter.ai/keys" target="_blank" rel="noreferrer">openrouter.ai/keys</a>.
                  Your key is forwarded once per request and never saved on the server.</p>
              </div>
            )}
          </section>

          {error && <div className="err">{error}</div>}
          {notice && <div className="ok">{notice}</div>}

          {result && (
            <section className="card">
              <p className="label">Your clip</p>
              <video className="result" src={result.url} controls playsInline loop />
              <div className="row">
                <a className="dl" href={result.url} download={`motionfield-${result.preset}.${result.ext || "webm"}`}>⬇ Download</a>
                <button className="dl" onClick={shareResult}>Share</button>
              </div>
            </section>
          )}

          {library.length > 0 && (
            <section className="card">
              <p className="label">Library · saved on this device{library.length ? ` (${library.length})` : ""}</p>
              <div className="lib">
                {library.map((i) => (
                  <div className="libItem" key={i.id}>
                    <video src={i.url} controls playsInline muted loop />
                    <p>{i.mode === "ai" ? "✨ AI" : "🆓 Free"} · {i.preset} · {new Date(i.at).toLocaleDateString()}</p>
                    <a href={i.url} download={`motionfield-${i.preset}.${i.ext || "webm"}`}>Download</a>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <p className="label">Honest version</p>
            <p className="small">
              The reel's trick is real but not free: HappyWan on OpenRouter is pay-per-second
              (from $0.05/s at 480p), so a 5s clip is ~25¢ — still ~116 clips for one month of Higgsfield.
              This app's Free mode is the genuinely $0 part: Higgsfield-style camera presets rendered
              on your phone. Add it to your home screen (Share → Add to Home Screen) and it runs like an app.
              Library syncs to Supabase when the server env vars are set; otherwise it lives on-device.
            </p>
          </section>
        </div>
      </div>

      <div className="genbar"><div className="inner">
        {busy && <div className="progress"><i style={{ width: `${progress}%` }} /></div>}
        <button className="gen" disabled={!!busy} onClick={mode === "free" ? generateFree : mode === "wangp" ? copyWanPrompt : generateAI}>
          {busy || (mode === "free" ? `Generate free video · ${duration}s` : mode === "wangp" ? "Copy prompt for free WanGP" : `Generate with AI · ${cost > 0 ? "$" + cost.toFixed(2) : "free try"}`)}
        </button>
      </div></div>
    </main>
  );
}
