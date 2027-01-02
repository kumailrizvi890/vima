"use client";
import { useEffect, useRef, useState } from "react";
import { ROUTER_CLASSES, ROUTER_BIAS, ROUTER_WEIGHTS } from "./router-weights";
import { createClient } from "@supabase/supabase-js";
import { SEED_PACKS, SEED_FEEDBACK } from "./agent-packs";
import { expandLegs, judgeFrames, scoreFramePixels, combineJudge, rerollFix, gateFixSuffix, cleanPrompt, transitionMatch, takeNotice, judgeMeta, judgeLabel, shouldReroll, betterTake, derivedJudge, packJudgeReport, GENERIC_FIX, carFormat, imageVariants, AUDIO_CUE_SLOT, HANDHELD_PROFILE, REFERENCE_GATE, MOTION_AGENTS, MCP_BRIDGE, SFX_TRACKS } from "./quality";
import { VimaLogo } from "./logo";
import { BLOCKOUT_STEPS, VACE_ROUTE, blenderScript } from "./blockout";
import { cameraPrompt, ONE_GENERATION_SEQUENCE, RETENTION_RULE } from "./camera";
const SB_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://hokefesiifihlrzhhkbp.supabase.co";
const SB_ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "";
const supabase = SB_ANON ? createClient(SB_URL, SB_ANON) : null;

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
  ["prop-pan", "💡", "Prop Pan", "pan to reacting prop"],
  ["rack-focus", "◍", "Rack Focus", "focus shift to object"],
  ["two-shot-push", "👥", "Two-Shot Push", "both stay framed"],
  ["cosmic-pullback", "🌍", "Cosmic Pullback", "close-up to planet"],
  ["cta-hold", "✦", "CTA Hold", "push in, hold for text"],
  ["rule-reveal", "♟", "Rule Reveal", "widen on the rule"],
  ["kill-stage", "☠", "Kill Stage", "locked spotlight kill"],
  ["victim-pov", "👁", "Victim POV", "mouth fills screen"],
  ["idle-hold", "◯", "Idle Hold", "alone in spotlight"],
];
const MODELS = [
  ["alibaba/happywan", "HappyWan, the reel's model", { "480p": 0.05, "720p": 0.1, "1080p": 0.2 }],
  ["alibaba/happywan-prime", "HappyWan Prime, faster", { "480p": 0.068, "720p": 0.14, "1080p": 0.28 }],
  ["alibaba/wan-3.0", "Wan 3.0", { "480p": 0.05, "720p": 0.1, "1080p": 0.2 }],
  ["minimax/hailuo-3-max", "MiniMax H3 Max, the WanGP reel model", { "480p": 0.05, "720p": 0.08, "1080p": 0.08 }],
  ["alibaba/wan-2.6:free", "Wan 2.6 :free, experimental, may fail", { "480p": 0, "720p": 0, "1080p": 0 }],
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
    case "prop-pan": return { ...base, scale: 1.35, x: (0.12 - 0.24 * t) * k };
    case "rack-focus": return { ...base, scale: 1.25 + 0.15 * t, blur: Math.sin(t * Math.PI) * 2 };
    case "two-shot-push": return { ...base, scale: 1.1 + 0.35 * k * t };
    case "cosmic-pullback": return { ...base, scale: 1.9 - 0.85 * k * t * t, y: (-0.05 + 0.1 * t) * k };
    case "cta-hold": return { ...base, scale: 1.15 + 0.3 * k * Math.min(1, t * 2) };
    case "rule-reveal": return { ...base, scale: 1.65 - 0.45 * k * t };
    case "kill-stage": return { ...base, scale: 1.02 };
    case "victim-pov": return { ...base, scale: 1.05 + 0.85 * k * t * t, x: Math.sin(rawT * 31) * 0.012 * k, rot: Math.sin(rawT * 23) * 0.014 * k };
    case "idle-hold": return { ...base, scale: 1.02, y: Math.sin(rawT * Math.PI * 2) * 0.004 };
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


// Distilled shot router (student): hashed unigrams -> softmax, same crc32
// bucketing as the Python StudentFeaturizer in Kumail's distillation project.
const CRC_TABLE = (() => { const t = []; for (let n = 0; n < 256; n++) { let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(str) { let c = 0xffffffff; for (let i = 0; i < str.length; i++)
  c = CRC_TABLE[(c ^ str.charCodeAt(i)) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function routeShot(prompt) {
  const tokens = prompt.toLowerCase().match(/[a-z0-9]+/g) || [];
  if (!tokens.length) return null;
  const counts = {};
  for (const t of tokens) { const b = crc32(t) % 96; counts[b] = (counts[b] || 0) + 1; }
  const x = {}; let norm = 0;
  for (const [b, n] of Object.entries(counts)) { x[b] = 1 + Math.log(n); norm += x[b] * x[b]; }
  norm = Math.sqrt(norm) || 1;
  const logits = ROUTER_BIAS.map((bias, c) => {
    let s = bias;
    for (const [b, v] of Object.entries(x)) s += ROUTER_WEIGHTS[c][b] * (v / norm);
    return s;
  });
  const m = Math.max(...logits);
  const exps = logits.map((z) => Math.exp(z - m));
  const sum = exps.reduce((a, b) => a + b, 0);
  const probs = exps.map((e) => e / sum);
  const best = probs.indexOf(Math.max(...probs));
  return { preset: ROUTER_CLASSES[best], confidence: probs[best] };
}

// ---- Free AI stones: Pollinations image + Hugging Face ZeroGPU video spaces ----
// True 9:16 / 16:9: old 512x704 (0.73) forced finish cover-crop to cut ~23% width, wheels at edges gone.
const IMG_SIZES = { "9:16": [576, 1024], "16:9": [1024, 576], "1:1": [768, 768] };

async function fetchAIImage(prompt, aspect, onStatus, seedIn) {
  const [w, h] = IMG_SIZES[aspect] || [512, 704];
  const seed = seedIn ?? Math.floor(Math.random() * 999999);
  // Request extra height: the watermark strip crop below removes 8%, and
  // cropping a true 9:16 frame left 576x942, so finish cover-crop cut the sill.
  const reqH = Math.round(h / 0.92);
  // No cinematic/photorealistic suffix (Dec 27 23:55): empty realism words
  // mixed cinematic language into UGC handheld prompts. Prompt carries it.
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt + ", detailed")}?width=${w}&height=${reqH}&seed=${seed}&model=flux&nologo=true`;
  for (let attempt = 0; attempt < 4; attempt++) {
    let r;
    try { r = await fetch(url); }
    catch { r = await fetch(`/api/image?prompt=${encodeURIComponent(prompt)}&aspect=${aspect}&seed=${seed}`); }
    if (r.ok && (r.headers.get("content-type") || "").includes("image")) {
      const raw = await r.blob();
      try { // crop the bottom strip where the generator watermark sits
        const bmp = await createImageBitmap(raw);
        const c = document.createElement("canvas");
        c.width = w; c.height = h; // exact target size, top-anchored crop
        c.getContext("2d").drawImage(bmp, 0, 0, bmp.width, Math.round(bmp.height * 0.92), 0, 0, w, h);
        return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
      } catch { return raw; }
    }
    let wait = 20;
    try { const j = await r.json(); wait = Math.min(60, parseInt((j.error?.message || "").match(/Retry after (\d+)s/)?.[1]) || 20); } catch {}
    onStatus?.(`Studio busy, rerouting in ${wait}s…`);
    await new Promise((res) => setTimeout(res, wait * 1000));
  }
  throw new Error("Studio busy right now. Upload a photo instead, or retry in a minute.");
}

// One negative for every engine: identity, camera, environment, text locks.
// Weak per-engine negatives let wing morphs, studio orbit, plate gibberish in.
const ENGINE_NEGATIVE = "blurry, low quality, deformed, warped wheels, extra wheels, morphing car body, " +
  "wing or spoiler appearing, color change, smooth orbit, gimbal glide, studio, showroom, bright daylight, " +
  "static, frozen, still image, watermark, text, captions, logo, license plate letters, gibberish plate";
const HF_SPACES = [
  {
    id: "wan", name: "Wan 2.2 Lightning", host: "simzy-wan222.hf.space", ep: "generate_video",
    needsImage: true,
    data: (img, prompt, duration, aspect, seed) => [img, null, prompt, 4,
      ENGINE_NEGATIVE, Math.min(5, Math.max(3, duration)),
      1, 1, seed ?? 42, true, 5, "UniPCMultistep", 3.0, 16, true, true],
  },
  {
    id: "wanbox", name: "Wan 2.2 Toolbox", host: "patrisius-wan22-video-toolbox.hf.space", ep: "generate_video",
    needsImage: true,
    data: (img, prompt, duration, aspect, seed) => [img, prompt, 6,
      ENGINE_NEGATIVE, Math.min(5, Math.max(3, duration)), 1, 1, seed ?? 42, false],
  },
  {
    id: "wanti2v", name: "Wan 2.2 TI2V-5B", host: "mehak2005-wan22-ti2v-5b.hf.space", ep: "generate",
    needsImage: true,
    data: (img, prompt, duration, aspect, seed) => [prompt, img,
      aspect === "16:9" ? "Preview \u00b7 832 \u00d7 480" : "Portrait preview \u00b7 480 \u00d7 832",
      Math.min(81, Math.round(Math.min(5, Math.max(3, duration)) * 16) + 1), 20, 5.0, seed ?? 42,
      ENGINE_NEGATIVE],
  },
  {
    id: "framepack", name: "FramePack F1", host: "linoyts-framepack-f1.hf.space", ep: "process",
    needsImage: true,
    data: (img, prompt, duration, aspect, seed) => [img, prompt, false,
      ENGINE_NEGATIVE, seed ?? 31337,
      Math.min(5, Math.max(2, duration)), 9, 25, 1.0, 10.0, 0.0, 6, true, 16],
  },
  {
    id: "ltxi2v", name: "LTX-Video Distilled (image)", host: "lightricks-ltx-video-distilled.hf.space", ep: "image_to_video",
    needsImage: true,
    data: (img, prompt, duration, aspect, seed) => {
      const [w, h] = IMG_SIZES[aspect] || [512, 704];
      return [prompt, ENGINE_NEGATIVE + ", worst quality, inconsistent motion, jittery", img, null,
        h, w, "image-to-video", Math.min(5, duration), Math.round(Math.min(5, duration) * 24) + 1,
        seed ?? 42, true, 1, true];
    },
  },
  {
    id: "hunyuan", name: "HunyuanVideo 1.5", host: "multimodalart-hunyuan-video-1-5.hf.space", ep: "generate",
    needsImage: true,
    data: (img, prompt, duration, aspect, seed) => [img, prompt, 61, 6, 5.0, seed ?? -1, 1.0, true],
  },
  {
    id: "ltx", name: "LTX-Video Distilled", host: "lightricks-ltx-video-distilled.hf.space", ep: "text_to_video",
    needsImage: false,
    data: (img, prompt, duration, aspect, seed) => {
      const [w, h] = IMG_SIZES[aspect] || [512, 704];
      return [prompt, ENGINE_NEGATIVE + ", worst quality, inconsistent motion, jittery", null, null,
        h, w, "text-to-video", Math.min(5, duration), Math.round(Math.min(5, duration) * 24) + 1,
        seed ?? 42, true, 1, true];
    },
  },
];

// ---- Vima smart router: user describes, Vima picks the engine (middleman core) ----
// Internal engine ids never surface in the main UI; users see capability names.
const CAPABILITY = { wan:"Vima Motion", wanbox:"Vima Motion", wanti2v:"Vima Motion", framepack:"Vima Longtake", ltxi2v:"Vima Draft", ltx:"Vima Draft",
  hunyuan:"Vima Cinema", pollinations:"Vima Motion", vima1:"Vima-1", image:"Vima Image", edit:"Vima Edit" };
function classifyRoute(prompt, spec, { duration = 3, hasImage = false } = {}) {
  const t = `${prompt} ${spec?.subject||""} ${spec?.action||""} ${spec?.setting||""} ${spec?.mood||""}`.toLowerCase();
  const has = (words) => words.some((w) => t.includes(w));
  let task = "realistic", order = ["wan","wanbox","wanti2v","framepack","hunyuan","ltxi2v","ltx"], why = "real motion default";
  // Cars first: snow/street words used to route car legs to Hunyuan (landscape),
  // which takes no negative prompt and ignores duration. Wan holds identity.
  if (has(["diecast","windowsill","taillight","rear three-quarter","black wheels","amg","porsche","mercedes","car reel","tunnel drive"])) {
    task = "car"; order = ["wan","wanbox","wanti2v","framepack","ltxi2v","hunyuan","ltx"]; why = "car identity lock, rear three-quarter";
  }
  else
  if (has(["anime","manga","cartoon","pixar","ghibli","animated","chibi"])) { task="anime"; order=["wan","wanbox","wanti2v","hunyuan","framepack","ltxi2v","ltx"]; why="stylized character motion"; }
  else if (has(["product","shoe","watch","perfume","bottle","car commercial","advert","logo","brand"])) { task="product"; order=["hunyuan","wan","wanbox","wanti2v","framepack","ltxi2v","ltx"]; why="clean cinematic product shot"; }
  else if (has(["food","eating","chef","cooking","burger","pizza","coffee","kitchen"])) { task="food"; order=["wan","wanbox","wanti2v","hunyuan","framepack","ltxi2v","ltx"]; why="appetizing close motion"; }
  else if (has(["face","portrait","woman","man","girl","boy","kid","child","person","smile","eyes"])) { task="face"; order=["wan","wanbox","wanti2v","framepack","hunyuan","ltxi2v","ltx"]; why="identity + expression stability"; }
  else if (has(["landscape","mountain","ocean","beach","forest","sunset","city","street","aerial","drone","skyline","desert","snow"])) { task="landscape"; order=["hunyuan","wan","wanbox","wanti2v","ltxi2v","framepack","ltx"]; why="cinematic scenery"; }
  else if (has(["run","jump","fight","dance","skate","surf","race","chase","explode","action","sport","drift"])) { task="action"; order=["wan","wanbox","wanti2v","framepack","hunyuan","ltxi2v","ltx"]; why="high motion intensity"; }
  else if (has(["robot","character","monster","creature","hero","cat","dog","animal"])) { task="character"; order=["wan","wanbox","wanti2v","hunyuan","framepack","ltxi2v","ltx"]; why="character consistency"; }
  const motion = has(["fast","explode","crash","race","spin","dance","fight"]) ? "high"
    : has(["slow","calm","gentle","still","quiet","dreamy"]) ? "low" : "medium";
  if (duration >= 8 || has(["long take","one take","journey","walk through","continuous"])) {
    order = ["framepack", ...order.filter((x) => x !== "framepack")]; why = "long continuous motion";
  }
  if (has(["draft","quick","preview","fast test","rough"])) {
    order = ["ltxi2v","ltx", ...order.filter((x) => !x.startsWith("ltx"))]; why = "fast draft first";
  }
  return { task, motion, duration, hasImage, order, capability: CAPABILITY[order[0]], why, at: Date.now() };
}

async function gradioRun(space, data, imageBlob, hfToken, onStatus) {
  const base = `https://${space.host}`;
  const auth = hfToken ? { Authorization: `Bearer ${hfToken}` } : {};
  let payload = data;
  if (space.needsImage) {
    onStatus("Vima is casting your opening frame…");
    const fd = new FormData();
    fd.append("files", imageBlob, "input.jpg");
    const up = await fetch(`${base}/gradio_api/upload`, { method: "POST", headers: auth, body: fd });
    if (!up.ok) throw new Error(`${space.name} upload failed (${up.status})`);
    const paths = await up.json();
    payload = space.data({ path: paths[0], meta: { _type: "gradio.FileData" } }, ...data);
  } else {
    payload = space.data(null, ...data);
  }
  const join = await fetch(`${base}/gradio_api/call/${space.ep}`, {
    method: "POST", headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify({ data: payload }),
  });
  if (!join.ok) throw new Error(`${space.name} queue failed (${join.status})`);
  const { event_id } = await join.json();
  onStatus("Vima is filming your shot…");
  const stream = await fetch(`${base}/gradio_api/call/${space.ep}/${event_id}`, { headers: auth });
  if (!stream.ok || !stream.body) throw new Error(`${space.name} stream failed (${stream.status})`);
  const reader = stream.body.getReader();
  const decoder = new TextDecoder();
  let buf = "", event = "";
  const deadline = Date.now() + 12 * 60 * 1000;
  while (Date.now() < deadline) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n"); buf = lines.pop();
    for (const line of lines) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) {
        const raw = line.slice(5).trim();
        if (event === "complete") {
          const out = JSON.parse(raw);
          let first = Array.isArray(out) ? out[0] : out;
          if (Array.isArray(first)) first = first[0];
          const file = first?.video || first?.image || first;
          const url = file?.url || (file?.path ? `${base}/gradio_api/file=${file.path}` : null);
          if (!url) throw new Error(`${space.name} finished but returned no video`);
          return url;
        }
        if (event === "error") throw new Error(`${space.name}: ${raw === "null" ? "GPU quota/queue rejected the job" : raw.slice(0, 200)}`);
        if (event === "generating" || event === "heartbeat") onStatus("Vima is filming… (studio queue, 1–5 min)");
      }
    }
  }
  throw new Error(`${space.name} timed out after 12 minutes`);
}

export default function Home() {
  const [heroIdx, setHeroIdx] = useState(0);
  const [work, setWork] = useState([]);
  useEffect(() => { fetch("/work/work.json").then(r=>r.json()).then(d=>setWork(Array.isArray(d.items)?d.items:[])).catch(()=>{}); }, []);
  useEffect(() => { const id = setInterval(() => setHeroIdx((i) => (i + 1) % 5), 4500); return () => clearInterval(id); }, []);
  const [prompt, setPrompt] = useState("A neon Tokyo street at night in the rain");
  const [preset, setPreset] = useState("dolly-in");
  const [aspect, setAspect] = useState("9:16");
  const [duration, setDuration] = useState(3);
  const [intensity, setIntensity] = useState(1);
  const [mode, setMode] = useState("freeai");
  const [sourceKind, setSourceKind] = useState("scene"); // scene | photo | idea
  const [seed, setSeed] = useState(1);
  const [fx, setFx] = useState({ vignette: true, grain: true, letterbox: false, caption: false });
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
  const [geminiKey, setGeminiKey] = useState("");
  const [groqKey, setGroqKey] = useState("");
  const [openaiKey, setOpenaiKey] = useState("");
  const [anthropicKey, setAnthropicKey] = useState("");
  const [brainChoice, setBrainChoice] = useState("auto"); // auto|astra|opus|gemini|groq|free
  const [pollKey, setPollKey] = useState("");
  const [hfToken, setHfToken] = useState("");
  const [freeModel, setFreeModel] = useState("auto");
  const [hfStatus, setHfStatus] = useState("");
  const [waitEmail, setWaitEmail] = useState("");
  const [waitPlan, setWaitPlan] = useState("");
  const [owner, setOwner] = useState(() => typeof window !== "undefined" && localStorage.getItem("mf-owner") === "1");
  const [view, setView] = useState("landing"); // landing | app
  const [tab, setTab] = useState("generate"); // generate(canvas) | editor | library
  const [edStep, setEdStep] = useState(4);
  const [edSel, setEdSel] = useState(0);
  const [edBeats, setEdBeats] = useState(() => { try { return JSON.parse(localStorage.getItem("vima-editor-beats") || "null"); } catch { return null; } });
  const [edOriginal, setEdOriginal] = useState(() => { try { return JSON.parse(localStorage.getItem("vima-editor-original") || "null"); } catch { return null; } });
  const [edStyle, setEdStyle] = useState(() => { try { return JSON.parse(localStorage.getItem("vima-editor-style") || "null") || {name:"vima-edit",font:"Inter / mono labels",colors:"purple on near-black",captions:"word captions, zero text on car reels",motion:"beat cuts, overshoot pops, handheld"}; } catch { return {name:"vima-edit",font:"Inter",colors:"purple",captions:"word",motion:"beat cuts"}; } });
  const [user, setUser] = useState(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [authMode, setAuthMode] = useState("in");
  const [authEmail, setAuthEmail] = useState("");
  const [authPass, setAuthPass] = useState("");
  const [authMsg, setAuthMsg] = useState("");
  const [voice, setVoice] = useState("Warm narrator");
  const [charLock, setCharLock] = useState(true);
  const [assetQ, setAssetQ] = useState("");
  function openApp(t = "generate") { setView("app"); setTab(t); window.scrollTo({ top: 0 }); }
  function goLanding() { setView("landing"); window.scrollTo({ top: 0 }); }
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setUser(data.session?.user || null));
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setUser(session?.user || null);
      if (session?.user) { setAuthOpen(false); openApp("generate"); }
    });
    return () => sub.subscription.unsubscribe();
  }, []);
  const AUTH_SETUP = "Sign in is built. One setup step remains: add NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel and enable Google in Supabase Auth. You can enter the studio now, no account needed.";
  async function signInGoogle() {
    if (!supabase) { setAuthMsg(AUTH_SETUP); return; }
    const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
    if (error) setAuthMsg(error.message);
  }
  async function authEmailSubmit() {
    if (!supabase) { setAuthMsg(AUTH_SETUP); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(authEmail.trim()) || authPass.length < 6) { setAuthMsg("Enter a valid email and a password of 6+ characters."); return; }
    const fn = authMode === "in" ? "signInWithPassword" : "signUp";
    const { data, error } = await supabase.auth[fn]({ email: authEmail.trim(), password: authPass });
    if (error) setAuthMsg(error.message);
    else if (!data.session) setAuthMsg("Check your email to confirm, then sign in.");
    else { setAuthOpen(false); openApp("generate"); }
  }
  async function signOut() { if (supabase) await supabase.auth.signOut(); setUser(null); goLanding(); }
  async function joinWaitlist(plan) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(waitEmail.trim())) { setNotice("Enter your email above, then tap Join waitlist."); return; }
    const entry = { email: waitEmail.trim(), plan, at: Date.now() };
    try { const w = JSON.parse(localStorage.getItem("mf-waitlist") || "[]"); w.push(entry); localStorage.setItem("mf-waitlist", JSON.stringify(w)); } catch {}
    fetch("/api/library", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: `waitlist:${plan}:${entry.email}`, preset: "waitlist", model: "waitlist", mode: "free" }) }).catch(() => {});
    setWaitPlan(plan); setNotice(`You're on the ${plan} waitlist, payments aren't live yet, we'll email you at launch.`);
  }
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
    setGeminiKey(localStorage.getItem("mf-gemini-key") || "");
    setGroqKey(localStorage.getItem("mf-groq-key") || "");
    setOpenaiKey(localStorage.getItem("mf-openai-key") || "");
    setAnthropicKey(localStorage.getItem("mf-anthropic-key") || "");
    setBrainChoice(localStorage.getItem("mf-brain") || "auto");
    setPollKey(localStorage.getItem("mf-poll-key") || "");
    setHfToken(localStorage.getItem("mf-hf-token") || "");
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
    img.onload = () => { photoRef.current = img; setSourceKind("photo"); setRefUrl(img.src); setNotice("Photo loaded. Pick a camera move and hit Generate."); };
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
    return { ...item, url };
  }

  // Verdicts can change after save (transition break, null-judge
  // substitution): write the final judge back to Library + IndexedDB
  // so the saved item never keeps a cleaner verdict than the take.
  async function syncItemJudge(item, judge) {
    if (!item?.id) return;
    const meta = judgeMeta(judge);
    item.judge = meta;
    setLibrary((l) => l.map((x) => x.id === item.id ? { ...x, judge: meta } : x));
    const { url, ...rest } = item;
    await libAdd({ ...rest, judge: meta });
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
    setNotice(`Done, real ${duration}s video rendered free on this device. Download it below.`);
  }

  function photoDataUrl() {
    const img = photoRef.current; if (!img) return null;
    const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85);
  }


  async function verifyHfToken() {
    const token = hfToken.trim();
    if (!token) { setHfStatus(""); return; }
    localStorage.setItem("mf-hf-token", token);
    setHfStatus("Checking Hugging Face token...");
    try {
      const r = await fetch("https://huggingface.co/api/whoami-v2", { headers: { Authorization: `Bearer ${token}` } });
      if (!r.ok) throw new Error(r.status);
      const d = await r.json();
      setHfStatus(`Hugging Face token works, ${d.name}. ZeroGPU quota unlocked. Hit Generate.`);
    } catch { setHfStatus("Hugging Face token check failed. Re-copy it from huggingface.co/settings/tokens."); }
  }

  async function makeAIImage() {
    setError(""); setNotice(""); setBusy("Vima is creating your image…");
    try {
      const blob = await fetchAIImage(prompt, aspect, setBusy);
      await saveClip(blob, { preset, model: "Vima Image", mode: "image", type: "image", ext: "jpg", prompt });
      await setSourceFromBlob(blob, "AI image ready, saved to library, in your preview. Animate it, edit it, or make a variation.");
    } catch (e) { setError(e.message); }
    setBusy("");
  }

  async function generateFreeAI() {
    setError(""); setNotice(""); setProgress(4);
    if (hfToken.trim()) localStorage.setItem("mf-hf-token", hfToken.trim());
    const presetName = PRESETS.find((p) => p[0] === preset)?.[2] || preset;
    let activeSpec = spec;
    if (enhance && (!activeSpec || activeSpec.forPrompt !== prompt)) {
      setBusy("Vima is understanding your idea…");
      activeSpec = { ...(await compilePrompt(prompt)), forPrompt: prompt };
      setSpec(activeSpec);
      if (activeSpec.camera && PRESETS.some((p) => p[0] === activeSpec.camera)) setPreset(activeSpec.camera);
    }
    const shots = activeSpec?.shots?.length ? activeSpec.shots : [{ beat: prompt, video_prompt: prompt }];
    let fullPrompt = activeSpec?.video_prompt ||
      `${prompt}. Camera: ${cameraPrompt(preset)}. Real physical motion, environment reacts, no text, no captions, no watermark.`;
    if (emotion) fullPrompt += ` Emotion: ${emotion} at ${emotionLevel}% intensity, visible in face and body language.`;
    if (charName.trim()) fullPrompt += ` Lead character: ${charName.trim()}${charLock ? ", same identity and outfit throughout" : ""}.`;
    if (!voiceMute && voiceScript.trim()) fullPrompt += ` Spoken line in a ${voice.toLowerCase()} voice: "${voiceScript.trim()}".`;
    try {
      let imageBlob = null;
      if (sourceKind === "photo" && photoRef.current) {
        const img = photoRef.current;
        const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        imageBlob = await new Promise((res) => c.toBlob(res, "image/jpeg", 0.9));
      } else {
        setBusy("Vima is casting your opening frame…");
        imageBlob = await fetchAIImage(activeSpec?.image_prompt || prompt, aspect, setBusy);
        const img = new Image();
        img.onload = () => { photoRef.current = img; setSourceKind("photo"); setRefUrl(img.src); };
        img.src = URL.createObjectURL(imageBlob);
      }
      setProgress(18);
      const route = { ...classifyRoute(prompt, activeSpec, { duration, hasImage: sourceKind === "photo" }), brain: activeSpec?.brain || pickBrain(prompt) };
      setBusy(`Vima is directing, ${route.task} shot, ${route.motion} motion…`);
      const vima1 = (localStorage.getItem("mf-vima1-endpoint") || "").trim();
      if (vima1) {
        try {
          const attempt = async (p) => {
            setBusy("Vima is filming your shot…");
            const r = await fetch(vima1, { method: "POST", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ prompt: p, duration, aspect }) });
            if (!r.ok) throw new Error("vima1 " + r.status);
            let blob;
            if ((r.headers.get("content-type") || "").includes("json")) {
              const j = await r.json(); blob = await (await fetch(j.url)).blob();
            } else blob = await r.blob();
            setBusy("Vima is judging the take…");
            return { blob, judge: await judgeClip(blob) };
          };
          let take = await attempt(fullPrompt), rerolled = false;
          if (shouldReroll(take.judge)) {
            setBusy("Judge gate fail. Rerolling once…");
            try { take = betterTake(take, await attempt(cleanPrompt(fullPrompt + GENERIC_FIX))); rerolled = true; } catch {}
          }
          await saveClip(take.blob, { preset, model: "Vima-1", mode: "freeai", type: "video", ext: "mp4", prompt,
            route: { ...route, engine: "vima1" }, judge: judgeMeta(take.judge) });
          setNotice(takeNotice(take.judge, rerolled ? " Rerolled once, kept the better take." : ""));
          setBusy(""); setProgress(0); return;
        } catch (e) { /* Vima-1 offline -> reroute silently */ }
      }
      if (pollKey.trim()) {
        try {
          const attempt = async (p) => {
            setBusy("Vima is filming your shot…");
            const r = await fetch(`https://gen.pollinations.ai/video/${encodeURIComponent(p)}?model=alibaba/wan-2.2-fast&duration=${duration}&seed=${Math.floor(Math.random() * 999999)}`,
              { headers: { Authorization: `Bearer ${pollKey.trim()}` } });
            if (!r.ok) throw new Error(`Pollinations ${r.status}`);
            const blob = await r.blob();
            return { blob, judge: await judgeClip(blob) };
          };
          let take = await attempt(fullPrompt), rerolled = false;
          if (shouldReroll(take.judge)) {
            setBusy("Judge gate fail. Rerolling once…");
            try { take = betterTake(take, await attempt(cleanPrompt(fullPrompt + GENERIC_FIX))); rerolled = true; } catch {}
          }
          await saveClip(take.blob, { preset, model: route.capability, mode: "freeai", type: "video", ext: "mp4", prompt, route: { ...route, engine: "pollinations" }, judge: judgeMeta(take.judge) });
          setNotice(takeNotice(take.judge, rerolled ? " Rerolled once, kept the better take." : ""));
          setBusy(""); setProgress(0); return;
        } catch (e) { /* fall through to HF chain */ }
      }
      const ordered = route.order.map((id) => HF_SPACES.find((x) => x.id === id)).filter(Boolean);
      const chain = (freeModel === "auto" ? ordered : HF_SPACES.filter((s) => s.id === freeModel)).filter((s) => !circuitOpen(s.id));
      const errors = [];
      for (const space of chain) {
        try {
          setBusy("Vima is filming your shot…");
          const url = await gradioRun(space, [fullPrompt, duration, aspect, Math.floor(Math.random() * 900000) + 1000], imageBlob, hfToken.trim(),
            (s) => { setBusy(s); setProgress((p) => Math.min(92, p + 2)); });
          setBusy("Vima is judging the take…"); setProgress(97);
          const vr = await fetch(url);
          if (!vr.ok) throw new Error("clip download failed");
          const rawBlob = await vr.blob();
          gatewayRecord(space.id, true);
          let take = { blob: rawBlob, judge: await judgeClip(rawBlob) }; // raw: finish shake must not fake motion
          let rerolled = false;
          if (shouldReroll(take.judge)) {
            setBusy("Judge gate fail. Rerolling once…");
            try {
              const url2 = await gradioRun(space, [cleanPrompt(fullPrompt + GENERIC_FIX), duration, aspect, Math.floor(Math.random() * 900000) + 1000], imageBlob, hfToken.trim(),
                (s2) => { setBusy(s2); setProgress((p) => Math.min(92, p + 2)); });
              const vr2 = await fetch(url2);
              if (!vr2.ok) throw new Error("clip download failed");
              const raw2 = await vr2.blob();
              take = betterTake(take, { blob: raw2, judge: await judgeClip(raw2) });
              rerolled = true;
            } catch { /* reroll quota/snag: keep first take, never lose it */ }
          }
          const blob = await finishClip(take.blob);
          await saveClip(blob, { preset, model: CAPABILITY[space.id] || "Vima Motion", mode: "freeai", type: "video", ext: "mp4", prompt, route: { ...route, engine: space.id }, judge: judgeMeta(take.judge) });
          setNotice(takeNotice(take.judge, (rerolled ? " Rerolled once, kept the better take." : "") + (shots.length > 1 ? ` Beat 1 of ${shots.length}: generate the rest, then stitch in Scenebuilder.` : "")));
          setBusy(""); setProgress(0); return;
        } catch (e) {
          gatewayRecord(space.id, false);
          errors.push(e.message);
          // ZeroGPU reserves ~60s per call and failed calls still burn it.
          // Cascading through 5 spaces torches the whole day quota in one click.
          if (/quota|rejected/i.test(e.message)) break;
        }
      }
      throw new Error("quota studio busy " + errors.join(" "));
    } catch (e) {
      setBusy(""); setProgress(0);
      if (/quota|rejected|used up/i.test(e.message)) {
        // Never dead-end: hand the understood prompt to Flow's free credits.
        setError("");
        setNotice("Studio is at capacity right now, Vima rerouted everywhere it could. Your idea and shot spec are saved here; hit Generate again later and Vima picks up exactly where it left off.");
      } else setError("Studio hit a snag rerouting your shot. Your prompt is saved, try Generate again.");
    }
  }

  async function generateAI() {
    setError(""); setNotice("");
    if (!apiKey.trim()) { setError("Paste your OpenRouter key below (openrouter.ai → Keys). It stays in this browser only."); return; }
    if (cost > 0 && !approvePaid) { setError(`Tick the approval box first, this run is about $${cost.toFixed(2)}.`); return; }
    localStorage.setItem("mf-or-key", apiKey.trim());
    setBusy("Submitting to OpenRouter…"); setProgress(5);
    const presetName = PRESETS.find((p) => p[0] === preset)?.[2] || preset;
    const fullPrompt = `${prompt}. Camera: ${cameraPrompt(preset)}. No text, no watermark.`;
    try {
      const r = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-openrouter-key": apiKey.trim() },
        body: JSON.stringify({ model, prompt: fullPrompt, imageDataUrl: sourceKind === "photo" ? photoDataUrl() : null,
          duration, resolution, aspectRatio: aspect, approvePaid }),
      });
      const data = await r.json();
      if (!r.ok) throw new Error(data.error || `Failed (${r.status})`);
      setBusy("AI is generating, usually 1–3 minutes. Keep this tab open.");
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
          const judge = await judgeClip(blob);
          await saveClip(blob, { preset, model, mode: "ai", type: "video", ext: "mp4", prompt, judge: judgeMeta(judge) });
          setNotice(takeNotice(judge));
          setBusy(""); setProgress(0); return;
        }
        if (["failed", "cancelled", "expired"].includes(pd.status))
          throw new Error(`Generation ${pd.status}: ${pd.error || "provider error"}. Free models fail often, retry or use Free mode.`);
      }
      throw new Error("Timed out waiting. The job may still finish in your OpenRouter activity page.");
    } catch (e) {
      setError(e.message); setBusy(""); setProgress(0);
    }
  }

  async function copyWanPrompt() {
    const presetName = PRESETS.find((p) => p[0] === preset)?.[2] || preset;
    const text = `${prompt}. Camera: ${cameraPrompt(preset)}. ${duration} seconds, ${aspect}. No text, no watermark.`;
    try { await navigator.clipboard.writeText(text); setNotice("Directed prompt copied, paste it into the overflow/local studio with your photo."); if (mode === "flow") window.open("https://labs.google/fx/tools/flow", "_blank"); }
    catch { setNotice(text); }
    setError("");
  }


  const [selected, setSelected] = useState(null);
  const [editText, setEditText] = useState("");

  async function blobToImage(blob) {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; img.src = URL.createObjectURL(blob); });
    return img;
  }
  async function setSourceFromBlob(blob, note) {
    const img = await blobToImage(blob);
    photoRef.current = img; setSourceKind("photo");
    if (note) setNotice(note);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  async function frameBlob(item, at = 0.15) {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.src = item.url || URL.createObjectURL(item.blob);
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
    v.currentTime = Math.min(at, Math.max(0, v.duration - 0.05));
    await new Promise((res) => (v.onseeked = res));
    const c = document.createElement("canvas"); c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    return await new Promise((res) => c.toBlob(res, "image/jpeg", 0.92));
  }
  async function useAsSource(item) {
    setError("");
    const blob = item.type === "image" ? item.blob : await frameBlob(item);
    setRefUrl(URL.createObjectURL(blob)); await setSourceFromBlob(blob, "Loaded as your reference frame on the canvas."); setTab("generate");
  }
  async function extractFrame(item) {
    setError(""); setBusy("Extracting frame…");
    try {
      const blob = await frameBlob(item, 0.4);
      await saveClip(blob, { preset, model: "frame", mode: "image", type: "image", ext: "jpg", prompt: item.prompt || prompt });
      setNotice("Frame saved as an image, edit it or animate it below.");
    } catch (e) { setError(e.message); }
    setBusy("");
  }
  async function variation(item) {
    setError(""); setBusy("Generating variation (free)…");
    try {
      const blob = await fetchAIImage(item.prompt || prompt, aspect, setBusy);
      await saveClip(blob, { preset, model: "Vima Image", mode: "image", type: "image", ext: "jpg", prompt: item.prompt || prompt });
      await setSourceFromBlob(blob, "Variation ready in preview and library.");
    } catch (e) { setError(e.message); }
    setBusy("");
  }
  async function editImage(item) {
    if (!editText.trim()) { setError("Type the tiny change first, e.g. make it daytime, add snow, remove the car."); return; }
    setError(""); setProgress(10);
    const imageBlob = item.type === "image" ? item.blob : await frameBlob(item);
    const chain = [
      { id: "kontext", name: "FLUX Kontext", host: "black-forest-labs-flux-1-kontext-dev.hf.space", ep: "infer", needsImage: true,
        data: (img, p) => [img, p, 0, true, 2.5, 28] },
      { id: "qwenedit", name: "Qwen Image Edit", host: "multimodalart-qwen-image-edit-fast.hf.space", ep: "infer", needsImage: true,
        data: (img, p) => [img, p, 0, true, 4, 8, true] },
    ];
    const errors = [];
    for (const space of chain) {
      try {
        setBusy(`Editing with ${space.name} on free GPU…`);
        const url = await gradioRun(space, [editText.trim()], imageBlob, hfToken.trim(),
          (s) => { setBusy(s); setProgress((p) => Math.min(92, p + 3)); });
        const r = await fetch(url); if (!r.ok) throw new Error("edited image download failed");
        const blob = await r.blob();
        await saveClip(blob, { preset, model: "Vima Edit", mode: "image", type: "image", ext: "jpg", prompt: item.prompt || prompt });
        await setSourceFromBlob(blob, `Edited with ${space.name}, "${editText.trim()}". Animate it or edit again.`);
        setBusy(""); setProgress(0); return;
      } catch (e) { errors.push(e.message); }
    }
    setError("Studio busy, the edit couldn't run right now. Try again in a bit.");
    setBusy(""); setProgress(0);
  }
  async function animateItem(item) {
    await useAsSource(item);
    setMode("freeai");
    setTab("generate"); setNotice("Source loaded on the canvas. Hit Generate on the Live preview node.");
  }
  async function remixVideo(item, speed) {
    setError(""); setBusy(`Remixing at ${speed}×…`); setProgress(0);
    try {
      const v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.src = item.url || URL.createObjectURL(item.blob);
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
      const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      const mime = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm"]
        .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
      if (!mime) throw new Error("This browser can't record video.");
      const rec = new MediaRecorder(cv.captureStream(30), { mimeType: mime, videoBitsPerSecond: 8_000_000 });
      const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((res) => (rec.onstop = res));
      v.playbackRate = speed;
      rec.start(200); await v.play();
      let jx = 0, jy = 0, jr = 0; // random-walk handheld, irregular not sine
      await new Promise((resolve) => {
        const tick = () => {
          const t = v.duration ? v.currentTime / v.duration : 1;
          drawFrame(cv.getContext("2d"), W, H, v, preset, t, { intensity, ...fx, prompt: "" });
          setProgress(Math.round(t * 100));
          if (!v.ended && t < 1) requestAnimationFrame(tick); else resolve();
        };
        requestAnimationFrame(tick);
      });
      rec.stop(); await done;
      const blob = new Blob(chunks, { type: mime.split(";")[0] });
      const judge = derivedJudge([item]);
      await saveClip(blob, { preset, model: `remix ${speed}x`, mode: "free", type: "video", ext: mime.includes("mp4") ? "mp4" : "webm", prompt: item.prompt || prompt, judge: judgeMeta(judge) });
      setNotice(takeNotice(judge, ` Remix at ${speed}× in ${aspect} with your current camera preset + effects.`));
    } catch (e) { setError(e.message); }
    setBusy(""); setProgress(0);
  }
  function itemActions(item) {
    return (
      <div className="drow" style={{ marginTop: 8 }}>
        <button className="dchip" disabled={!!busy} onClick={() => { setSelected(item); setEditText(""); }}>Edit</button>
        <button className="dchip" disabled={!!busy} onClick={() => animateItem(item)}>Animate</button>
        <button className="dchip" disabled={!!busy} onClick={() => useAsSource(item)}>Use as source</button>
        {item.type === "image"
          ? <button className="dchip" disabled={!!busy} onClick={() => variation(item)}>Variation</button>
          : <button className="dchip" disabled={!!busy} onClick={() => extractFrame(item)}>Extract frame</button>}
        {item.type !== "image" && (
          <button className={`dchip ${sceneIds.includes(item.id) ? "on" : ""}`}
            onClick={() => setSceneIds(sceneIds.includes(item.id) ? sceneIds.filter((x) => x !== item.id) : [...sceneIds, item.id])}>
            {sceneIds.includes(item.id) ? `Scene #${sceneIds.indexOf(item.id) + 1}` : "Add to scene"}
          </button>
        )}
        {item.type !== "image" && [0.5, 2].map((s) => (
          <button key={s} className="dchip" disabled={!!busy} onClick={() => remixVideo(item, s)}>{s}× remix</button>
        ))}
      </div>
    );
  }


  const [spec, setSpec] = useState(null);
  const [enhance, setEnhance] = useState(true);
  const [flowMode, setFlowMode] = useState("text"); // text | frames | ingredients
  const [sceneIds, setSceneIds] = useState([]);

  function localSpec(text) {
    const r = routeShot(text);
    return {
      subject: text, action: "subject moves naturally through the scene",
      setting: "", camera: r?.preset || preset, lighting: "cinematic lighting",
      mood: "", image_prompt: text + ", cinematic still frame, detailed, photorealistic",
      video_prompt: text + ". The subject performs the action with real physical motion over time, environment reacts, camera moves as directed, cinematic, smooth, no text, no watermark.",
      negative: "blurry, deformed, watermark, text, captions, logo, static image, frozen",
      shots: [{ beat: text, video_prompt: text }],
      source: "local parser (distilled router)", brain: "local",
    };
  }
  // Trending-brain router: which director brain reads the prompt (internal only).
  // Astra = native audio/video understanding; Opus = hardest multi-shot planning.
  // Paid brains run ONLY when the user added their own key backstage.
  function pickBrain(text) {
    if (brainChoice !== "auto") return brainChoice;
    const t = text.toLowerCase();
    if (/(sound|dialogue|voice|music|song|audio|speak|talking|lyrics|sing|reference video|match the video|like this video)/.test(t)) return "astra";
    const beats = (t.match(/\b(then|after that|finally|next|cut to|scene \d|shot \d)\b/g) || []).length;
    if (beats >= 2 || /(multi-shot|sequence|storyboard|short film|three acts)/.test(t) || text.length > 220) return "opus";
    return geminiKey.trim() ? "gemini" : "free";
  }
  async function compilePrompt(rawText) {
    const { clean: text } = guardrail(rawText);
    const instruction = `You are a film director prompt compiler for AI video. Understand the user's full intent, every specific detail, number, color, sequence and instruction. Return ONLY valid JSON, no markdown:
{"subject":"who/what, exact appearance","action":"what happens over time, in order, with physics","setting":"where, exact details","camera":"dolly-in|orbit|fpv|aerial|arc|crash-zoom|handheld|static","lighting":"...","mood":"...","image_prompt":"one detailed still first-frame prompt capturing subject+setting+lighting, no text","video_prompt":"one detailed motion prompt: subject action beat by beat over time, environment reacting, camera movement, ending state, no text no watermark","negative":"things to avoid","shots":[{"beat":"short label","video_prompt":"motion prompt for this beat only"}]}
Split shots into 1-3 beats ONLY if the idea has a clear sequence; otherwise 1 shot. Never drop a user detail. Never add text/captions unless asked.
User idea: ${text}`;
    const parseSpec = (body, source) => {
      const match = (body || "").match(/\{[\s\S]*\}/);
      if (!match) return null;
      try { const p = JSON.parse(match[0]); return p.video_prompt ? { ...p, source } : null; }
      catch { return null; }
    };
    const brain = pickBrain(text);
    const tryBrain = {
      astra: async () => { // GPT-6.3 Astra (OpenAI), paid, user's key only
        if (!openaiKey.trim()) return null;
        const r = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey.trim()}` },
          body: JSON.stringify({ model: "gpt-6.3-astra",
            messages: [{ role: "user", content: instruction }] }),
        });
        const d = await r.json();
        return parseSpec(d.choices?.[0]?.message?.content, "brain:astra");
      },
      opus: async () => { // Claude Opus 5.6 (Anthropic), paid, user's key only
        if (!anthropicKey.trim()) return null;
        const r = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": anthropicKey.trim(),
            "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
          body: JSON.stringify({ model: "claude-opus-5-6", max_tokens: 1500,
            messages: [{ role: "user", content: instruction }] }),
        });
        const d = await r.json();
        return parseSpec((d.content || []).map((c) => c.text || "").join(""), "brain:opus");
      },
      gemini: async () => {
        if (!geminiKey.trim()) return null;
        const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent", {
          method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey.trim() },
          body: JSON.stringify({ contents: [{ parts: [{ text: instruction }] }] }),
        });
        const d = await r.json();
        return parseSpec(d.candidates?.[0]?.content?.parts?.[0]?.text, "brain:gemini");
      },
      groq: async () => {
        if (!groqKey.trim()) return null;
        const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${groqKey.trim()}` },
          body: JSON.stringify({ model: "llama-3.3-70b-versatile",
            messages: [{ role: "user", content: instruction }] }),
        });
        const d = await r.json();
        return parseSpec(d.choices?.[0]?.message?.content, "brain:groq");
      },
    };
    // Preferred brain first, then the rest of the keyed chain; "free" skips keyed brains.
    const brainOrder = brain === "free" ? []
      : [brain, "astra", "opus", "gemini", "groq"].filter((b, i, a) => a.indexOf(b) === i);
    for (const b of brainOrder) {
      try { const sp = await tryBrain[b](); if (sp) return { ...sp, brain: b }; } catch {}
    }
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        let r, body;
        try {
          r = await fetch(`https://text.pollinations.ai/${encodeURIComponent(instruction)}?model=openai-fast`);
          body = await r.text();
          if (!r.ok && !body.includes("Free limit")) throw new Error("direct failed");
        } catch {
          r = await fetch("/api/brain", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ instruction }) });
          body = await r.text();
        }
        const match = body.match(/\{[\s\S]*\}/);
        if (r.ok && match) {
          const parsed = JSON.parse(match[0]);
          if (parsed.video_prompt) return { ...parsed, source: "AI director brain (free LLM)", brain: "free" };
        }
        if (body.includes("Free limit") || body.includes("at its limit") || body.includes("Retry after")) {
          if (attempt < 2) {
            setBusy("Director brain queue busy, retrying in 20s…");
            await new Promise((res) => setTimeout(res, 20000));
            continue;
          }
        }
        break;
      } catch { break; }
    }
    if (apiKey.trim()) {
      try {
        const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey.trim()}` },
          body: JSON.stringify({ model: "meta-llama/llama-3.3-70b-instruct:free",
            messages: [{ role: "user", content: instruction }] }),
        });
        const d = await r.json();
        const body = d.choices?.[0]?.message?.content || "";
        const match = body.match(/\{[\s\S]*\}/);
        if (match) {
          const parsed = JSON.parse(match[0]);
          if (parsed.video_prompt) return { ...parsed, source: "AI director brain (OpenRouter free LLM)", brain: "free" };
        }
      } catch {}
    }
    return localSpec(text);
  }
  async function enhancePrompt() {
    setError(""); setBusy("🧠 Director brain reading your prompt…");
    const s = await compilePrompt(prompt);
    setSpec(s);
    if (s.camera && PRESETS.some((p) => p[0] === s.camera)) setPreset(s.camera);
    setBusy("");
    setNotice(`Understood: ${s.subject || prompt}${s.shots?.length > 1 ? ` · ${s.shots.length} beats` : ""}. Check the shot spec below, edit anything, then Generate.`);
    return s;
  }
  async function stitchScene() {
    const clips = sceneIds.map((id) => library.find((i) => i.id === id)).filter(Boolean);
    if (clips.length < 2) { setError("Add at least 2 clips to the scene first (Scene button on library videos)."); return; }
    setError(""); setBusy("Stitching scene…"); setProgress(0);
    try {
      const cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      const mime = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm"]
        .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
      if (!mime) throw new Error("This browser can't record video.");
      const rec = new MediaRecorder(cv.captureStream(30), { mimeType: mime, videoBitsPerSecond: 8_000_000 });
      const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((res) => (rec.onstop = res));
      rec.start(200);
      for (let idx = 0; idx < clips.length; idx++) {
        const v = document.createElement("video");
        v.muted = true; v.playsInline = true; v.src = clips[idx].url;
        await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
        await v.play();
        await new Promise((resolve) => {
          const tick = () => {
            const ctx = cv.getContext("2d");
            const scale = Math.max(W / v.videoWidth, H / v.videoHeight);
            const dw = v.videoWidth * scale, dh = v.videoHeight * scale;
            ctx.fillStyle = "#000"; ctx.fillRect(0, 0, W, H);
            ctx.drawImage(v, (W - dw) / 2, (H - dh) / 2, dw, dh);
            setProgress(Math.round(((idx + (v.duration ? v.currentTime / v.duration : 1)) / clips.length) * 100));
            if (!v.ended) requestAnimationFrame(tick); else resolve();
          };
          requestAnimationFrame(tick);
        });
      }
      rec.stop(); await done;
      const blob = new Blob(chunks, { type: mime.split(";")[0] });
      const judge = derivedJudge(clips);
      await saveClip(blob, { preset, model: `scene x${clips.length}`, mode: "free", type: "video", ext: mime.includes("mp4") ? "mp4" : "webm", prompt, judge: judgeMeta(judge) });
      setNotice(takeNotice(judge, ` Scene stitched from ${clips.length} clips.`));
    } catch (e) { setError(e.message); }
    setBusy(""); setProgress(0);
  }


  // ---- Engine core: Kumail's 6 AI projects as one system ----
  // 1 Gateway: per-provider circuit breaker + quota ledger (his 01-llm-gateway)
  const [gateway, setGateway] = useState(() => {
    try { return JSON.parse(localStorage.getItem("mf-gateway") || "{}"); } catch { return {}; }
  });
  function gatewayRecord(id, ok, quotaSeconds = 60) {
    setGateway((g) => {
      const cur = g[id] || { fails: 0, openUntil: 0, calls: 0, quotaUsed: 0, lastOk: 0 };
      const next = { ...g, [id]: {
        fails: ok ? 0 : cur.fails + 1,
        openUntil: !ok && cur.fails + 1 >= 2 ? Date.now() + 30 * 60 * 1000 : cur.openUntil,
        calls: cur.calls + 1,
        quotaUsed: cur.quotaUsed + quotaSeconds,
        lastOk: ok ? Date.now() : cur.lastOk,
      } };
      localStorage.setItem("mf-gateway", JSON.stringify(next));
      return next;
    });
  }
  const circuitOpen = (id) => (gateway[id]?.openUntil || 0) > Date.now();
  // 2 Red-team guardrails: strip instructions that ruin generations
  function guardrail(text) {
    const blocked = [];
    let clean = text;
    for (const [re, why] of [
      [/\b(watermark|logo|subtitle|caption)s?\b/gi, "text overlays"],
      [/\b(4k|8k|ultra hd)\b/gi, "fake resolution tags"],
    ]) if (re.test(clean)) { blocked.push(why); clean = clean.replace(re, ""); }
    return { clean: clean.replace(/\s+/g, " ").trim(), blocked };
  }
  // 3 Judge: score a clip's real motion (frame difference), 0-100
  async function judgeClip(blob, shot = null) {
    try {
      const v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(blob);
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
      const cv = document.createElement("canvas"); cv.width = 64; cv.height = 64;
      const ctx = cv.getContext("2d", { willReadFrequently: true });
      const grab = async (t) => {
        v.currentTime = Math.min(t, Math.max(0, v.duration - 0.05));
        await new Promise((res) => { v.onseeked = res; setTimeout(res, 800); });
        ctx.drawImage(v, 0, 0, 64, 64);
        return ctx.getImageData(0, 0, 64, 64).data;
      };
      const frames = [];
      for (let i = 0; i < 17; i++) frames.push(await grab(v.duration * (0.02 + 0.06 * i))); // 17 samples: dark hole hid between 5 (Dec 29), 5-key morph hid between 9 (Dec 31 21:55)
      const pixel = judgeFrames(frames, 64, 64);
      pixel._first = frames[0]; pixel._last = frames[frames.length - 1];
      // Vision judge: sampled frames vs reference spec (realism authority).
      try {
        const vc = document.createElement("canvas"); vc.width = 216; vc.height = 384;
        const vctx = vc.getContext("2d"); const imgs = [];
        for (const f of [0.05, 0.35, 0.65, 0.95]) {
          v.currentTime = Math.min(v.duration * f, Math.max(0, v.duration - 0.05));
          await new Promise((res) => { v.onseeked = res; setTimeout(res, 800); });
          vctx.drawImage(v, 0, 0, 216, 384);
          imgs.push(vc.toDataURL("image/jpeg", 0.8).split(",")[1]);
        }
        const expectTransition = shot?.leg === "transition" || shot?.format === "model-to-real";
        const vr = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: "clip", images: imgs, expectTransition,
            spec: shot?.judgeSpec || (shot?.format ? carFormat(shot.format).judge : "photoreal real camera footage matching the prompt, real motion, handheld imperfect, zero text") }) });
        const vd = await vr.json().catch(() => ({}));
        if (vr.ok && typeof vd.score === "number") {
          const merged = combineJudge(pixel, vd, { expectTransition });
          merged._first = pixel._first; merged._last = pixel._last;
          return merged;
        }
      } catch {}
      const unverified = combineJudge(pixel, null); // vision down: never a pass
      unverified._first = pixel._first; unverified._last = pixel._last;
      return unverified;
    } catch { return null; }
  }
  // Reference gate: generate candidates, heuristic-score, best wins.
  // User can override by clicking a candidate thumbnail in the Agent UI.
  const candidatePickRef = useRef({});
  async function referenceGate(shot, idx) {
    let best = await referenceGateRound(shot, idx, "", 0, true, 0);
    if (best.score < REFERENCE_GATE.minScore && !best.picked) {
      setNotice(`Reference gate best ${best.score}/100 under ${REFERENCE_GATE.minScore} floor. Second candidate round with fix prompt...`);
      // Fix what actually failed: suffix built from round 1 vision flags,
      // not one generic string for every failure mode.
      const retry = await referenceGateRound(shot, idx, gateFixSuffix(best.flags), 424242, false, 1);
      if (retry.score > best.score) best = retry;
    }
    delete candidatePickRef.current[idx]; // pick was for those candidates only, never reuse next run/round
    // Hard floor (Dec 27 21:55): a sub-floor frame used to proceed with a
    // warning and burn scarce video quota on a take the gate already knew
    // was wrong angle/scene. Stop before filming; candidates stay clickable
    // as an explicit user override on rerun.
    if (best.score < REFERENCE_GATE.minScore && !best.picked)
      throw new Error(`reference gate floor: best start frame ${best.score}/100 under ${REFERENCE_GATE.minScore} after two rounds, video quota not burned. Click a candidate to override, or run again for fresh candidates.`);
    return best.blob;
  }
  async function referenceGateRound(shot, idx, promptSuffix, seedBase, applyPick = false, variantOffset = 0) {
    const cands = [];
    for (let c = 0; c < REFERENCE_GATE.candidates; c++) {
      setAgentBusy(`Reference gate: candidate ${c + 1} of ${REFERENCE_GATE.candidates}, rear three-quarter, black wheels, rainy windowsill...`);
      const variants = shot.format === "model-to-real" && shot.subject ? imageVariants(shot.subject) : null;
      // cleanPrompt: round-2 fix suffix stacking onto a 4-dark-word
      // variant ordered margin+filling and 8 dark words (Jan 1 11:55).
      const candPrompt = cleanPrompt((variants ? variants[(c + variantOffset) % variants.length] : shot.image_prompt) + promptSuffix);
      const blob = await fetchAIImage(candPrompt, aspect, (x) => setAgentBusy(x), seedBase + 1000 + idx * 131 + c * 7919 + Math.floor(Math.random() * 500));
      let score = 0;
      try {
        const bmp = await createImageBitmap(blob);
        const cv = document.createElement("canvas"); cv.width = 64; cv.height = 64;
        const ctx = cv.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(bmp, 0, 0, 64, 64);
        score = scoreFramePixels(ctx.getImageData(0, 0, 64, 64).data, 64, 64);
      } catch {}
      cands.push({ blob, score, url: URL.createObjectURL(blob) });
    }
    // Vision gate overrides heuristic when Gemini answers.
    let visionOk = false;
    const imgs = [];
    const FLAG_KEYS = ["text", "plate", "wrongColor", "badAngle", "badScene", "cropped",
      "weakComposition", "highAngle", "wing", "wrongWheels", "duplicateCar", "tooDark"];
    try {
      setAgentBusy("Reference gate: vision brain scoring candidates against rear three-quarter spec...");
      for (const c of cands) {
        const buf = new Uint8Array(await c.blob.arrayBuffer());
        let bin = ""; for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode(...buf.subarray(i, i + 8192));
        imgs.push(btoa(bin));
      }
      const vr = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images: imgs, spec: shot.format ? carFormat(shot.format).gate : shot.image_prompt }) });
      const vd = await vr.json().catch(() => ({}));
      if (vr.ok && Array.isArray(vd.scores)) {
        visionOk = true;
        vd.scores.forEach((sc, i) => { if (cands[i]) {
          cands[i].heuristic = cands[i].score; cands[i].score = sc;
          cands[i].flags = Object.fromEntries(FLAG_KEYS.map((k) => [k, !!vd[k]?.[i]]));
        } });
        // Fail closed (Dec 27 23:55): a short scores array left the
        // unscored candidates on raw heuristic scores, which can clear
        // the floor with angle/scene never checked. Cap them under it.
        cands.forEach((c, i) => { if (typeof vd.scores[i] !== "number") {
          c.heuristic = c.score; c.score = Math.min(c.score, REFERENCE_GATE.minScore - 1);
          c.flags = c.flags || {};
        } });
        setNotice(`Vision gate (${vd.model}): ${vd.why || "best candidate picked"}`);
      }
    } catch {}
    if (!visionOk) {
      // Heuristic pixels cannot see angle, scene, plate, or duplicates, yet
      // a sharp night frame scores over the floor. Cap unverified frames
      // under the floor so a vision outage cannot burn video quota on an
      // unchecked take; explicit candidate pick still overrides.
      cands.forEach((c) => { c.heuristic = c.score; c.score = Math.min(c.score, REFERENCE_GATE.minScore - 1); });
      setNotice("Vision gate unavailable: heuristic scores capped under the floor, video quota protected. Click a candidate to override.");
    }
    // Solo confirm (Dec 27 22:55): batch grading inflated a one-taillight
    // side-rear frame to 90; the same frame graded alone scored 30 with
    // badAngle. Every at/above-floor candidate is re-gated alone and keeps
    // the lower score, flags merged, before it can burn video quota.
    if (visionOk) {
      for (let i = 0; i < cands.length; i++) {
        if (cands[i].score < REFERENCE_GATE.minScore) continue;
        // Fail closed (Dec 27 23:55): solo confirm used to swallow its
        // own errors and keep the batch score, so a vision hiccup let
        // exactly the batch-inflated frame it exists to catch burn quota.
        let confirmed = false;
        try {
          setAgentBusy("Reference gate: solo confirm on passing candidate...");
          const sr = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ images: [imgs[i]], spec: shot.format ? carFormat(shot.format).gate : shot.image_prompt }) });
          const sd = await sr.json().catch(() => ({}));
          if (sr.ok && Array.isArray(sd.scores) && typeof sd.scores[0] === "number") {
            confirmed = true;
            if (sd.scores[0] < cands[i].score)
              setNotice(`Solo confirm caught a batch-inflated candidate: ${cands[i].score} -> ${sd.scores[0]} (${sd.why || "re-gated alone"}).`);
            cands[i].score = Math.min(cands[i].score, sd.scores[0]);
            cands[i].flags = Object.fromEntries(FLAG_KEYS.map((k) => [k, !!(cands[i].flags?.[k] || sd[k]?.[0])]));
          }
        } catch {}
        if (!confirmed) {
          cands[i].score = Math.min(cands[i].score, REFERENCE_GATE.minScore - 1);
          setNotice("Solo confirm unavailable: passing candidate capped under the floor, video quota protected. Click a candidate to override.");
        }
      }
    }
    const picked = applyPick ? candidatePickRef.current[idx] : null;
    if (picked == null) {
      // Zoom-check every candidate at/above floor, best first, until one
      // passes. Checking only the winner let a capped winner hand the win
      // to an unchecked runner-up carrying its own plate.
      for (const top of [...cands].sort((a, b) => b.score - a.score)) {
        if (top.score < REFERENCE_GATE.minScore) break;
        try {
          setAgentBusy("Reference gate: zoom check on winner rear bumper for plate or text...");
          const bmp = await createImageBitmap(top.blob);
          // Full width, down to the sill: a low small car put its plate below
          // the old center crop and the check passed it.
          const cv = document.createElement("canvas"); cv.width = 720; cv.height = 750;
          cv.getContext("2d").drawImage(bmp, 0, bmp.height * 0.25,
            bmp.width, bmp.height * 0.73, 0, 0, 720, 750);
          const pr = await fetch("/api/vision", { method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: "platecheck", images: [cv.toDataURL("image/jpeg", 0.9).split(",")[1]] }) });
          const pd = await pr.json().catch(() => ({}));
          if (pr.ok && (pd.plate || pd.text)) {
            top.score = Math.min(top.score, 40);
            setNotice(`Plate zoom check failed a candidate (${pd.why || "plate or text on bumper"}), capped at 40, checking next.`);
            continue;
          }
          if (!pr.ok || typeof pd.plate !== "boolean" || typeof pd.text !== "boolean") {
            // Fail closed (Dec 27 23:55): zoom check used to treat vision
            // unavailable as a clean bumper. Unchecked is not clean.
            top.score = Math.min(top.score, REFERENCE_GATE.minScore - 1);
            setNotice("Plate zoom check unavailable: candidate capped under the floor, video quota protected. Click a candidate to override.");
            continue;
          }
          break; // clean bumper confirmed: this candidate stands
        } catch {
          top.score = Math.min(top.score, REFERENCE_GATE.minScore - 1);
          setNotice("Plate zoom check unavailable: candidate capped under the floor, video quota protected. Click a candidate to override.");
          continue;
        }
      }
    }
    const best = (picked != null && cands[picked]) ? cands[picked]
      : cands.reduce((a, b) => (b.score > a.score ? b : a), cands[0]);
    best.picked = picked != null && !!cands[picked];
    setShotState((st) => ({ ...st, [idx]: { ...st[idx], candidates: cands.map((c) => ({ url: c.url, score: c.score })),
      gateScore: best.score } }));
    setNotice(`Reference gate: best start frame scored ${best.score}/100 of ${cands.length} candidates. Click another candidate to override.`);
    return best;
  }
  async function extractLastFrame(blob) {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(blob);
    await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
    v.currentTime = Math.max(0, v.duration - 0.08);
    await new Promise((res) => { v.onseeked = res; setTimeout(res, 900); });
    const cv = document.createElement("canvas");
    cv.width = v.videoWidth || 512; cv.height = v.videoHeight || 704;
    cv.getContext("2d").drawImage(v, 0, 0);
    return new Promise((res) => cv.toBlob(res, "image/jpeg", 0.92));
  }
  // Finish pass: upscale to 1080x1920, grade, sharpen feel, handheld shake.
  async function finishClip(blob) {
    try {
      const v = document.createElement("video");
      v.muted = true; v.playsInline = true; v.src = URL.createObjectURL(blob);
      await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
      // Output follows source aspect: forcing 1080x1920 cover-cropped
      // landscape/square clips down to a vertical slice.
      const srcA = (v.videoWidth || 9) / (v.videoHeight || 16);
      const [OW, OH] = srcA < 0.8 ? [1080, 1920] : srcA > 1.25 ? [1920, 1080] : [1080, 1080];
      const cv = document.createElement("canvas"); cv.width = OW; cv.height = OH;
      const mime = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm"]
        .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
      if (!mime) return blob;
      const rec = new MediaRecorder(cv.captureStream(30), { mimeType: mime, videoBitsPerSecond: 10_000_000 });
      const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const done = new Promise((res) => (rec.onstop = res));
      rec.start(200); await v.play();
      let jx = 0, jy = 0, jr = 0; // was undeclared: strict-mode throw, caught below, finish silently never ran
      await new Promise((resolve) => {
        setTimeout(resolve, ((v.duration || 5) + 3) * 1000); // stall guard: ended may never fire
        const tick = () => {
          const ctx = cv.getContext("2d");
          const t = v.currentTime;
          jx = Math.max(-9, Math.min(9, jx + (Math.random() - 0.5) * 3.2));
          jy = Math.max(-8, Math.min(8, jy + (Math.random() - 0.5) * 2.8));
          jr = Math.max(-0.006, Math.min(0.006, jr + (Math.random() - 0.5) * 0.0016));
          const shakeX = jx, shakeY = jy;
          const scale = Math.max(OW / v.videoWidth, OH / v.videoHeight) * 1.04;
          const dw = v.videoWidth * scale, dh = v.videoHeight * scale;
          ctx.fillStyle = "#000"; ctx.fillRect(0, 0, OW, OH);
          ctx.filter = "contrast(1.12) saturate(1.18) brightness(1.02)";
          ctx.save(); ctx.translate(OW / 2, OH / 2); ctx.rotate(jr); ctx.translate(-OW / 2, -OH / 2);
          ctx.drawImage(v, (OW - dw) / 2 + shakeX, (OH - dh) / 2 + shakeY, dw, dh); ctx.restore();
          ctx.filter = "none";
          if (!v.ended) requestAnimationFrame(tick); else resolve();
        };
        requestAnimationFrame(tick);
      });
      rec.stop(); await done;
      const out = new Blob(chunks, { type: mime.split(";")[0] });
      return out.size > 50000 ? out : blob;
    } catch { return blob; }
  }
  // 4 RAG prompt memory: retrieve closest past prompt/spec from library
  function recallPrompt(text) {
    const words = new Set(text.toLowerCase().match(/[a-z0-9]+/g) || []);
    let best = null, bestScore = 0;
    for (const item of library) {
      if (!item.prompt) continue;
      const iw = new Set(item.prompt.toLowerCase().match(/[a-z0-9]+/g) || []);
      const score = [...words].filter((w) => iw.has(w)).length / Math.max(1, words.size);
      if (score > bestScore) { bestScore = score; best = item; }
    }
    return bestScore > 0.35 ? { item: best, score: bestScore } : null;
  }

  async function shareResult() {
    if (!result) return;
    const file = new File([result.blob], `vima-${result.preset}.${result.ext || "webm"}`, { type: result.blob.type });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: "Vima clip" }).catch(() => {});
  }


  // ---- Visual canvas editor: draggable nodes, pan, zoom, live wires ----
  const NODE_W = { prompt:320, reference:320, character:320, emotion:300, audio:300, camera:330, director:340, format:340, preview:380 };
  const DEFAULT_POS = { prompt:[30,30], reference:[30,320], character:[30,610], emotion:[400,30], audio:[400,300], camera:[400,590],
    director:[780,30], format:[780,470], preview:[1170,60] };
  const [emotion, setEmotion] = useState("Joy");
  const [emotionLevel, setEmotionLevel] = useState(70);
  const [voiceScript, setVoiceScript] = useState("");
  const [voiceMute, setVoiceMute] = useState(false);
  const [charName, setCharName] = useState("");
  const [refUrl, setRefUrl] = useState("");
  const [backstageOpen, setBackstageOpen] = useState(false);
  const [selNode, setSelNode] = useState("prompt");
  const [nodePos, setNodePos] = useState(() => {
    try { return { ...DEFAULT_POS, ...JSON.parse(localStorage.getItem("mf-canvas-pos") || "{}") }; }
    catch { return DEFAULT_POS; }
  });
  const [cview, setCview] = useState({ x: 0, y: 0, k: 0.3 });
  const canvasBoxRef = useRef(null);
  const pointersRef = useRef(new Map());
  const dragRef = useRef(null);
  useEffect(() => { try { localStorage.setItem("mf-canvas-pos", JSON.stringify(nodePos)); } catch {} }, [nodePos]);
  const clampK = (k) => Math.min(1.8, Math.max(0.3, k));
  function zoomAt(cx, cy, factor) {
    setCview((v) => { const k = clampK(v.k * factor);
      return { k, x: cx - (cx - v.x) * (k / v.k), y: cy - (cy - v.y) * (k / v.k) }; });
  }
  function zoomBtn(factor) {
    const box = canvasBoxRef.current; if (!box) return;
    zoomAt(box.clientWidth / 2, box.clientHeight / 2, factor);
  }
  function resetView() {
    // Default framing: 30% zoom, node cluster centered in the canvas.
    const box = canvasBoxRef.current;
    const k = 0.3, cx = 790, cy = 470;
    if (!box) { setCview({ x: 0, y: 0, k }); return; }
    setCview({ k, x: Math.round(box.clientWidth / 2 - cx * k),
      y: Math.round(box.clientHeight / 2 - cy * k) });
  }
  const centeredRef = useRef(false);
  useEffect(() => {
    if (view !== "app" || tab !== "generate" || centeredRef.current) return;
    let tries = 0;
    const t = setInterval(() => {
      if (canvasBoxRef.current) { centeredRef.current = true; resetView(); clearInterval(t); }
      else if (++tries > 30) clearInterval(t);
    }, 100);
    return () => clearInterval(t);
  }, [view, tab]);
  function focusNode(id) {
    setSelNode(id); setAgentOpen(false); setFilmOpen(false); setTab("generate");
    const box = canvasBoxRef.current; if (!box) return;
    const [nx, ny] = nodePos[id] || [0, 0];
    setCview((v) => ({ ...v, x: box.clientWidth / 2 - (nx + NODE_W[id] / 2) * v.k,
      y: Math.max(10, box.clientHeight / 2 - (ny + 140) * v.k) }));
  }
  const [dragNode, setDragNode] = useState("");
  const cviewRef = useRef(cview); cviewRef.current = cview;
  const nodePosRef = useRef(nodePos); nodePosRef.current = nodePos;
  function nodePointerDown(e, id) {
    setSelNode(id);
    // Inputs, buttons and media stay fully usable; drag from anywhere else
    // on the node (header, padding, labels, empty space).
    if (e.target.closest("input,textarea,select,button,a,label,video,[contenteditable]")) return;
    e.stopPropagation();
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    setDragNode(id);
    dragRef.current = { kind: "node", id, sx: e.clientX, sy: e.clientY, orig: nodePosRef.current[id] };
  }
  useEffect(() => {
    const move = (e) => {
      const d = dragRef.current; if (!d || d.kind !== "node") return;
      const k = cviewRef.current.k;
      const dx = (e.clientX - d.sx) / k, dy = (e.clientY - d.sy) / k;
      setNodePos((p) => ({ ...p, [d.id]: [Math.round(d.orig[0] + dx), Math.round(d.orig[1] + dy)] }));
    };
    const up = () => { if (dragRef.current?.kind === "node") { dragRef.current = null; setDragNode(""); } };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    return () => { window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
  }, []);
  function canvasPointerDown(e) {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const pts = [...pointersRef.current.values()];
      dragRef.current = { kind: "pinch", d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), view: cview,
        mx: (pts[0].x + pts[1].x) / 2, my: (pts[0].y + pts[1].y) / 2 };
      return;
    }
    if (e.target === e.currentTarget || e.target.classList?.contains("vworld") || e.target.tagName === "svg" || e.target.tagName === "path") {
      dragRef.current = { kind: "pan", sx: e.clientX, sy: e.clientY, orig: cview };
    }
  }
  function canvasPointerMove(e) {
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = dragRef.current; if (!d) return;
    if (d.kind === "node") {
      const dx = (e.clientX - d.sx) / cview.k, dy = (e.clientY - d.sy) / cview.k;
      setNodePos((p) => ({ ...p, [d.id]: [Math.round(d.orig[0] + dx), Math.round(d.orig[1] + dy)] }));
    } else if (d.kind === "pan") {
      setCview({ ...d.orig, x: d.orig.x + e.clientX - d.sx, y: d.orig.y + e.clientY - d.sy });
    } else if (d.kind === "pinch" && pointersRef.current.size >= 2) {
      const pts = [...pointersRef.current.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const box = canvasBoxRef.current?.getBoundingClientRect();
      const cx = d.mx - (box?.left || 0), cy = d.my - (box?.top || 0);
      const k = clampK(d.view.k * (dist / Math.max(1, d.d)));
      setCview({ k, x: cx - (cx - d.view.x) * (k / d.view.k), y: cy - (cy - d.view.y) * (k / d.view.k) });
    }
  }
  function canvasPointerUp(e) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2 && dragRef.current?.kind === "pinch") dragRef.current = null;
    else if (pointersRef.current.size === 0) dragRef.current = null;
  }
  function canvasWheel(e) {
    const box = canvasBoxRef.current?.getBoundingClientRect(); if (!box) return;
    zoomAt(e.clientX - box.left, e.clientY - box.top, e.deltaY < 0 ? 1.1 : 0.9);
  }
  const stage = !busy ? "" : /understanding|reading/i.test(busy) ? "Understand"
    : /casting|image/i.test(busy) ? "Cast" : /judging/i.test(busy) ? "Judge" : "Film";
  function speakVoice() {
    try { const u = new SpeechSynthesisUtterance(voiceScript.trim() || "Vima directs your shot.");
      u.rate = voice.includes("Deep") ? 0.85 : voice.includes("Bright") ? 1.1 : 1;
      u.pitch = voice.includes("Deep") ? 0.6 : voice.includes("Bright") ? 1.3 : 1;
      speechSynthesis.cancel(); speechSynthesis.speak(u); } catch {}
  }
  const nodeHead = (id, title, sub) => (
    <div className="vnodehead" title="Drag to move">
      <span className="vdrag" aria-hidden="true">⠿</span><b>{title}</b>{sub && <span>{sub}</span>}
      <i className={`vport ${stage ? "live" : ""}`} />
    </div>
  );
  const wire = (id) => {
    const [x, y] = nodePos[id]; const [px, py] = nodePos.preview;
    const x1 = x + NODE_W[id], y1 = y + 34, x2 = px, y2 = py + 120 + Object.keys(DEFAULT_POS).indexOf(id) * 26;
    return `M ${x1} ${y1} C ${x1 + 90} ${y1}, ${x2 - 90} ${y2}, ${x2} ${y2}`;
  };


  // ---- Vima Agent: creative operator. Plain outcome in, finished pack out.
  // Playbooks transfer how Pulse works: reference study, shot plan, prompt
  // craft, camera language, judge gates, reroll weak takes, assemble, caption.
  const OPERATOR_PLAYBOOK = [
    "OPERATOR PLAYBOOK (always apply): Study the brief like a reference: subject, mood, platform, length, must-keep details. Never drop a user detail.",
    "Plan 3 to 5 shots with a hook in shot 1. One clear subject per shot. Real motion in every shot, never a still with zoom.",
    "Prompt craft: image_prompt is one detailed still first frame, no text. video_prompt is beat by beat physical motion, environment reacting, camera move named, ending state, no text, no watermark.",
    "Camera language: name the physical move, speed, what it reveals, where it ends. Never the empty film-look word. Dolly-in intimacy, pull-back rule reveal, prop-pan to a reacting object, rack-focus to glowing detail, arc to profile, two-shot push, cosmic pull-back for scale break, CTA hold with negative space lower left, handheld for UGC, static for loops.",
    "Retention rule (lemon_carpet DhgljyToCUn): " + RETENTION_RULE,
    "One-generation dialogue sequence: " + ONE_GENERATION_SEQUENCE,
    "Judge gates: motion, angle consistency, wheel-zone motion, text or watermark risk. Any fail rerolls that leg up to 2 times within quota, best take kept. Weak hook gets rerolled first.",
    "Reference gate: start frame must match the reference angle and details. Generate 3 candidates, score them, best wins, user can override.",
    "Shot legs: transitions are two legs, transition leg then drive leg, last frame of leg 1 is first frame of leg 2 for a match cut.",
    "Edit and remix: keep originals, variations and frame extracts go to library, stitch shots in plan order.",
    "Caption and hooks: first line is the hook, second line the invite or call to action, hashtags last. No em dashes.",
    "Export specs: Reels/TikTok/Shorts 9:16, YouTube 16:9, feed 1:1 or 4:5. Original aspect, AI label on, cover frame is the hook shot, verify full screen.",
    "Free first: free brains and engines by default. Pro brains only with the user key or credits, never billed silently.",
  ].join("\n");
  const [packs, setPacks] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem("mf-agent-packs") || "null");
      if (!Array.isArray(saved) || !saved.length) return SEED_PACKS;
      const missing = SEED_PACKS.filter((x) => !saved.some((y) => y.id === x.id));
      return [...missing, ...saved]; } catch { return SEED_PACKS; }
  });
  const [packId, setPackId] = useState("seattle-viral");
  const [agentBrief, setAgentBrief] = useState("Make one like sea_ai: winter Pike Place morph reel, people in frame, hook text frame 1");
  const [agentPlan, setAgentPlan] = useState(null);
  const [agentApproved, setAgentApproved] = useState(false);
  const [agentBusy, setAgentBusy] = useState("");
  const [shotState, setShotState] = useState({}); // idx -> {status, judge, url, ext}
  const [agentPack, setAgentPack] = useState(null); // finished content pack
  const [packEditOpen, setPackEditOpen] = useState(false);
  const [feedback, setFeedback] = useState(() => {
    try { const saved = JSON.parse(localStorage.getItem("mf-viral-feedback") || "null");
      return Array.isArray(saved) && saved.length ? saved : SEED_FEEDBACK; } catch { return SEED_FEEDBACK; }
  });
  const [fbForm, setFbForm] = useState({ url: "", account: "@sea_ai_", style: "", views: "", likes: "", comments: "" });
  function saveFeedback(next) { setFeedback(next); try { localStorage.setItem("mf-viral-feedback", JSON.stringify(next)); } catch {} }
  function styleWeights() {
    const scored = feedback.map((f) => ({ ...f, score: (Number(f.views) || 0) + (Number(f.likes) || 0) * 10 + (Number(f.comments) || 0) * 15 }))
      .sort((a, b) => b.score - a.score);
    if (!scored.length) return "No post feedback yet.";
    return scored.slice(0, 6).map((f) => `${f.account} "${f.style}" views ${f.views ?? "unknown"} likes ${f.likes ?? "unknown"} comments ${f.comments ?? "unknown"}. ${f.note || ""}`).join("\n");
  }
  function addFeedback() {
    if (!fbForm.url && !fbForm.style) return;
    saveFeedback([{ id: `fb-${Date.now()}`, ...fbForm,
      views: fbForm.views === "" ? null : Number(fbForm.views),
      likes: fbForm.likes === "" ? null : Number(fbForm.likes),
      comments: fbForm.comments === "" ? null : Number(fbForm.comments),
      note: "User reported result.", at: new Date().toISOString().slice(0, 10) }, ...feedback]);
    setFbForm({ url: "", account: fbForm.account, style: "", views: "", likes: "", comments: "" });
    setNotice("Feedback saved. Next plan cites what worked and weights styles by views, likes, comments.");
  }
  function importFeedback(file) {
    if (!file) return;
    file.text().then((text) => {
      let rows = [];
      try { const j = JSON.parse(text); rows = Array.isArray(j) ? j : j.rows || []; }
      catch { const lines = text.trim().split(/\r?\n/); const head = lines[0].split(",").map((h) => h.trim().toLowerCase());
        rows = lines.slice(1).map((l) => { const v = l.split(","); const o = {}; head.forEach((h, i) => o[h] = (v[i] || "").trim()); return o; }); }
      const mapped = rows.map((r, i) => ({ id: `imp-${Date.now()}-${i}`,
        account: r.account || "@sea_ai_", style: r.style || r.hook || r.hook_line || r.car || "imported post",
        url: r.url || r.post_url || "", views: r.views === "" || r.views == null ? (r.views_24h ? Number(r.views_24h) : null) : Number(r.views),
        likes: r.likes === "" || r.likes == null ? (r.likes_24h ? Number(r.likes_24h) : null) : Number(r.likes),
        comments: r.comments === "" || r.comments == null ? (r.comments_24h ? Number(r.comments_24h) : null) : Number(r.comments),
        note: "Imported analytics.", at: r.date || r.date_pt || "" })).filter((r) => r.style || r.url);
      if (mapped.length) { saveFeedback([...mapped, ...feedback]); setNotice(`Imported ${mapped.length} analytics rows. Style weights updated.`); }
      else setError("No analytics rows found in that file. Use CSV or JSON with url, views, likes, comments.");
    }).catch(() => setError("Could not read that analytics file."));
  }
  const [agentOpen, setAgentOpen] = useState(false);
  const [brainStatus, setBrainStatus] = useState(null);
  const [brainTest, setBrainTest] = useState("");
  useEffect(() => { if (agentOpen && !brainStatus) fetch("/api/agent").then((r) => r.json()).then(setBrainStatus).catch(() => setBrainStatus({ serverBrain: false, brains: [] })); }, [agentOpen]);
  async function testBrain() {
    setBrainTest("Testing brains with a real Seattle hook request...");
    const got = await brainText('Reply ONLY JSON {"ok":true,"hook":"one short hook line for a winter Pike Place Seattle reel"}');
    const errs = got?.errors?.length
      ? ` Server brain errors: ${got.errors.map((e) => `${e.brain}: ${e.error}`).join(" | ")}` : "";
    setBrainTest(got ? `${got.brain} answered: ${got.text.slice(0, 220)}${errs}`
      : `No brain answered.${errs} Free brain may be at its limit. Add a free Gemini key (recommended, no card) or Groq key in Backstage and test again.`);
  }
  const activePack = packs.find((x) => x.id === packId) || packs[0];
  function savePacks(next) { setPacks(next); try { localStorage.setItem("mf-agent-packs", JSON.stringify(next)); } catch {} }
  function agentInstruction() {
    return `You are Vima Agent, a creative operator who makes finished social video packs the way a top creative producer does. Plan the whole pack, do not ask questions.
${OPERATOR_PLAYBOOK}
KNOWLEDGE PACK (${activePack.name}):\n${activePack.knowledge}
BRIEF: ${agentBrief}
Return ONLY valid JSON, no markdown:
{"title":"short pack title","hook":"on-screen hook line for shot 1","shots":[{"label":"short label","image_prompt":"detailed still first frame, no text","video_prompt":"beat by beat motion, camera move, ending state, no text no watermark","camera":"dolly-in|orbit|fpv|aerial|arc|crash-zoom|handheld|static","emotion":"one word","audio":"music or voice direction","duration":4}],"caption":"hook line, invite line, no em dashes","hashtags":["#tag"],"seedComment":"pinned comment that starts replies","checklist":["posting step"]}
3 to 5 shots. Aspect ${aspect}. Every shot must be generatable as one AI video clip. Cars model-to-real briefs: shot 1 is the transition leg with rear three-quarter reference gate, shot 2 is the drive leg chained from leg 1 last frame, handheld imperfect, zero text.`;
  }
  function parsePlan(text, brain) {
    const m = (text || "").match(/\{[\s\S]*\}/); if (!m) return null;
    try { const plan = JSON.parse(m[0]);
      if (!Array.isArray(plan.shots) || !plan.shots.length) return null;
      return { ...plan, brain, hashtags: plan.hashtags || activePack.hashtags,
        checklist: plan.checklist?.length ? plan.checklist : activePack.checklist,
        seedComment: plan.seedComment || "", caption: plan.caption || "" };
    } catch { return null; }
  }
  function localPlan() {
    const b = agentBrief.toLowerCase();
    if (packId === "cars-redline") {
      const legs = expandLegs({ shots: [{ subject: /c63/i.test(agentBrief) ? "dark grey Mercedes-AMG C63 S with black AMG wheels" : agentBrief }] }, packId);
      return { title: "Model to real car reel", hook: "", shots: legs, brain: "local playbook, quality loop",
        caption: "in the rain just hits different\ndrive it or garage it? follow for daily dream cars",
        hashtags: activePack.hashtags, seedComment: "drive it or garage it?", checklist: activePack.checklist };
    }
    const sea = packId === "seattle" || packId === "seattle-viral";
    const winter = /winter|snow|christmas|holiday/.test(b);
    const home = /home|follower|plate|house/.test(b);
    const under = /underground|haunted|tunnel/.test(b);
    const season = winter ? "soft snow falling, warm market lights glowing through it, breath in cold air" : "gentle rain, neon reflections on wet pavement";
    const shots = sea ? [
      { label: "Hook: Pike Place sign", camera: "dolly-in", emotion: "Awe", duration: 4,
        image_prompt: `Pike Place Market sign and clock at blue hour, ${season}, cinematic Seattle game render, stylized real, deep teal and warm amber, vertical composition, no text overlay`,
        video_prompt: `Slow dolly-in toward the Pike Place Market sign and clock, ${season}, crowd silhouettes moving below, lights flickering on, dreamy wet Seattle mood, ending on the glowing sign, no text, no watermark`,
        audio: "Chill lo-fi piano, soft city ambience" },
      { label: "Rachel and the market", camera: "arc", emotion: "Joy", duration: 4,
        image_prompt: `Rachel the bronze pig at Pike Place Market with flowers and market stalls behind, ${season}, warm light, cinematic game render, no text overlay`,
        video_prompt: `Gentle arc around Rachel the pig as market life moves behind her, vendors and flowers in soft focus, ${season}, warm and romantic, no text, no watermark`,
        audio: "Lo-fi beat continues, market murmur" },
      under
        ? { label: "Haunted Underground", camera: "fpv", emotion: "Tension", duration: 4,
            image_prompt: "Haunted Seattle Underground brick arch tunnel, shafts of dusty light, old storefronts below street level, cinematic game render, no text overlay",
            video_prompt: "Slow fpv glide through the haunted Seattle Underground arches, dust in light shafts, a distant figure crosses and vanishes, quiet and eerie, no text, no watermark",
            audio: "Low ambient drone, distant dripping water" }
        : { label: home ? "Follower home reveal" : "Waterfront dream", camera: "orbit", emotion: "Calm", duration: 4,
            image_prompt: home
              ? `Cozy follower home on a quiet Seattle street at dusk, warm windows, name plate by the front door, ${season}, cinematic game render, no readable text`
              : `Seattle waterfront and Great Wheel at dusk, ferry crossing Elliott Bay, ${season}, reflections on the water, cinematic game render, no text overlay`,
            video_prompt: home
              ? `Orbit from the street to the front door name plate, door opens to warm interior light, ${season}, inviting and dreamy, ending inside the doorway, no readable text, no watermark`
              : `Slow orbit over the waterfront as the Great Wheel turns and a ferry crosses, ${season}, reflections shimmering, ending wide on the skyline, no text, no watermark`,
            audio: "Lo-fi piano resolves, ferry horn far away" },
      { label: "Finale: city wide", camera: "aerial", emotion: "Awe", duration: 4,
        image_prompt: `Aerial downtown Seattle at dusk, Space Needle and Pike Place in frame, ${season}, cinematic game render, no text overlay`,
        video_prompt: `Aerial pull-back over downtown Seattle, city lights coming on through ${winter ? "falling snow" : "rain haze"}, ferry lights on the bay, quiet romantic finale that loops back to the market, no text, no watermark`,
        audio: "Beat fades, city ambience" },
    ] : [
      { label: "Hook", camera: "dolly-in", emotion: "Awe", duration: 4,
        image_prompt: `${agentBrief}, cinematic still frame, detailed, photorealistic, no text overlay`,
        video_prompt: `${agentBrief}. Subject performs the action with real physical motion, environment reacts, slow dolly-in, ending on the strongest frame, no text, no watermark`,
        audio: "Music matched to mood" },
      { label: "Proof beat", camera: "arc", emotion: "Joy", duration: 4,
        image_prompt: `${agentBrief}, close detail shot, cinematic, no text overlay`,
        video_prompt: `${agentBrief}. Closer angle, the key detail in motion, gentle arc, satisfying payoff, no text, no watermark`,
        audio: "Beat continues" },
      { label: "Finale", camera: "orbit", emotion: "Calm", duration: 4,
        image_prompt: `${agentBrief}, wide hero frame, cinematic, no text overlay`,
        video_prompt: `${agentBrief}. Wide orbit reveal, everything resolves, final frame echoes the hook for a clean loop, no text, no watermark`,
        audio: "Music resolves" },
    ];
    return {
      title: sea ? (winter ? "Winter Pike Place reel" : "Dreamy Seattle reel") : "Vima content pack",
      hook: sea ? (home ? "POV: your home is inside this Seattle game" : "Seattle, but make it a dream") : "Watch this",
      shots, brain: "local playbook",
      caption: sea
        ? `${winter ? "winter pike place" : "rainy seattle"} in our seattle game.\nyour home is next, follow and comment your name`
        : `${agentBrief}\nmade with vima, one prompt and every top model`,
      hashtags: activePack.hashtags,
      seedComment: sea ? "comment your name and i will build your home in the city" : "what should vima make next?",
      checklist: activePack.checklist,
    };
  }
  async function brainText(instruction) {
    // 1) Server brain (env keys, never exposed) 2) user browser keys 3) free brain
    let brainErrors = [];
    try {
      const r = await fetch("/api/agent", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction }) });
      const d = await r.json().catch(() => ({}));
      brainErrors = d.brainErrors || [];
      if (r.ok && d.text) return { text: d.text, brain: d.model ? `${d.brain} (${d.model})` : d.brain, errors: brainErrors };
    } catch {}
    const keyed = [
      ["opus", anthropicKey, async () => {
        const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
          headers: { "Content-Type": "application/json", "x-api-key": anthropicKey.trim(),
            "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
          body: JSON.stringify({ model: "claude-opus-5-6", max_tokens: 2500, messages: [{ role: "user", content: instruction }] }) });
        const d = await r.json(); return (d.content || []).map((c) => c.text || "").join(""); }],
      ["astra", openaiKey, async () => {
        const r = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${openaiKey.trim()}` },
          body: JSON.stringify({ model: "gpt-6.3-astra", messages: [{ role: "user", content: instruction }] }) });
        const d = await r.json(); return d.choices?.[0]?.message?.content || ""; }],
      ["gemini", geminiKey, async () => {
        const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
          { method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": geminiKey.trim() },
            body: JSON.stringify({ contents: [{ parts: [{ text: instruction }] }] }) });
        const d = await r.json(); return d.candidates?.[0]?.content?.parts?.[0]?.text || ""; }],
      ["groq", groqKey, async () => {
        const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${groqKey.trim()}` },
          body: JSON.stringify({ model: "llama-3.3-70b-versatile", messages: [{ role: "user", content: instruction }] }) });
        const d = await r.json(); return d.choices?.[0]?.message?.content || ""; }],
    ];
    for (const [name, key, fn] of keyed) {
      if (!key.trim()) continue;
      try { const text = await fn(); if (text) return { text, brain: name }; } catch {}
    }
    try {
      const r = await fetch("/api/brain", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction }) });
      const text = await r.text();
      const hdr = r.headers.get("x-vima-brain-errors");
      if (hdr) { try { brainErrors = JSON.parse(decodeURIComponent(hdr)); } catch {} }
      if (r.ok && text.includes("{")) return { text, brain: r.headers.get("x-vima-brain") || "free", errors: brainErrors };
    } catch {}
    return null;
  }
  async function planAgent() {
    setError(""); setNotice(""); setAgentApproved(false); setAgentPack(null); setShotState({});
    setAgentBusy("Vima Agent is studying the brief and planning shots...");
    const got = await brainText(agentInstruction());
    const plan = (got && parsePlan(got.text, got.brain)) || localPlan();
    setAgentPlan(plan); setAgentBusy("");
    setNotice(`Plan ready (${plan.brain}): ${plan.shots.length} shots. Edit anything, approve, then Run agent.`);
  }
  async function generateShot(shot, idx, reroll = false, startBlob = null, seed = null) {
    const label = `Shot ${idx + 1}${reroll ? " reroll" : ""}`;
    setShotState((st) => ({ ...st, [idx]: { ...st[idx], status: reroll ? "rerolling" : "casting" } }));
    let imageBlob = startBlob || null;
    if (!imageBlob && shot.referenceGate) imageBlob = await referenceGate(shot, idx);
    if (!imageBlob && shot.characterLock && refUrl) {
      try { const rr = await fetch(refUrl); if (rr.ok) imageBlob = await rr.blob(); } catch {}
      if (imageBlob) setAgentBusy(`${label}: character lock frame loaded`);
    }
    if (!imageBlob) imageBlob = await fetchAIImage(shot.image_prompt || shot.video_prompt, aspect,
      (s) => setAgentBusy(`${label}: ${s}`));
    const poster = await saveClip(imageBlob, { preset: shot.camera || preset, model: "Vima Agent poster",
      mode: "image", type: "image", ext: "jpg", prompt: shot.image_prompt });
    setShotState((st) => ({ ...st, [idx]: { ...st[idx], status: "filming", posterUrl: poster.url } }));
    // Video prompt only. Emotion/audio direction text confused the video model
    // (audio cues can summon speakers/text) and diluted the shot beats.
    const fullPrompt = shot.video_prompt;
    const route = classifyRoute(shot.video_prompt, null, { duration: shot.duration || 4, hasImage: true });
    // Pollinations route is text-only: it discards the gated start frame and
    // the match-cut chain frame, so identity legs must go image-to-video.
    if (pollKey.trim() && !shot.referenceGate && !shot.chainFromPrev) {
      try {
        const r = await fetch(`https://gen.pollinations.ai/video/${encodeURIComponent(fullPrompt)}?model=alibaba/wan-2.2-fast&duration=${shot.duration || 4}&seed=${seed ?? Math.floor(Math.random() * 999999)}`,
          { headers: { Authorization: `Bearer ${pollKey.trim()}` } });
        if (!r.ok) throw new Error(`Pollinations ${r.status}`);
        const rawBlob = await r.blob();
        const judge = await judgeClip(rawBlob, shot); // raw: finish shake must not fake motion
        const blob = await finishClip(rawBlob);
        const item = await saveClip(blob, { preset: shot.camera || preset, model: route.capability, mode: "freeai",
          type: "video", ext: "mp4", prompt: shot.video_prompt, route: { ...route, engine: "pollinations", agent: true }, judge: judgeMeta(judge) });
        return { item, judge, poster, startBlob: imageBlob, rawBlob };
      } catch {}
    }
    const ordered = route.order.map((id) => HF_SPACES.find((x) => x.id === id)).filter(Boolean)
      .filter((sp) => !circuitOpen(sp.id));
    const errors = [];
    for (const space of ordered) {
      try {
        setAgentBusy(`${label}: filming (${route.capability})...`);
        const url = await gradioRun(space, [fullPrompt, shot.duration || 4, aspect, seed], imageBlob, hfToken.trim(),
          (s) => setAgentBusy(`${label}: ${s}`));
        const vr = await fetch(url); if (!vr.ok) throw new Error("clip download failed");
        setShotState((st) => ({ ...st, [idx]: { ...st[idx], status: "finishing 1080x1920" } }));
        const rawBlob = await vr.blob();
        gatewayRecord(space.id, true);
        setShotState((st) => ({ ...st, [idx]: { ...st[idx], status: "judging" } }));
        const judge = await judgeClip(rawBlob, shot); // raw: finish shake must not fake motion
        const blob = await finishClip(rawBlob);
        const item = await saveClip(blob, { preset: shot.camera || preset, model: route.capability, mode: "freeai",
          type: "video", ext: "mp4", prompt: shot.video_prompt, route: { ...route, engine: space.id, agent: true }, judge: judgeMeta(judge) });
        return { item, judge, poster, startBlob: imageBlob, rawBlob };
      } catch (e) {
        gatewayRecord(space.id, false); errors.push(e.message);
        if (/quota|rejected/i.test(e.message)) break; // never cascade-burn quota
      }
    }
    throw new Error(errors.join(" ") || "studio busy");
  }
  async function runAgent() {
    if (!agentPlan || !agentApproved) { setError("Approve the plan first, then Run agent."); return; }
    setError(""); setNotice(""); setAgentPack(null);
    const legs = expandLegs(agentPlan, packId);
    const done = [];
    let chainBlob = null; let prevLast = null;
    for (let i = 0; i < legs.length; i++) {
      const shot = legs[i];
      try {
        let best = null; let gatedBlob = null; const seenFails = new Set();
        const seedBase = Math.floor(Math.random() * 900000) + 1000;
        for (let attempt = 0; attempt < 3; attempt++) {
          const s2 = attempt === 0 ? shot : { ...shot,
            video_prompt: cleanPrompt(shot.video_prompt + rerollFix({ fails: [...seenFails] })) };
          // Reroll keeps gated start frame (identity lock); only re-gate when
          // the fail is in the frame itself: wrong environment or text.
          const frameFail = (best?.judge?.fails || []).some((f) => f === "wrong environment" || f === "possible text or watermark");
          const startFor = shot.chainFromPrev ? chainBlob : (attempt > 0 && !frameFail ? gatedBlob : null);
          const r = await generateShot(s2, i, attempt > 0, startFor, seedBase + attempt * 7919);
          // Judge decode failure is unverified, not a silent pass
          // (Dec 28 00:55): null judge used to break the loop as accepted.
          if (!r.judge) r.judge = { score: 0, pass: false, unverified: true,
            fails: ["judge unavailable"], verdict: "unverified: clip judge could not read the take" };
          if (r.startBlob && !shot.chainFromPrev) gatedBlob = r.startBlob;
          if (r.judge && prevLast && r.judge._first) {
            r.judge.transition = transitionMatch(prevLast, r.judge._first, 64, 64);
            if (r.judge.transition < 40 && !r.judge.fails.includes("transition break")) {
              r.judge.fails = [...r.judge.fails, "transition break"]; r.judge.pass = false;
              r.judge.verdict = `reroll: ${r.judge.fails.join(", ")}`;
            }
          }
          await syncItemJudge(r.item, r.judge);
          (r.judge?.fails || []).forEach((f) => seenFails.add(f));
          // Passing take always wins: old score-only pick kept an earlier fail over a later pass.
          if (!best || (r.judge?.pass && !best.judge?.pass) ||
              (!!r.judge?.pass === !!best.judge?.pass && (r.judge?.score ?? 0) > (best.judge?.score ?? 0))) best = r;
          // Unverified breaks without reroll: burning two more legs
          // cannot fix a judge outage, and the take is not claimed passed.
          if (r.judge.pass || r.judge.unverified) break;
          setNotice(`Leg ${i + 1} judge gate fail (${r.judge.fails.join(", ")}). Rerolling ${attempt + 1} of 2 within quota.`);
        }
        const { item, judge, poster } = best;
        if (judge) { prevLast = judge._last || null; delete judge._first; delete judge._last; }
        if (i + 1 < legs.length && legs[i + 1].chainFromPrev) {
          setAgentBusy(`Match cut: last frame of leg ${i + 1} becomes first frame of leg ${i + 2}...`);
          chainBlob = await extractLastFrame(best.rawBlob || item.blob); // raw last frame, no shake offset in match cut
        }
        done.push({ shot, item, judge, poster });
        setShotState((st) => ({ ...st, [i]: { ...st[i], status: "done", judge: judge?.motion,
          judgeDetail: judge, url: item.url, posterUrl: poster.url } }));
      } catch (e) {
        setShotState((st) => ({ ...st, [i]: { ...st[i], status: "failed" } }));
        setError(/reference gate floor/i.test(e.message) ? e.message
          : /quota|rejected|used up/i.test(e.message)
          ? `Studio at capacity on leg ${i + 1}. Finished legs are in your library, run again later to complete the pack.`
          : `Leg ${i + 1} hit a snag. Finished legs are saved, try Run agent again.`);
        break;
      }
    }
    setAgentBusy("");
    if (done.length) {
      setSceneIds(done.map((d) => d.item.id));
      setAgentPack({ plan: { ...agentPlan, shots: legs }, done, at: Date.now() });
      const unverifiedLegs = done.map((d, n) => d.judge?.unverified ? n + 1 : null).filter(Boolean);
      // Best-of-3 can still be a judge fail; old notice claimed all passed.
      const failedLegs = done.map((d, n) => d.judge && !d.judge.pass && !d.judge.unverified ? n + 1 : null).filter(Boolean);
      const missing = legs.length - done.length;
      const verdict = [
        failedLegs.length ? `leg ${failedLegs.join(", ")} below judge bar after rerolls (not postable as passed)` : "",
        unverifiedLegs.length ? `leg ${unverifiedLegs.join(", ")} judge-unverified (not claimed passed)` : "",
        missing > 0 ? `${missing} leg${missing > 1 ? "s" : ""} missing, pack incomplete` : "",
      ].filter(Boolean).join("; ");
      setNotice(`Content pack ${missing > 0 ? "partial" : "ready"}: ${done.length} of ${legs.length} legs finished 1080x1920${verdict ? `, ${verdict}` : ", all judge-passed"}, caption, hashtags, seed comment, audio cue slot and checklist. Stitch in Library or download the pack.`);
    }
  }
  const idx0 = (i) => i;
  function crc32Bytes(bytes) {
    let table = crc32Bytes.table;
    if (!table) { table = crc32Bytes.table = Array.from({ length: 256 }, (_, n) => {
      let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; }); }
    let c = 0xffffffff;
    for (const b of bytes) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  async function downloadAgentPack() {
    if (!agentPack) return;
    const enc = new TextEncoder();
    const files = [];
    const plan = agentPack.plan;
    files.push(["caption.txt", enc.encode(`${plan.caption}\n\n${(plan.hashtags || []).join(" ")}\n`)]);
    files.push(["seed-comment.txt", enc.encode(plan.seedComment || "")]);
    files.push(["audio-cue.txt", enc.encode(AUDIO_CUE_SLOT)]);
    const packJudge = packJudgeReport(agentPack.done, (plan.shots || []).length || agentPack.done.length);
    files.push(["judge-report.txt", enc.encode(packJudge.report)]);
    files.push(["posting-checklist.txt", enc.encode((packJudge.allPassed ? "" : packJudge.report + "\n") + (plan.checklist || []).map((c) => `[ ] ${c}`).join("\n"))]);
    files.push(["plan.json", enc.encode(JSON.stringify(plan, null, 2))]);
    const blockoutShot = (plan.shots || []).find((s) => s.blockout);
    if (blockoutShot) {
      files.push(["blockout-spec.json", enc.encode(JSON.stringify(blockoutShot.blockout, null, 2))]);
      files.push(["tripo-prompt.txt", enc.encode(blockoutShot.blockout.tripo_prompt)]);
      files.push(["blender-blockout.py", enc.encode(blenderScript(blockoutShot.blockout.car))]);
    }
    for (let i = 0; i < agentPack.done.length; i++) {
      const d = agentPack.done[i];
      files.push([`shot-${i + 1}.mp4`, new Uint8Array(await d.item.blob.arrayBuffer())]);
      if (d.poster?.blob) files.push([`shot-${i + 1}-poster.jpg`, new Uint8Array(await d.poster.blob.arrayBuffer())]);
    }
    // Store-only ZIP (no compression), built in browser.
    const chunks = []; const central = []; let offset = 0;
    const u16 = (n) => new Uint8Array([n & 255, (n >> 8) & 255]);
    const u32 = (n) => new Uint8Array([n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255]);
    for (const [name, data] of files) {
      const nameB = enc.encode(name); const crc = crc32Bytes(data);
      const local = [u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(0), u16(0), u32(crc),
        u32(data.length), u32(data.length), u16(nameB.length), u16(0), nameB, data];
      const localLen = local.reduce((a, c) => a + c.length, 0);
      chunks.push(...local);
      central.push(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(0), u16(0), u32(crc),
        u32(data.length), u32(data.length), u16(nameB.length), u16(0), u16(0), u16(0), u16(0),
        u32(0), u32(offset), nameB);
      offset += localLen;
    }
    const centralLen = central.reduce((a, c) => a + c.length, 0);
    chunks.push(...central, u32(0x06054b50), u16(0), u16(0), u16(files.length), u16(files.length),
      u32(centralLen), u32(offset), u16(0));
    const blob = new Blob(chunks, { type: "application/zip" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "vima-content-pack.zip"; a.click();
  }


  // ---- Film mode: idea to treatment, scenes, shots, timeline, one film ----
  const [filmOpen, setFilmOpen] = useState(false);
  const [filmIdea, setFilmIdea] = useState("Seattle short film: a young courier crosses rainy Pike Place at dawn to deliver a glowing package to a follower home, haunted Underground shortcut, dreamy ending on the waterfront");
  const [filmGenre, setFilmGenre] = useState("Drama");
  const [filmTarget, setFilmTarget] = useState(30);
  const [filmAspect, setFilmAspect] = useState("16:9");
  const [filmPlan, setFilmPlan] = useState(null);
  const [filmApproved, setFilmApproved] = useState(false);
  const [filmBusy, setFilmBusy] = useState("");
  const [filmDone, setFilmDone] = useState({}); // shot idx -> {item, judge, poster}
  const [filmOrder, setFilmOrder] = useState([]);
  const [filmCaptions, setFilmCaptions] = useState(true);
  const [filmTitleCard, setFilmTitleCard] = useState(true);
  const [filmResult, setFilmResult] = useState(null);
  const [filmPos, setFilmPos] = useState({});
  const filmDragRef = useRef(null);
  function openFilm() { setTab("generate"); setAgentOpen(false); setFilmOpen(true);
    if (!brainStatus) fetch("/api/agent").then((r) => r.json()).then(setBrainStatus).catch(() => {}); }
  function filmInstruction() {
    return `You are Vima Film director. Write a shootable short film plan. No questions.
${OPERATOR_PLAYBOOK}
IDEA OR SCRIPT: ${filmIdea}
GENRE: ${filmGenre}. TARGET LENGTH: ${filmTarget} seconds. ASPECT: ${filmAspect}.
CHARACTER LOCK: ${charName || "lead character from the idea"}. Same face, wardrobe and look in every shot. Describe once, repeat in every image_prompt.
Return ONLY valid JSON, no markdown, no em dashes:
{"title":"film title","logline":"one line","treatment":"3 sentence treatment","character":{"name":"lead name","description":"exact face, hair, wardrobe, look reused every shot"},"music":"score direction for whole film","scenes":[{"label":"Scene 1: short label","setting":"where and when","dialogue":"spoken line or empty","voiceover":"voiceover line or empty","music":"cue for this scene","shots":[{"label":"shot label","image_prompt":"detailed still first frame with locked character description, no text","video_prompt":"beat by beat motion, camera move, ending state, no text no watermark","camera":"dolly-in|orbit|fpv|aerial|arc|crash-zoom|handheld|static","emotion":"one word","audio":"sound direction","duration":4}]}]}
3 to 5 scenes, 1 to 2 shots per scene, total near ${filmTarget} seconds. Every shot generatable as one AI clip.`;
  }
  function flattenFilm(plan, brain) {
    if (!plan || !Array.isArray(plan.scenes) || !plan.scenes.length) return null;
    const shots = [];
    plan.scenes.forEach((sc, si) => (sc.shots || []).forEach((sh) => shots.push({
      ...sh, scene: si, sceneLabel: sc.label || `Scene ${si + 1}`, setting: sc.setting || "",
      dialogue: sc.dialogue || "", voiceover: sc.voiceover || "", music: sc.music || plan.music || "",
      duration: sh.duration || 4, trimIn: 0, trimOut: 0 })));
    if (!shots.length) return null;
    return { ...plan, brain, shots,
      character: plan.character || { name: charName || "Lead", description: charName || "the lead character, same look every shot" } };
  }
  function localFilmPlan() {
    const lock = charName || "young Seattle courier in a dark purple rain jacket, curly black hair, warm determined face";
    const mk = (label, setting, dialogue, voiceover, music, shots) => ({ label, setting, dialogue, voiceover, music, shots });
    const shot = (label, img, vid, camera, emotion, audio) => ({ label, camera, emotion, audio, duration: 5,
      image_prompt: `${lock}, ${img}, cinematic film still, photorealistic, no text overlay`,
      video_prompt: `${lock}. ${vid}, cinematic, real physical motion, environment reacting, no text, no watermark` });
    return flattenFilm({
      title: "The Last Delivery", logline: "A courier crosses dreamy rainy Seattle to deliver light to one follower home.",
      treatment: "At dawn in Pike Place, a courier takes one glowing package. The Underground shortcut turns haunted, then the waterfront opens and the delivery lands. A quiet Seattle dream in three movements.",
      character: { name: charName || "The Courier", description: lock },
      music: "Sparse piano and rain, strings only at the delivery",
      scenes: [
        mk("Scene 1: Pike Place dawn", "Pike Place Market sign and clock, blue hour, rain", "One last delivery.", "Every city has one door that matters.", "Piano, market ambience",
          [shot("Opening sign", "under the Pike Place Market sign and clock, wet pavement reflections", "Slow dolly-in as she looks up at the sign, package glowing in her arms, crowd silhouettes moving", "dolly-in", "Awe", "Rain, distant market sounds")]),
        mk("Scene 2: Rachel and the run", "Market stalls, flowers, Rachel the pig", "", "She runs where the city remembers.", "Beat enters, footsteps",
          [shot("Market run", "running past flower stalls and Rachel the bronze pig", "Handheld tracking beside her run through the market, flowers and lights streaking past", "handheld", "Drama", "Footsteps, breath, market murmur")]),
        mk("Scene 3: Haunted Underground", "Seattle Underground brick arches below street level", "Not this way. Not again.", "", "Low drone, dripping water",
          [shot("Underground shortcut", "in a haunted brick arch tunnel, shaft of dusty light", "Fpv glide behind her through the arches, a distant figure crosses and vanishes, she keeps moving", "fpv", "Tension", "Drone, drips, echo")]),
        mk("Scene 4: Follower home", "Quiet Seattle street, warm windows, name plate by door", "You are home now.", "Some deliveries change the street.", "Strings resolve",
          [shot("Door reveal", "at a cozy follower home door with a name plate, warm light", "Orbit from street to door as it opens to warm interior light, she sets the glowing package down and smiles", "orbit", "Joy", "Door, warm room tone")]),
        mk("Scene 5: Waterfront finale", "Great Wheel, ferry, Elliott Bay at dawn", "", "Seattle, but make it a dream.", "Piano resolves, ferry horn",
          [shot("City wide", "small on the waterfront, Great Wheel and ferry behind", "Aerial pull-back over the waterfront, city lights fading into dawn, ferry crossing, final wide frame", "aerial", "Calm", "Ferry horn, gulls, rain easing")]),
      ] }, "local playbook");
  }
  async function planFilm() {
    setError(""); setNotice(""); setFilmApproved(false); setFilmDone({}); setFilmOrder([]); setFilmResult(null);
    setFilmBusy("Brain is writing treatment, scenes and shot list...");
    const got = await brainText(filmInstruction());
    let plan = null;
    if (got) { const m = got.text.match(/\{[\s\S]*\}/);
      try { plan = flattenFilm(JSON.parse(m[0]), got.brain); } catch {} }
    if (!plan) plan = localFilmPlan();
    setFilmPlan(plan); setFilmBusy("");
    setFilmPos(Object.fromEntries(plan.shots.map((_, i) => [i, [20 + (i % 3) * 330, 20 + Math.floor(i / 3) * 430]])));
    setNotice(`Film plan ready (${plan.brain}): ${plan.scenes.length} scenes, ${plan.shots.length} shots. Edit nodes, approve, then film it.`);
  }
  function filmShotLocked(shot) {
    const lock = filmPlan?.character?.description || charName || "";
    return { ...shot, characterLock: true,
      image_prompt: `${lock}. ${shot.image_prompt}`,
      video_prompt: `${lock}, same character in every shot. ${shot.video_prompt}` };
  }
  async function runFilm() {
    if (!filmPlan || !filmApproved) { setError("Approve the film plan first."); return; }
    setError(""); setNotice(""); setAspect(filmAspect); setFilmResult(null);
    const done = { ...filmDone };
    for (let i = 0; i < filmPlan.shots.length; i++) {
      if (done[i]?.item) continue;
      try {
        setFilmBusy(`Filming shot ${i + 1} of ${filmPlan.shots.length}: ${filmPlan.shots[i].label}`);
        let r = await generateShot(filmShotLocked(filmPlan.shots[i]), i);
        // Judge gate, not motion only (Jan 1 13:55): text, identity
        // morph and stills-fake takes with motion over 18 were accepted
        // and the final notice still claimed all shots judged. Reroll
        // any real judge fail once with a generic fix (rerollFix is
        // car-specific), keep the passing or higher-scored take, and
        // never burn a reroll on a judge outage. Null judge reads as
        // unverified, never passed.
        if (!r.judge) r.judge = { score: 0, pass: false, unverified: true,
          fails: ["judge unavailable"], verdict: "unverified: clip judge could not read the take" };
        if (!r.judge.pass && !r.judge.unverified) {
          setFilmBusy(`Shot ${i + 1} judge gate fail (${(r.judge.fails || []).join(", ")}). Rerolling once.`);
          const stronger = filmShotLocked(filmPlan.shots[i]);
          stronger.video_prompt = cleanPrompt(stronger.video_prompt +
            " Fix: strong continuous physical motion in every second, real video motion with parallax, same character and outfit every frame, photoreal real camera footage, imperfect handheld camera, completely clean frame, zero text zero watermark zero logo.");
          const retry = await generateShot(stronger, i, true);
          if (!retry.judge) retry.judge = { score: 0, pass: false, unverified: true,
            fails: ["judge unavailable"], verdict: "unverified: clip judge could not read the take" };
          if ((retry.judge.pass && !r.judge.pass) ||
              (!!retry.judge.pass === !!r.judge.pass && (retry.judge.score ?? 0) > (r.judge.score ?? 0))) r = retry;
        }
        await syncItemJudge(r.item, r.judge);
        done[i] = r; setFilmDone({ ...done });
        setShotState((st) => ({ ...st, [i]: { status: "done", judge: r.judge?.motion, url: r.item.url, posterUrl: r.poster.url } }));
      } catch (e) {
        setFilmBusy(""); setAgentBusy("");
        setError(/reference gate floor/i.test(e.message) ? e.message
          : /quota|rejected|used up/i.test(e.message)
          ? `Studio at capacity on shot ${i + 1}. Finished shots are saved, run Film again later to continue.`
          : `Shot ${i + 1} hit a snag. Finished shots are saved, run Film again to continue.`);
        setFilmOrder(Object.keys(done).map(Number).sort((a, b) => a - b));
        return;
      }
    }
    setFilmBusy(""); setAgentBusy("");
    setFilmOrder(filmPlan.shots.map((_, i) => i));
    const filmFailed = filmPlan.shots.map((_, i) => done[i]?.judge && !done[i].judge.pass && !done[i].judge.unverified ? i + 1 : null).filter(Boolean);
    const filmUnverified = filmPlan.shots.map((_, i) => done[i]?.judge?.unverified ? i + 1 : null).filter(Boolean);
    const filmVerdict = [
      filmFailed.length ? `shot ${filmFailed.join(", ")} below judge bar after reroll (not postable as passed)` : "",
      filmUnverified.length ? `shot ${filmUnverified.join(", ")} judge-unverified (not claimed passed)` : "",
    ].filter(Boolean).join("; ");
    setNotice(`All shots filmed${filmVerdict ? `, ${filmVerdict}` : ", all judge-passed"}. Reorder or trim on the timeline, then stitch the film.`);
  }
  function filmScriptText() {
    if (!filmPlan) return "";
    const lines = [filmPlan.title.toUpperCase(), "", filmPlan.logline || "", "", "TREATMENT", filmPlan.treatment || "",
      "", `CHARACTER LOCK: ${filmPlan.character?.name} - ${filmPlan.character?.description}`,
      `MUSIC: ${filmPlan.music || ""}`, ""];
    filmPlan.scenes.forEach((sc, si) => {
      lines.push(sc.label || `Scene ${si + 1}`, `Setting: ${sc.setting || ""}`);
      if (sc.dialogue) lines.push(`Dialogue: ${sc.dialogue}`);
      if (sc.voiceover) lines.push(`Voiceover: ${sc.voiceover}`);
      if (sc.music) lines.push(`Music cue: ${sc.music}`);
      filmPlan.shots.filter((s) => s.scene === si).forEach((s) =>
        lines.push(`  Shot: ${s.label} (${s.camera}, ${s.duration}s)`, `  ${s.video_prompt}`));
      lines.push("");
    });
    lines.push("Made with vima. Music and voiceover cues are directions in the script, not baked audio tracks.");
    return lines.join("\n");
  }
  function downloadText(name, text) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = name; a.click();
  }
  async function stitchFilm() {
    const order = (filmOrder.length ? filmOrder : Object.keys(filmDone).map(Number)).filter((i) => filmDone[i]?.item);
    if (!order.length) { setError("Film at least one shot first, then stitch."); return; }
    setError(""); setFilmBusy("Stitching your film..."); setProgress(0);
    try {
      const [FW, FH] = SIZES[filmAspect] || [1280, 720];
      const cv = document.createElement("canvas"); cv.width = FW; cv.height = FH;
      const ctx = cv.getContext("2d");
      const mime = ["video/mp4;codecs=avc1", "video/webm;codecs=vp9", "video/webm"]
        .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
      if (!mime) throw new Error("This browser can't record video. Try Chrome.");
      const rec = new MediaRecorder(cv.captureStream(30), { mimeType: mime, videoBitsPerSecond: 8_000_000 });
      const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      const doneRec = new Promise((res) => (rec.onstop = res));
      rec.start(200);
      const drawCaption = (text) => {
        if (!filmCaptions || !text) return;
        ctx.font = `600 ${Math.round(FW * 0.032)}px Inter, sans-serif`;
        ctx.textAlign = "center";
        const words = text.split(" "); const rows = []; let row = "";
        for (const w of words) { if ((row + " " + w).length > 42) { rows.push(row); row = w; } else row = row ? row + " " + w : w; }
        if (row) rows.push(row);
        rows.slice(-2).forEach((r, ri) => {
          const y = FH - 46 - (rows.slice(-2).length - 1 - ri) * FW * 0.045;
          ctx.fillStyle = "rgba(0,0,0,.62)";
          const tw = ctx.measureText(r).width;
          ctx.fillRect(FW / 2 - tw / 2 - 16, y - FW * 0.036, tw + 32, FW * 0.05);
          ctx.fillStyle = "#fff"; ctx.fillText(r, FW / 2, y);
        });
      };
      if (filmTitleCard) {
        const t0 = performance.now();
        await new Promise((resolve) => { const tick = () => {
          const t = (performance.now() - t0) / 2000;
          ctx.fillStyle = "#07060b"; ctx.fillRect(0, 0, FW, FH);
          const g = ctx.createRadialGradient(FW/2, FH/2, 40, FW/2, FH/2, FW * 0.7);
          g.addColorStop(0, "rgba(84,56,200,.55)"); g.addColorStop(1, "rgba(7,6,11,0)");
          ctx.fillStyle = g; ctx.fillRect(0, 0, FW, FH);
          ctx.globalAlpha = Math.min(1, t * 2, Math.max(0, (1 - t) * 3));
          ctx.fillStyle = "#fff"; ctx.textAlign = "center";
          ctx.font = `700 ${Math.round(FW * 0.062)}px Inter, sans-serif`;
          ctx.fillText((filmPlan.title || "Untitled").toUpperCase(), FW / 2, FH / 2);
          ctx.font = `500 ${Math.round(FW * 0.026)}px Inter, sans-serif`; ctx.fillStyle = "#b9b3cc";
          ctx.fillText(filmPlan.logline || "", FW / 2, FH / 2 + FW * 0.07);
          ctx.globalAlpha = 1;
          if (t < 1) requestAnimationFrame(tick); else resolve();
        }; requestAnimationFrame(tick); });
      }
      for (let oi = 0; oi < order.length; oi++) {
        const i = order[oi]; const shot = filmPlan.shots[i];
        const v = document.createElement("video");
        v.muted = true; v.playsInline = true; v.src = filmDone[i].item.url;
        await new Promise((res, rej) => { v.onloadedmetadata = res; v.onerror = rej; });
        const start = Math.min(shot.trimIn || 0, Math.max(0, v.duration - 0.3));
        const end = Math.max(start + 0.3, v.duration - (shot.trimOut || 0));
        v.currentTime = start;
        await new Promise((res) => { v.onseeked = res; setTimeout(res, 700); });
        await v.play();
        await new Promise((resolve) => { const tick = () => {
          const scale = Math.max(FW / v.videoWidth, FH / v.videoHeight);
          const dw = v.videoWidth * scale, dh = v.videoHeight * scale;
          ctx.fillStyle = "#000"; ctx.fillRect(0, 0, FW, FH);
          ctx.drawImage(v, (FW - dw) / 2, (FH - dh) / 2, dw, dh);
          drawCaption(shot.dialogue || shot.voiceover || "");
          setProgress(Math.round(((oi + Math.min(1, v.currentTime / Math.max(0.1, end))) / order.length) * 100));
          if (!v.ended && v.currentTime < end) requestAnimationFrame(tick); else { v.pause(); resolve(); }
        }; requestAnimationFrame(tick); });
      }
      rec.stop(); await doneRec;
      const blob = new Blob(chunks, { type: mime.split(";")[0] });
      const judge = derivedJudge(order.map((i) => filmDone[i]));
      const item = await saveClip(blob, { preset: "film", model: `Vima Film: ${filmPlan.title}`,
        mode: "film", type: "video", ext: mime.includes("mp4") ? "mp4" : "webm", prompt: filmIdea, judge: judgeMeta(judge) });
      try { const projects = JSON.parse(localStorage.getItem("mf-film-projects") || "[]");
        projects.unshift({ title: filmPlan.title, at: Date.now(), plan: filmPlan, order, itemId: item.id });
        localStorage.setItem("mf-film-projects", JSON.stringify(projects.slice(0, 12))); } catch {}
      setFilmResult(item);
      setNotice(takeNotice(judge, ` Film stitched from ${order.length} shots. Export it below with poster and script.`));
    } catch (e) { setError(e.message); }
    setFilmBusy(""); setProgress(0);
  }
  function filmNodeDown(e, i) {
    if (e.target.closest("input,textarea,select,button,a,label,video")) return;
    e.preventDefault();
    filmDragRef.current = { i, sx: e.clientX, sy: e.clientY, orig: filmPos[i] || [20, 20] };
    const move = (ev) => { const d = filmDragRef.current; if (!d) return;
      setFilmPos((p) => ({ ...p, [d.i]: [Math.max(0, d.orig[0] + ev.clientX - d.sx), Math.max(0, d.orig[1] + ev.clientY - d.sy)] })); };
    const up = () => { filmDragRef.current = null;
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  }
  const filmEditShot = (i, patch) => setFilmPlan((p) => ({ ...p, shots: p.shots.map((s, j) => j === i ? { ...s, ...patch } : s) }));
  const filmMove = (pos, dir) => setFilmOrder((o) => { const n = [...o]; const t = pos + dir;
    if (t < 0 || t >= n.length) return o; [n[pos], n[t]] = [n[t], n[pos]]; return n; });

  const genAction = mode === "freeai" ? generateFreeAI : copyWanPrompt;
  const genLabel = busy || (mode === "freeai" ? "Generate: Vima directs"
    : mode === "wangp" ? "Copy for local GPU" : "Copy + open overflow");
  const ENGINES = [
    ["freeai", "Vima Studio", "One studio, every engine, routed for you", "You describe · Vima directs"],
    ["flow", "Vima Overflow", "Extra capacity when the studio is full", "Backup route"],
    ["wangp", "Vima Local", "Your own GPU, unlimited", "Advanced"],
  ];
  const HERO = [
    ["Vima Motion", "/hero/seattle.jpg", "Rainy Seattle, red robot kid, fireworks"],
    ["Vima Longtake", "/hero/tokyo.jpg", "Long motion from a single frame"],
    ["Vima Draft", "/hero/astronaut.jpg", "Fast first takes from text or image"],
    ["Vima Cinema", "/hero/surfer.jpg", "Cinematic scenes, graded like film"],
    ["Vima-1", "/hero/desert.jpg", "Our own model, in training"],
  ];
  const MODELSTRIP = [["Seedance-class","Physics"],["GPT-6.3 Astra","Brain"],["Claude Opus 5.6","Brain"],["Gemini 4 Neon","Brain"],["Kling-class","Action"],["Wan 2.2","Engine"],["FramePack","Engine"],["LTX Video","Engine"],["HunyuanVideo","Engine"],["FLUX","Image"],["Qwen Image Edit","Edit"]];
  const TRENDS = [
    { img: "/hero/horse.jpg", cat: "Western", model: "Showcase" },
    { img: "/hero/face.jpg", cat: "Portrait", model: "Showcase" },
    { img: "/hero/kitten.jpg", cat: "Creature", model: "Showcase" },
    { img: "/hero/chef.jpg", cat: "Food", model: "Showcase" },
    { img: "/hero/canyon.jpg", cat: "Travel", model: "Showcase" },
    { img: "/hero/tokyo.jpg", cat: "City", model: "Showcase" },
  ];
  const routerSuggestion = routeShot(prompt);

  const crewBusy = busy || agentBusy || filmBusy;
  const crewStage = !crewBusy ? (result ? "Judge" : "Understand")
    : /understand|reading|planning|studying|treatment/i.test(crewBusy) ? "Understand"
    : /cast|image|reference|gate/i.test(crewBusy) ? "Cast"
    : /judg|reroll|score/i.test(crewBusy) ? "Judge"
    : /stitch|edit|assemble|export/i.test(crewBusy) ? "Edit" : "Film";
  const CREW = [
    ["Director","Understand","reads your idea","◉"],["Caster","Cast","locks the frame","◎"],
    ["Camera","Film","moves the shot","▣"],["Engine","Film","films the take","⬢"],
    ["Judge","Judge","scores every take","✓"],["Editor","Edit","cuts on the beat","✂"],
    ["Sound","Edit","lays the music","♪"]];
  const crewIdx = ["Understand","Cast","Film","Judge","Edit"].indexOf(crewStage);
  const crewPct = progress > 0 ? progress : result && !crewBusy ? 100 : crewBusy ? 18 + crewIdx * 18 : 8;
  const crewMedia = result || library[0];

  // ---- Vima Editor: DhgQDg0uSC5 five steps, dense working editor ----
  const edSeedBeats = (filmPlan?.shots?.length ? filmPlan.shots : agentPlan?.shots?.length ? agentPlan.shots : [
    { label: "Hook", video_prompt: prompt, duration: 3 },
    { label: "Cast", video_prompt: "Lock reference frame, same subject every beat", duration: 3 },
    { label: "Film", video_prompt: "Real motion take, camera move with end state", duration: 4 },
    { label: "Judge", video_prompt: "Score angle, wheels, realism, text. Reroll weak take", duration: 3 },
    { label: "Loop", video_prompt: "CTA hold, loop back to hook frame", duration: 3 },
  ]).map((sh, i) => ({ id: `b${String(i + 1).padStart(2, "0")}`, label: sh.label || `Beat ${i + 1}`,
    line: sh.dialogue || sh.voiceover || sh.label || "", visual: sh.image_prompt || sh.video_prompt || prompt,
    motion: sh.video_prompt || "", dur: Number(sh.duration) || 3, trimIn: 0, trimOut: 0,
    dropped: false, approved: false, note: "", img: ["/hero/seattle.jpg","/hero/tokyo.jpg","/hero/desert.jpg","/hero/surfer.jpg","/hero/astronaut.jpg"][i % 5] }));
  const beats = (Array.isArray(edBeats) && edBeats.length ? edBeats : edSeedBeats);
  const saveBeats = (next) => { setEdBeats(next); try { localStorage.setItem("vima-editor-beats", JSON.stringify(next)); } catch {} };
  const patchBeat = (i, patch) => saveBeats(beats.map((b, j) => j === i ? { ...b, ...patch } : b));
  const edTotal = beats.filter(b => !b.dropped).reduce((a, b) => a + Math.max(.5, b.dur - b.trimIn - b.trimOut), 0);
  const edClock = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, "0")}.${Math.floor((sec % 1) * 10)}`;
  // Duplicate timeline (Dg0I7FGBEan): original locked, agent edits copy.
  const edChanged = edOriginal ? beats.filter((b, i) => JSON.stringify(b) !== JSON.stringify(edOriginal[i])).length + Math.abs(beats.length - edOriginal.length) : 0;
  const edDuplicate = () => { const snap = JSON.parse(JSON.stringify(beats));
    setEdOriginal(snap); try { localStorage.setItem("vima-editor-original", JSON.stringify(snap)); } catch {}
    setNotice("Duplicate timeline ready. Original locked, edits land on the copy."); };
  const edRestore = () => { if (!edOriginal) return; saveBeats(JSON.parse(JSON.stringify(edOriginal)));
    setNotice("Original timeline restored. Duplicate edits discarded."); };
  const edLog = [
    ["session", `vima-editor · ${edClock(edTotal)} · ${beats.length} beats`],
    ["timeline", edOriginal ? `duplicate working · original locked · ${edChanged} changed` : "no duplicate yet, original unprotected"],
    ["transcript", crewBusy ? String(crewBusy).slice(0, 54) : "word timings ready"],
    ["drop", beats.filter(b => b.dropped).length ? `${beats.filter(b => b.dropped).length} false starts dropped` : "no false starts"],
    ["pause", "deliberate pauses kept, flagged"],
    ["join", beats.filter(b => !b.dropped).map(b => b.id).join("+")],
    ["judge", result?.judge?.motion != null ? `motion ${result.judge.motion}/100 ${result.judge.verdict || ""}` : "weak takes reroll"],
    ["cache", `${beats.filter(b => b.approved).length}/${beats.length} beats approved, cached by id`],
  ];
  const edDownload = (name, text) => { const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" })); a.download = name; a.click(); };
  const ED_STEPS = [["01","Setup"],["02","Rough cut"],["03","Storyboard"],["04","Editor"],["05","Skill"]];
  const editorUI = (
    <section className={`veditor ${crewBusy ? "working" : ""}`} aria-label="Vima editor">
      <div className="vedtop">
        <div className="vedpreview">
          {crewMedia ? (crewMedia.type === "image" ? <img src={crewMedia.url} alt="Preview" /> : <video src={crewMedia.url} autoPlay muted loop playsInline />)
            : refUrl ? <img src={refUrl} alt="Reference" /> : <img src={beats[edSel]?.img || "/hero/seattle.jpg"} alt="Beat preview" />}
          <span className="vedprevtag">{beats[edSel]?.id} · {beats[edSel]?.label}</span>
          {crewBusy && <span className="vedpause">● {crewStage.toUpperCase()}</span>}
        </div>
        <div className="vedcode">
          <div className="vedfile">EDIT_PLAN.py <span>agents · vima-editor</span><b>{crewBusy ? "LIVE" : "READY"}</b></div>
          <pre>{`from vima_edit import session, cut, beats\n\ntake = session("vima-editor")\nwords = take.transcript()\n\n# retakes and false starts\n${beats.map((b, i) => `cut.${b.dropped ? "drop" : "keep"}(beats[${i}], "${b.id} ${b.label.toLowerCase()}")`).join("\n")}\nboard = beats.storyboard(reference="style")\neditor.render(only="${beats[edSel]?.id}")  # one beat, cached`}</pre>
          <svg className="vedwires" viewBox="0 0 600 180" preserveAspectRatio="none" aria-hidden="true">
            {beats.map((b, i) => <path key={b.id} className={i === edSel ? "sel" : ""} d={`M ${90 + i * 18} 8 C ${140 + i * 70} 90, ${80 + i * (520 / Math.max(1, beats.length))} 120, ${60 + (i + .5) * (540 / Math.max(1, beats.length))} 178`} />)}
          </svg>
        </div>
        <div className="vedlog">
          <div className="vedfile">EXECUTION LOG</div>
          {edLog.map(([k, v], i) => <p key={k} className={crewBusy && i === 1 ? "live" : ""}><span>{k}</span>{v}</p>)}
          <div className="vedbots">{CREW.map(([name, st, , icon]) => {
            const stIdx = ["Understand","Cast","Film","Judge","Edit"].indexOf(st);
            const state = crewBusy ? (stIdx < crewIdx ? "done" : stIdx === crewIdx ? "active" : "wait") : result ? "done" : "wait";
            return <span key={name} className={`vedbot ${state}`} title={`${name}: ${st}`}>{icon} {name}</span>; })}</div>
        </div>
      </div>

      <div className="veddup" aria-label="Duplicate timeline safety">
        <span className={edOriginal ? "lock on" : "lock"}>{edOriginal ? "🔒 ORIGINAL locked" : "ORIGINAL unprotected"}</span>
        <span className="copy">{edOriginal ? `DUPLICATE working · ${edChanged} beat${edChanged === 1 ? "" : "s"} changed` : "Duplicate first, then say: remove pauses and repeat takes"}</span>
        <button className="dchip on" onClick={edDuplicate}>{edOriginal ? "Re-duplicate" : "Duplicate timeline"}</button>
        <button className="dchip" disabled={!edOriginal} onClick={edRestore}>Restore original</button>
      </div>

      <div className="vedtimeline" aria-label="Rough cut timeline">
        <div className="vedruler"><span>TIMELINE · vima-editor</span>{[0,.25,.5,.75,1].map(f => <i key={f}>{edClock(edTotal * f)}</i>)}<b>CUT {edClock(edTotal)} · {beats.filter(b=>!b.dropped).length} clips · {Math.max(0, beats.filter(b=>!b.dropped).length - 1)} joins</b></div>
        <div className="vedtrack beats"><b>BEATS</b>{beats.map((b, i) => <button key={b.id} className={`${i === edSel ? "sel" : ""} ${b.dropped ? "dropped" : ""}`} style={{flex: Math.max(.5, b.dur - b.trimIn - b.trimOut)}} onClick={() => { setEdSel(i); setEdStep(2); }}>{b.id}</button>)}</div>
        <div className="vedtrack cuts"><b>CUTS</b>{beats.map((b, i) => <button key={b.id} className={i === edSel ? "sel" : ""} style={{flex: Math.max(.5, b.dur - b.trimIn - b.trimOut)}} onClick={() => setEdSel(i)}>{b.dropped ? `drop("${b.id}")` : `join(${b.id})`}</button>)}</div>
        <div className="vedfilm">{beats.map((b, i) => (
          <button key={b.id} className={`${i === edSel ? "sel" : ""} ${b.dropped ? "dropped" : ""}`} style={{flex: Math.max(.5, b.dur - b.trimIn - b.trimOut)}} onClick={() => setEdSel(i)}>
            <img src={library[i]?.type === "image" ? library[i].url : b.img} alt="" /><span>{b.label} {Math.max(.5, b.dur - b.trimIn - b.trimOut).toFixed(1)}s{b.approved ? " ✓" : ""}</span>
          </button>))}</div>
        {MOTION_AGENTS.map((ag, ai) => {
          const fill = Math.max(0, Math.min(100, crewPct * 1.25 - ai * 9));
          const state = fill >= 100 ? "done" : crewBusy ? "active" : "wait";
          return (
            <div key={ag.id} className={`vedtrack vedmotion ${ag.id}`}>
              <b>{ag.track}</b>
              <div className="vedmotionlane" title={`${ag.label} agent: ${ag.job}`}>
                {Array.from({length: 24}).map((_, i) => (
                  <i key={i} className={i / 24 * 100 < fill ? "on" : ""} style={{flex: 1 + ((i * 7 + ai * 3) % 3)}} />
                ))}
                <span className={`vedmotiontag ${state}`}>{ag.label} agent{state === "done" ? " ✓" : state === "active" ? " ···" : ""}</span>
              </div>
            </div>
          );
        })}
        {SFX_TRACKS.map((t, ti) => (
          <div key={t.id} className={`vedwave ${t.id}`} title={`${t.job} · ${t.free}`}><b>{t.label}</b><div>{Array.from({length:110}).map((_, i) => <i key={i} style={{height:`${t.id === "effects" ? (i % 27 === 13 ? 92 : 10 + ((i * 13) % 18)) : 16 + ((i * (37 + ti * 17)) % 80)}%`}} />)}</div></div>
        ))}
        <div className="vedplayhead" style={{left:`calc(52px + (100% - 64px) * ${crewPct / 100})`}} />
      </div>

      <nav className="vedsteps" aria-label="Five editor steps">
        {ED_STEPS.map(([n, nm], i) => <button key={n} className={edStep === i + 1 ? "on" : ""} onClick={() => setEdStep(i + 1)}><b>{n}</b>{nm}</button>)}
      </nav>

      {edStep === 1 && <div className="vedpanel">
        <h3>01 Setup · four tools, three folders</h3>
        <div className="vedtools">
          {[["HyperFrames","Motion graphics","canvas code overlays"],["faster-whisper","Transcription","word timings"],["FFmpeg","Cut and join","browser stitch + export"],["Playwright","Check frames","judge frame gate"]].map(([n, j, free]) =>
            <div key={n}><b>{n}</b><span>{j}</span><em>✓ {free}</em></div>)}
        </div>
        <div className="vedfolders">
          <div>raw<b>{library.length} takes</b></div><div>references<b>{refUrl ? "1 locked" : "canvas reference"}</b></div><div>B-roll<b>{sceneIds.length} in scene</b></div>
        </div>
        <p>Originals stay intact. Every edit works on a copy, cut list saved separately.</p>
        <h3>MCP bridge · edit inside your editor</h3>
        <div className="vedtools">
          {MCP_BRIDGE.map(m => <div key={m.id}><b>{m.label}</b><span>{m.setup}</span><em>{m.cost}</em></div>)}
        </div>
        <p>DaVinci and Premiere connectors are free, the apps are paid. In Vima the same duplicate timeline flow is free, no card. Always duplicate before the agent touches a timeline.</p>
      </div>}

      {edStep === 2 && beats[edSel] && <div className="vedpanel">
        <h3>02 Rough cut player · {beats[edSel].id} {beats[edSel].label}</h3>
        <p>Drag the edges. Split, drop false starts, restore words. Deliberate pauses stay.</p>
        <label>Trim in {beats[edSel].trimIn.toFixed(1)}s<input type="range" min="0" max={Math.max(0, beats[edSel].dur - beats[edSel].trimOut - .5)} step="0.1" value={beats[edSel].trimIn} onChange={e => patchBeat(edSel, {trimIn: Number(e.target.value)})} /></label>
        <label>Trim out {beats[edSel].trimOut.toFixed(1)}s<input type="range" min="0" max={Math.max(0, beats[edSel].dur - beats[edSel].trimIn - .5)} step="0.1" value={beats[edSel].trimOut} onChange={e => patchBeat(edSel, {trimOut: Number(e.target.value)})} /></label>
        <div className="drow">
          <button className="dchip" onClick={() => { const b = beats[edSel]; const half = Math.max(.5, (b.dur - b.trimIn - b.trimOut) / 2);
            saveBeats([...beats.slice(0, edSel), {...b, dur: b.trimIn + half, trimOut: 0}, {...b, id: `${b.id}b`, label: `${b.label} 2`, dur: half + b.trimOut, trimIn: 0}, ...beats.slice(edSel + 1)]); }}>Split beat</button>
          <button className="dchip" onClick={() => patchBeat(edSel, {dropped: !beats[edSel].dropped})}>{beats[edSel].dropped ? "Restore" : "Drop false start"}</button>
          <button className="dchip" onClick={() => saveBeats(edSeedBeats)}>Undo all cuts</button>
          <button className="dchip on" onClick={() => setEdStep(3)}>Approve rough cut →</button>
        </div>
      </div>}

      {edStep === 3 && <div className="vedpanel">
        <h3>03 Storyboard · preview each beat, approve before animating</h3>
        <div className="vedboard">{beats.map((b, i) => (
          <article key={b.id} className={i === edSel ? "sel" : ""} onClick={() => setEdSel(i)}>
            <img src={b.img} alt="" /><b>{b.id} {b.label}</b>
            <input value={b.line} placeholder="Spoken line" onChange={e => patchBeat(i, {line: e.target.value})} />
            <textarea rows={2} value={b.visual} placeholder="Proposed visual" onChange={e => patchBeat(i, {visual: e.target.value})} />
            <textarea rows={2} value={b.motion} placeholder="What will move" onChange={e => patchBeat(i, {motion: e.target.value})} />
            <label className="vedapprove"><input type="checkbox" checked={b.approved} onChange={e => patchBeat(i, {approved: e.target.checked})} /> Approved</label>
          </article>))}</div>
      </div>}

      {edStep === 4 && beats[edSel] && <div className="vedpanel">
        <h3>04 Editor · edit one beat, re-render only that beat</h3>
        <div className="vednotes">
          <div><b>Notes · {beats[edSel].id} @ {edClock(beats.slice(0, edSel).filter(b=>!b.dropped).reduce((a,b)=>a+Math.max(.5,b.dur-b.trimIn-b.trimOut),0))}</b>
            <textarea rows={3} value={beats[edSel].note} placeholder="Make it mint. Tighter pause. Hold the taillights." onChange={e => patchBeat(edSel, {note: e.target.value})} /></div>
          <div className="drow">
            <button className="dchip on" disabled={!!busy} onClick={() => { setPrompt(beats[edSel].motion || beats[edSel].visual); setNotice(`Re-rendering only ${beats[edSel].id}. Other beats stay cached.`); genAction(); }}>Re-render {beats[edSel].id} only</button>
            <button className="dchip" onClick={() => edDownload("vima-edit-plan.json", JSON.stringify({beats, total: edTotal, style: edStyle}, null, 2))}>Export cut list</button>
            <button className="dchip" onClick={() => setTab("generate")}>Open Canvas</button>
          </div>
        </div>
        <p>Stable beat IDs, cached takes, FFmpeg join, sync checked across every cut. One change never re-renders the whole video.</p>
      </div>}

      {edStep === 5 && <div className="vedpanel">
        <h3>05 Save as a skill · reusable template</h3>
        <div className="vedstyle">
          {Object.keys(edStyle).map(k => <label key={k}>{k}<input value={edStyle[k]} onChange={e => { const next = {...edStyle, [k]: e.target.value}; setEdStyle(next); try { localStorage.setItem("vima-editor-style", JSON.stringify(next)); } catch {} }} /></label>)}
        </div>
        <div className="drow">
          <button className="dchip on" onClick={() => edDownload("SKILL.md", `# ${edStyle.name}\nTrigger: /${edStyle.name} raw/take.mp4\n\n1. Setup: HyperFrames, faster-whisper, FFmpeg, Playwright. Folders raw, references, B-roll. Originals intact.\n2. Rough cut: word timings, keep hook and last complete take, drop false starts, draggable edges, approval gate.\n3. Storyboard: beats with line, still, motion. Anchor to opening words. Approval before animating.\n4. Editor: stable beat IDs, cached clips, timestamped notes, re-render only affected beats, join and check sync.\n5. Style: fonts ${edStyle.font}; colors ${edStyle.colors}; captions ${edStyle.captions}; motion ${edStyle.motion}.\n\nTest on a new clip and show the first rough cut.\n`)}>Download SKILL.md</button>
          <button className="dchip" onClick={() => { saveBeats(edSeedBeats); setEdStep(2); setNotice("Skill loaded on a fresh cut. Review the rough cut first."); }}>Test on new clip</button>
        </div>
      </div>}
    </section>
  );

  return (
    <main className="app">
      {view === "landing" && (<>
      {/* ===== Vima landing ===== */}
      <header className="vnav">
        <a className="vlogo" href="#top"><VimaLogo /></a>
        <nav className="vlinks">
          <a href="#" onClick={(e)=>{e.preventDefault();openApp("generate");}}>Studio</a><a href="#models">Tools</a><a href="#trends">Moodboards</a><a href="#" onClick={(e)=>{e.preventDefault();openApp("library");}}>Assets</a>
        </nav>
        <div className="vnavright">
          {user ? <button className="vsignin" onClick={() => openApp("generate")}>{(user.email||"Studio").split("@")[0]}</button> : <button className="vsignin" onClick={() => setAuthOpen(true)}>Sign in</button>}
          <a className="vcircle" href="#" onClick={(e)=>{e.preventDefault();openApp("library");}} aria-label="Your library"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-5.5 8-5.5s6.5 1.5 8 5.5"/></svg></a>
        </div>
      </header>

      <section className="vhero" id="top">
        <div className="vheroband">
          {HERO.map(([nm, img], i) => (
            <img key={nm} src={img} alt="" className={heroIdx === i ? "on" : ""} />
          ))}
          <div className="vherofade" />
        </div>
        <div className="vherocopy">
          <p className="vcounter">TAKE 0{heroIdx + 1}: {HERO[heroIdx][0].toUpperCase()}</p>
          <h1>One prompt.<br />Every engine.</h1>
          <p className="vherosub">Seedance class physics. Astra and Opus brains. We pick the top model for your shot, so you don't have to.</p>
          <p className="vtrust">Free to start · No card · No model menus · Judged takes</p>
          <div className="vctarow">
            <button className="vbtn" onClick={() => openApp("generate")}>Direct my shot →</button>
            <a className="vbtn dark" href="#pricing">See plans</a>
          </div>
        </div>
        <div className="vrail">
          {HERO.map(([nm, img], i) => (
            <button key={nm} className={`vrailcard ${heroIdx === i ? "on" : ""}`} onClick={() => setHeroIdx(i)}>
              <img src={img} alt="" /><span>{nm}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="vsec vrouter" id="models">
        <p className="veyebrow">The Router</p>
        <h2 className="vstate">Every top model. <span>One prompt.</span></h2>
        <div className="vmarquee"><div className="vmarquee-track">
          {[...MODELSTRIP, ...MODELSTRIP].map(([m, kind], i) => <span key={i} className="vmpill"><i>{kind}</i>{m}</span>)}
        </div></div>
        <p className="vmarquee-note">Brains and engines Vima routes between. Pro brains use your key or credits.</p>
        <div className="vstatlist">
          {[["01","prompt in. No model menus."],
            ["10+","engines routed silently."],
            ["18","camera moves. Every take judged."]].map(([n, d]) => (
            <div key={n}><b>{n}</b><p>{d}</p></div>
          ))}
        </div>
        <div className="vsteps">
          {["Understand","Cast","Film","Judge"].map((st, i) => <span key={st}><i>0{i + 1}</i>{st}</span>)}
        </div>
      </section>

      <section className="vsec">
        <p className="veyebrow">The Studio</p>
        <h2 className="vh2">What will you make?</h2>
        <div className="vmosaic">
          {[["Video","Real motion, any style.","/hero/surfer.jpg","flow","big"],
            ["Image","Phrase in, frame out.","/hero/face.jpg","generate",""],
            ["Voice","Narration and dubbing, soon.","/hero/mic.jpg","flow",""],
            ["Canvas","Shots chained into pieces.","/hero/waterfall.jpg","generate","wide"]].map(([t, d, img, href, cls]) => (
            <a key={t} className={`vcreatecard ${cls}`} href="#" onClick={(e)=>{e.preventDefault();openApp(href);}}>
              <img src={img} alt="" /><span className="varrow">↗</span><div><h3>{t}</h3><p>{d}</p></div>
            </a>
          ))}
        </div>
      </section>

      <section className="vsec" id="brains">
        <p className="veyebrow">The Brains</p>
        <div className="vheadrow"><h2 className="vcond">Trending brains</h2><span className="vmeta">CAST PER SHOT</span></div>
        <div className="vmodelrail">
          {[["GPT-6.3 Astra","/hero/astronaut.jpg","ASTRA","6.3","Hears and sees your reference."],
            ["Claude Opus 5.6","/hero/tokyo.jpg","OPUS","5.6","Plans the hardest shots."],
            ["Gemini 4 Neon","/hero/concert.jpg","NEON","4","Fast everyday directing."]].map(([nm, img, giant, num, cap]) => (
            <a key={nm} className="vmodelcard vbraincard" href="#" onClick={(e)=>{e.preventDefault();openApp("generate");}}>
              <img src={img} alt="" />
              <span className="vmodelgiant">{giant}<i>{num}</i></span>
              <div className="vmodelbody"><h3>{nm}</h3><p>{cap}</p><span className="vbrainchip">Pro: your key or credits</span></div>
            </a>
          ))}
        </div>
        <p className="vbody">Free brain included. Pro never billed silently.</p>
      </section>

      <section className="vsec">
        <p className="veyebrow">The Toolkit</p>
        <div className="vheadrow"><h2 className="vcond">Shot types</h2><span className="vmeta">YOU NEVER PICK</span></div>
        <div className="vshotrail">
          {[["Action","/hero/skate.jpg","Speed and impact."],
            ["Cinema","/hero/surfer.jpg","Graded, patient camera."],
            ["Anime","/hero/tokyo.jpg","Bold drawn worlds."],
            ["Longtake","/hero/chef.jpg","One frame, unfolding."],
            ["Recast","/hero/forest.jpg","Swap subject, keep motion."],
            ["Vima-1","/hero/desert.jpg","Our model, in training."]].map(([nm, img, cap]) => (
            <a key={nm} className="vshotcard" href="#" onClick={(e)=>{e.preventDefault();openApp("generate");}}>
              <img src={img} alt="" />
              <div className="vshotmeta"><h3>{nm}</h3><p>{cap}</p><span>Routed for you</span></div>
            </a>
          ))}
        </div>
      </section>

      <section className="vsec" id="trends">
        <p className="veyebrow">The Proof</p>
        <div className="vheadrow"><h2 className="vcond">Made with Vima</h2><span className="vmeta">JUDGE-APPROVED</span></div>
        <div className="vmasonry">
          {([...work.map(w=>({id:w.id,url:w.src,img:w.poster,type:w.kind,cat:w.cat||"Made",model:"Made with Vima",prompt:w.prompt,judge:w.judge})), ...library.slice(0,6).map(i=>({...i,model:"Made with Vima"})), ...TRENDS].slice(0, 6)).map((i, idx) => (
            <div className={`vtrendcard m${idx % 3}`} key={i.id || idx}>
              {i.url && i.type !== "image" ? <video src={i.url} muted loop playsInline controls />
                : <img src={i.url || i.img} alt="" />}
              <span className="vrank">#{idx + 1}</span>
              <div className="vtrendmeta"><b>{i.cat || "Made"}</b><span>{(i.model || "Showcase").toUpperCase()}{i.judge ? ` · JUDGE ${i.judge}` : ""}</span></div>
              {i.prompt && <button className="vrecreate" onClick={() => { setPrompt(i.prompt); openApp("generate"); }}>Recreate</button>}
            </div>
          ))}
        </div>
        <div className="vcenter"><button className="vbtn dark" onClick={() => openApp("library")}>Your library</button><button className="vbtn" onClick={() => openApp("generate")}>Make yours free →</button></div>
      </section>

      <section className="vsec" id="pricing">
        <p className="veyebrow">Plans</p>
        <h2 className="vh2">One plan. Every top model.</h2>
        <p className="vbody">Instead of five subscriptions.</p>
        <div className="vpricing">
          {[["Free","$0","3 shots/day","Routing, editor, library. No card.",0],
            ["Creator","$12","300 credits/mo","Priority, longer takes, Scenebuilder.",1],
            ["Pro","$29","900 credits/mo","Fastest routes. Commercial use.",0],
            ["Studio","$79","3,000 credits/mo","Team, API, tuned Vima-1.",0]].map(([t, price, credits, d, hot]) => (
            <div key={t} className={`vprice ${hot ? "hot" : ""}`}>
              {hot ? <span className="vhotbadge">Most picked</span> : null}
              <h3>{t}</h3><b>{price}<small>{price === "$0" ? "/forever" : "/mo"}</small></b>
              <span>{credits}</span><p>{d}</p>
              {t === "Free"
                ? <button className="vbtn dark" onClick={() => openApp("generate")}>Start free →</button>
                : <button className={hot ? "vbtn" : "vbtn dark"} onClick={() => joinWaitlist(t)}>{waitPlan === t ? "On the waitlist ✓" : "Join waitlist"}</button>}
            </div>
          ))}
        </div>
        <input type="email" className="vwait" placeholder="Email for paid launch"
          value={waitEmail} onChange={(e) => setWaitEmail(e.target.value)} autoComplete="email" />
      </section>

      <section className="vsec vfaq">
        <p className="veyebrow">Questions</p>
        <h2 className="vh2">Asked, answered</h2>
        <div className="vfaqgrid">
        {[["Do I pick a model?","No. Describe the shot. Vima casts it."],
          ["Cost to start?","Free daily shots. No card."],
          ["Which model do I get?","The one that fits, rerouted if busy."],
          ["Consistent style?","Edit, vary, animate, chain shots."]].map(([q, a]) => (
          <details key={q}><summary>{q}<span>+</span></summary><p>{a}</p></details>
        ))}
        </div>
      </section>

      <section className="vsec vfinal">
        <h2>One prompt in. <span>A finished take out.</span></h2>
        <button className="vbtn" onClick={() => openApp("generate")}>Direct my shot →</button>
      </section>

      <footer className="vfoot">
        <a className="vlogo" href="#top"><VimaLogo /></a>
        <nav><a href="#" onClick={(e)=>{e.preventDefault();openApp("generate");}}>Studio</a><a href="#models">Tools</a><a href="#trends">Moodboards</a><a href="#" onClick={(e)=>{e.preventDefault();openApp("library");}}>Assets</a><a href="#pricing">Pricing</a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></nav>
        <div className="vfootrow"><span>© 2026 vima</span><span className="vlang">EN · Free</span></div>
      </footer>


      </>)}
      {view === "app" && (<>
      {/* ===== Vima dashboard, reference layout in purple ===== */}
      <header className="vnav">
        <a className="vlogo" href="#top" onClick={(e)=>{e.preventDefault();goLanding();}}><VimaLogo /></a>
        <nav className="vlinks">
          <a href="#" onClick={(e)=>{e.preventDefault();setTab("generate");}}>Studio</a><a href="#" onClick={(e)=>{e.preventDefault();setTab("generate");}}>Tools</a><a href="#" onClick={(e)=>{e.preventDefault();setTab("generate");}}>Moodboards</a><a href="#" onClick={(e)=>{e.preventDefault();setTab("library");}}>Assets</a>
        </nav>
        <div className="vnavright">
          {user ? <button className="vsignin" onClick={signOut}>{(user.email||"Studio").split("@")[0]}</button> : <button className="vsignin" onClick={() => setAuthOpen(true)}>Sign in</button>}
          <a className="vcircle" href="#" onClick={(e)=>{e.preventDefault();setTab("library");}} aria-label="Your library"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 5-5.5 8-5.5s6.5 1.5 8 5.5"/></svg></a>
        </div>
      </header>
      <div className="dash">
        <div className="dashtop">
          <nav className="dashtabs">
            {[["generate","Canvas"],["editor","Editor"],["library","Library"]].map(([id,nm])=>(
              <button key={id} className={tab===id?"on":""} onClick={()=>setTab(id)}>{nm}</button>))}
          </nav>
          <span className="dashtopbtns"><button className={`dchip filmchip ${filmOpen?"on":""}`} onClick={() => filmOpen ? setFilmOpen(false) : openFilm()}>Film</button><button className={`dchip ${agentOpen?"on":""}`} onClick={() => { setTab("generate"); setFilmOpen(false); setAgentOpen(!agentOpen); }}>Vima Agent</button><button className="dchip" onClick={() => setBackstageOpen(true)}>Backstage</button><button className="vbtn small" disabled={!!busy} onClick={genAction}>{busy ? stage || "Working" : "Generate"} →</button></span>
        </div>
        <div className="dashgrid">
          <aside className="dashrail">
            <input className="dashsearch" placeholder="Search assets" value={assetQ} onChange={(e)=>setAssetQ(e.target.value)} />
            <p className="dashlabel">Canvas nodes</p>
            {[["prompt","Prompt"],["reference","Reference image"],["character","Character"],["emotion","Emotion"],["audio","Audio / Voice"],["camera","Camera"],["director","Director"],["format","Format"],["preview","Live preview"]].map(([id,nm])=>(
              <button key={id} className={`dashasset ${selNode===id?"on":""}`} onClick={()=>focusNode(id)}>▸ {nm}<span>{selNode===id?"Selected":"Go"}</span></button>))}
            <p className="dashlabel">Assets</p>
            <button className={`dashasset ${filmOpen?"on":""}`} onClick={openFilm}>▸ Film mode<span>script to film</span></button>
            <button className={`dashasset ${agentOpen?"on":""}`} onClick={()=>{setTab("generate");setFilmOpen(false);setAgentOpen(true);}}>▸ Vima Agent<span>{activePack.name}</span></button>
            <button className="dashasset" onClick={()=>setTab("library")}>▸ My takes <span>{library.length}</span></button>
            <button className="dashasset" onClick={()=>{setTab("library");}}>▸ Scenebuilder <span>{sceneIds.length}</span></button>
            <p className="dashlabel">Characters</p>
            <div className="dashchars">
              {[["/hero/face.jpg","Portrait"],["/hero/horse.jpg","Rider"],["/hero/tokyo.jpg","City lead"],["/hero/astronaut.jpg","Explorer"]].filter(([img,nm])=>nm.toLowerCase().includes(assetQ.toLowerCase())).map(([img,nm])=>(
                <button key={nm} className="dashchar" onClick={()=>{setCharName(nm);setRefUrl(img);focusNode("character");}}>
                  <img src={img} alt="" /><span>{nm}</span></button>))}
            </div>
            <p className="dashlabel">Voices</p>
            {["Warm narrator","Deep narrator","Bright creator"].map(v=>(
              <button key={v} className={`dashasset ${voice===v?"on":""}`} onClick={()=>{setVoice(v);focusNode("audio");}}>{v}<span>{voice===v?"In use":"Use"}</span></button>))}
            <p className="dashlabel">Models routed for you</p>
            {[["Seedance-class","Physics"],["GPT-6.3 Astra","Brain"],["Claude Opus 5.6","Brain"],["Gemini 4 Neon","Brain"],["Wan 2.2","Engine"]].map(([nm,k])=>(
              <div key={nm} className="dashmodel"><span className="dashdot" />{nm}<span>{k}</span></div>))}
            <button className="dashasset" onClick={() => setBackstageOpen(true)}>Backstage keys<span>Open</span></button>
          </aside>

          {tab === "generate" && filmOpen ? (
          <section className="vlibwrap vagent vfilm">
            <div className="dpanel" style={{marginTop:0}}>
              <div className="dhead"><h2>Film mode</h2><span>Idea in. Treatment, scenes, shots, timeline, one film out.</span></div>
              <p className="dsmall">Brain writes the film, character stays locked every shot, judge rerolls weak takes, you reorder and trim, vima stitches with title card and captions. Zero cost owner: free brains and engines, per user daily cap, paid brains only on user key or credits.</p>
              <div className="vnode" style={{position:"relative",left:0,top:0,width:"100%"}}>
                {nodeHead("director", "Brains and models, honest status", brainStatus?.chain || "checking")}
                {(brainStatus?.status || []).map((b) => (
                  <div key={b.id} className="dashmodel"><span className="dashdot" />{b.name}
                    <span>{b.status} · {b.cost}</span></div>))}
                {!brainStatus && <p className="dsmall">Checking connected brains...</p>}
                <p className="dsmall">Chain: Gemini, Groq, Pollinations, local playbook. {brainStatus?.quota || ""}</p>
                <div className="drow"><button className="dchip on" onClick={testBrain}>Test brain chain live</button>
                <button className="dchip" onClick={() => setBackstageOpen(true)}>Backstage keys</button></div>
                {brainTest && <p className="dsmall">{brainTest}</p>}
              </div>
              <label className="vspec"><span>Idea or script</span>
                <textarea className="vtext" rows={4} value={filmIdea} onChange={(e) => setFilmIdea(e.target.value)} /></label>
              <div className="drow" style={{flexWrap:"wrap"}}>
                <div className="dseg">{["Drama","Comedy","Horror","Romance","Action","Documentary"].map((g) => (
                  <button key={g} className={filmGenre===g?"on":""} onClick={() => setFilmGenre(g)}>{g}</button>))}</div>
                <div className="dseg">{[15,30,60,90].map((d) => (
                  <button key={d} className={filmTarget===d?"on":""} onClick={() => setFilmTarget(d)}>{d}s</button>))}</div>
                <div className="dseg">{Object.keys(SIZES).map((a) => (
                  <button key={a} className={filmAspect===a?"on":""} onClick={() => { setFilmAspect(a); setAspect(a); }}>{a}</button>))}</div>
              </div>
              <div className="vnode" style={{position:"relative",left:0,top:0,width:"100%"}}>
                {nodeHead("character", "Character lock", charLock ? "locked" : "set look")}
                <div className="drow">
                  {refUrl ? <img className="vrefimg small" src={refUrl} alt="Locked character" /> : <span className="dsmall">No reference image yet.</span>}
                  <label className="dchip on">Upload reference<input type="file" accept="image/*" hidden onChange={onPhoto} /></label>
                  <button className={`dchip ${charLock?"on":""}`} onClick={() => setCharLock(!charLock)}>{charLock ? "Lock on" : "Lock off"}</button>
                </div>
                <input className="dinput" type="text" placeholder="Character name and exact look, reused every shot"
                  value={charName} onChange={(e) => setCharName(e.target.value)} />
                <p className="dsmall">Reference frame starts every shot when set. Description is repeated in every prompt.</p>
              </div>
              <button className="dgenerate" disabled={!!filmBusy} onClick={planFilm}>
                {filmBusy && !filmPlan ? filmBusy : "Write film plan with brain"} →</button>
              {(filmBusy || agentBusy) && filmPlan && <p className="dsmall">{filmBusy} {agentBusy}</p>}
              {progress > 0 && <div className="dprogress"><i style={{ width: `${progress}%` }} /></div>}
              {filmPlan && <>
                <div className="vnode vagentplan" style={{position:"relative",left:0,top:0,width:"100%"}}>
                  {nodeHead("preview", "Treatment", filmPlan.brain)}
                  <input className="dinput" type="text" value={filmPlan.title}
                    onChange={(e) => setFilmPlan({ ...filmPlan, title: e.target.value })} />
                  <label className="vspec"><span>Logline</span>
                    <input className="dinput" type="text" value={filmPlan.logline || ""}
                      onChange={(e) => setFilmPlan({ ...filmPlan, logline: e.target.value })} /></label>
                  <label className="vspec"><span>Treatment</span>
                    <textarea className="vtext" rows={3} value={filmPlan.treatment || ""}
                      onChange={(e) => setFilmPlan({ ...filmPlan, treatment: e.target.value })} /></label>
                  <label className="vspec"><span>Character lock description</span>
                    <textarea className="vtext" rows={2} value={filmPlan.character?.description || ""}
                      onChange={(e) => setFilmPlan({ ...filmPlan, character: { ...filmPlan.character, description: e.target.value } })} /></label>
                  <p className="dsmall">Music: {filmPlan.music}</p>
                  <div className="drow">
                    {filmPlan.scenes.map((sc, si) => <span key={si} className="dchip">{sc.label}</span>)}
                  </div>
                </div>
                <p className="dashlabel">Scene nodes, drag to arrange, edit in place</p>
                <div className="vfilmcanvas">
                  {filmPlan.shots.map((shot, i) => (
                    <div key={i} className="vnode vfilmnode"
                      style={{ left: (filmPos[i] || [20,20])[0], top: (filmPos[i] || [20,20])[1], width: 310 }}
                      onPointerDown={(e) => filmNodeDown(e, i)}>
                      {nodeHead("preview", `${shot.sceneLabel}`, shotState[i]?.status || (filmDone[i] ? "done" : "planned"))}
                      {filmDone[i]?.item?.url
                        ? <video className="vprevmedia" src={filmDone[i].item.url} controls playsInline muted loop />
                        : shotState[i]?.posterUrl ? <img className="vprevmedia" src={shotState[i].posterUrl} alt="Shot poster" /> : null}
                      <input className="dinput" type="text" value={shot.label}
                        onChange={(e) => filmEditShot(i, { label: e.target.value })} />
                      <textarea className="vtext" rows={3} value={shot.video_prompt}
                        onChange={(e) => filmEditShot(i, { video_prompt: e.target.value })} />
                      <label className="vspec"><span>Dialogue</span>
                        <input className="dinput" type="text" value={shot.dialogue || ""}
                          onChange={(e) => filmEditShot(i, { dialogue: e.target.value })} /></label>
                      <label className="vspec"><span>Voiceover</span>
                        <input className="dinput" type="text" value={shot.voiceover || ""}
                          onChange={(e) => filmEditShot(i, { voiceover: e.target.value })} /></label>
                      <div className="drow">
                        <span className="dchip">{shot.camera}</span><span className="dchip">{shot.emotion}</span>
                        <span className="dchip">{shot.duration}s</span>
                        {filmDone[i]?.judge?.motion != null && <span className="dchip on">Judge {filmDone[i].judge.motion}/100</span>}
                      </div>
                      <p className="dsmall">Music cue: {shot.music} · Audio: {shot.audio}</p>
                    </div>))}
                </div>
                <div className="drow">
                  <button className={`dchip ${filmApproved?"on":""}`} onClick={() => setFilmApproved(!filmApproved)}>
                    {filmApproved ? "Plan approved" : "Approve film plan"}</button>
                  <button className="dgenerate" style={{flex:1}} disabled={!filmApproved || !!filmBusy} onClick={runFilm}>
                    {filmBusy ? filmBusy : "Film every shot"} →</button>
                </div>
                <p className="dsmall">Approve gate first. Finished shots save to library and resume if quota pauses you.</p>
              </>}
              {filmPlan && Object.keys(filmDone).length > 0 && <>
                <p className="dashlabel">Timeline, reorder and trim</p>
                <div className="vfilmtimeline">
                  {(filmOrder.length ? filmOrder : Object.keys(filmDone).map(Number)).filter((i) => filmDone[i]?.item).map((i, pos) => (
                    <div key={i} className="vfilmclip">
                      <video src={filmDone[i].item.url} muted playsInline loop
                        onMouseEnter={(e) => e.currentTarget.play().catch(() => {})}
                        onMouseLeave={(e) => e.currentTarget.pause()} />
                      <b>{pos + 1}. {filmPlan.shots[i].label}</b>
                      <span className="dsmall">Judge {filmDone[i].judge?.motion ?? "n/a"}</span>
                      <div className="drow">
                        <button className="dchip" onClick={() => filmMove(pos, -1)}>←</button>
                        <button className="dchip" onClick={() => filmMove(pos, 1)}>→</button>
                      </div>
                      <label className="dsmall">Trim in {filmPlan.shots[i].trimIn || 0}s
                        <input type="range" min="0" max="2" step="0.5" value={filmPlan.shots[i].trimIn || 0}
                          onChange={(e) => filmEditShot(i, { trimIn: +e.target.value })} /></label>
                      <label className="dsmall">Trim out {filmPlan.shots[i].trimOut || 0}s
                        <input type="range" min="0" max="2" step="0.5" value={filmPlan.shots[i].trimOut || 0}
                          onChange={(e) => filmEditShot(i, { trimOut: +e.target.value })} /></label>
                    </div>))}
                </div>
                <div className="drow" style={{flexWrap:"wrap"}}>
                  <button className={`dchip ${filmTitleCard?"on":""}`} onClick={() => setFilmTitleCard(!filmTitleCard)}>Title card</button>
                  <button className={`dchip ${filmCaptions?"on":""}`} onClick={() => setFilmCaptions(!filmCaptions)}>Burn captions</button>
                  <button className="dgenerate" style={{flex:1}} disabled={!!filmBusy} onClick={stitchFilm}>
                    {filmBusy ? filmBusy : "Stitch into one film"} →</button>
                </div>
              </>}
              {filmResult && <div className="vnode vagentplan" style={{position:"relative",left:0,top:0,width:"100%"}}>
                {nodeHead("preview", "Your film", filmResult.ext)}
                <video className="vprevmedia" src={filmResult.url} controls playsInline />
                <div className="drow" style={{flexWrap:"wrap"}}>
                  <a className="dchip on" href={filmResult.url} download={`vima-film.${filmResult.ext || "webm"}`}>Export film</a>
                  {Object.values(filmDone)[0]?.poster?.url &&
                    <a className="dchip" href={Object.values(filmDone)[0].poster.url} download="vima-film-poster.jpg">Export poster</a>}
                  <button className="dchip" onClick={() => downloadText("vima-film-script.txt", filmScriptText())}>Export script</button>
                  <button className="dchip" onClick={() => setTab("library")}>Open library</button>
                </div>
                <p className="dsmall">Saved to library as a film project. Export is MP4 where the browser supports it, WebM otherwise. Music and voiceover are script cues, not baked audio.</p>
              </div>}
              {filmPlan && !filmResult && <div className="drow">
                <button className="dchip" onClick={() => downloadText("vima-film-script.txt", filmScriptText())}>Export script now</button>
              </div>}
            </div>
          </section>
          ) : tab === "generate" && agentOpen ? (
          <section className="vlibwrap vagent">
            <div className="dpanel" style={{marginTop:0}}>
              <div className="dhead"><h2>Vima Agent</h2><span>Describe the outcome. Vima plans, films, judges, captions.</span></div>
              <p className="dsmall">Same operator playbook Pulse uses: reference study, shot plan, prompt craft, judge gates, reroll weak takes, assemble, caption, export pack. Free brains and engines by default. Pro brains only with your key or credits. Posting stays yours: you get the finished pack plus checklist.</p>
              <div className="vnode" style={{position:"relative",left:0,top:0,width:"100%"}}>
                {nodeHead("director", "Brain status", brainStatus ? (brainStatus.serverBrain ? "server connected" : "free route") : "checking")}
                <p className="dsmall">Server brains: {brainStatus ? (brainStatus.brains?.length ? brainStatus.brains.join(", ") : "none configured, free brain route active") : "checking..."}</p>
                {(brainStatus?.status || []).map((b) => (
                  <div key={b.id} className="dashmodel"><span className="dashdot" />{b.name}<span>{b.status} · {b.cost}</span></div>))}
                <p className="dsmall">Chain: Gemini, Groq, Pollinations, local. Per user daily cap. Owner never billed, no card routes.</p>
                <p className="dsmall">Your browser keys: {[anthropicKey && "Claude", openaiKey && "Astra", geminiKey && "Gemini", groqKey && "Groq"].filter(Boolean).join(", ") || "none yet"}</p>
                <p className="dsmall">Recommended free brain: Gemini AI Studio key, no card, 2 minutes at aistudio.google.com/apikey, paste in Backstage. Groq free key also works at console.groq.com/keys. Claude and Astra are pro, your key or credits.</p>
                <div className="drow">
                  <button className="dchip on" onClick={testBrain}>Test brain live</button>
                  <a className="dchip" href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">Get free Gemini key</a>
                  <a className="dchip" href="https://console.groq.com/keys" target="_blank" rel="noreferrer">Get free Groq key</a>
                  <button className="dchip" onClick={() => setBackstageOpen(true)}>Paste key in Backstage</button>
                </div>
                {brainTest && <p className="dsmall">{brainTest}</p>}
              </div>
              <div className="drow" style={{flexWrap:"wrap"}}>
                {packs.map((pk) => (
                  <button key={pk.id} className={`dchip ${packId===pk.id?"on":""}`}
                    onClick={() => { setPackId(pk.id); setAgentBrief(pk.briefHint); setAgentPlan(null); setAgentApproved(false); }}>
                    {pk.name}</button>))}
                <button className="dchip" onClick={() => setPackEditOpen(!packEditOpen)}>{packEditOpen ? "Close knowledge" : "Edit knowledge"}</button>
              </div>
              <p className="dsmall">{activePack.tag}</p>
              {packEditOpen && <>
                <textarea className="vtext" rows={10} value={activePack.knowledge}
                  onChange={(e) => savePacks(packs.map((x) => x.id === packId ? { ...x, knowledge: e.target.value } : x))} />
                <div className="drow">
                  <button className="dchip" onClick={() => savePacks(SEED_PACKS)}>Reset all packs</button>
                  <span className="dsmall">Saved in this browser. The agent reads this before planning.</span>
                </div>
              </>}
              <div className="vnode" style={{position:"relative",left:0,top:0,width:"100%"}}>
                {nodeHead("director", "Learning loop", `${feedback.length} posts learned`)}
                <p className="dsmall">Vima ranks styles by recorded views, likes, comments. Best first: {feedback.slice().sort((a,b)=>((b.views||0)+(b.likes||0)*10+(b.comments||0)*15)-((a.views||0)+(a.likes||0)*10+(a.comments||0)*15)).slice(0,3).map((f)=>`${f.style} (${f.views ?? "views unknown"})`).join(" · ")}</p>
                <div className="drow" style={{flexWrap:"wrap"}}>
                  <input className="dinput" style={{flex:2,minWidth:180}} placeholder="Post URL" value={fbForm.url} onChange={(e)=>setFbForm({...fbForm,url:e.target.value})} />
                  <input className="dinput" style={{flex:1,minWidth:120}} placeholder="Style, e.g. morph hook" value={fbForm.style} onChange={(e)=>setFbForm({...fbForm,style:e.target.value})} />
                </div>
                <div className="drow" style={{flexWrap:"wrap"}}>
                  <select className="dinput" value={fbForm.account} onChange={(e)=>setFbForm({...fbForm,account:e.target.value})}>
                    <option>@sea_ai_</option><option>@seattle.redline</option><option>other</option></select>
                  {["views","likes","comments"].map((k)=>(
                    <input key={k} className="dinput" style={{width:90}} type="number" min="0" placeholder={k} value={fbForm[k]} onChange={(e)=>setFbForm({...fbForm,[k]:e.target.value})} />))}
                  <button className="dchip on" onClick={addFeedback}>Teach Vima</button>
                  <label className="dchip" style={{cursor:"pointer"}}>Import CSV/JSON
                    <input type="file" accept=".csv,.json" style={{display:"none"}} onChange={(e)=>importFeedback(e.target.files?.[0])} /></label>
                </div>
                {feedback.slice(0,4).map((f)=>(
                  <p key={f.id} className="dsmall">{f.account} · {f.style} · views {f.views ?? "unknown"} · likes {f.likes ?? "unknown"} · comments {f.comments ?? "unknown"}
                    <button className="dchip" style={{marginLeft:8}} onClick={()=>saveFeedback(feedback.filter((x)=>x.id!==f.id))}>Forget</button></p>))}
              </div>
              <label className="vspec"><span>Brief, plain words</span>
                <textarea className="vtext" rows={3} value={agentBrief} onChange={(e) => setAgentBrief(e.target.value)}
                  placeholder="e.g. Winter Pike Place reel, dreamy snow, end on a follower home" /></label>
              <div className="drow">
                <div className="dseg">{Object.keys(SIZES).map((a) => (
                  <button key={a} className={aspect === a ? "on" : ""} onClick={() => setAspect(a)}>{a}</button>))}</div>
                <button className="dgenerate" style={{flex:1}} disabled={!!agentBusy} onClick={planAgent}>
                  {agentBusy && !agentPlan ? agentBusy : "Plan with Vima Agent"} →</button>
              </div>
              {agentBusy && agentPlan && <p className="dsmall">{agentBusy}</p>}
              {agentPlan && <>
                <div className="vnode vagentplan" style={{position:"relative",left:0,top:0,width:"100%"}}>
                  {nodeHead("preview", "Plan node", agentPlan.brain)}
                  <input className="dinput" type="text" value={agentPlan.title}
                    onChange={(e) => setAgentPlan({ ...agentPlan, title: e.target.value })} />
                  <label className="vspec"><span>Hook</span>
                    <input className="dinput" type="text" value={agentPlan.hook || ""}
                      onChange={(e) => setAgentPlan({ ...agentPlan, hook: e.target.value })} /></label>
                </div>
                <div className="vagent shots">
                  {agentPlan.shots.map((shot, i) => (
                    <div key={i} className="vnode vagentshot" style={{position:"relative",left:0,top:0,width:"100%"}}>
                      {nodeHead("preview", `Shot ${i + 1}: ${shot.label || ""}`, shotState[i]?.status || "planned")}
                      {shotState[i]?.url
                        ? <video className="vprevmedia" src={shotState[i].url} controls playsInline muted loop />
                        : shotState[i]?.posterUrl ? <img className="vprevmedia" src={shotState[i].posterUrl} alt="Shot poster" /> : null}
                      <textarea className="vtext" rows={3} value={shot.video_prompt}
                        onChange={(e) => setAgentPlan({ ...agentPlan, shots: agentPlan.shots.map((x, j) => j === i ? { ...x, video_prompt: e.target.value } : x) })} />
                      <div className="drow">
                        <span className="dchip">{shot.camera}</span><span className="dchip">{shot.emotion}</span>
                        <span className="dchip">{shot.duration || 4}s</span>
                        {shot.blockout && <span className="dchip" title={VACE_ROUTE.note}>Tripo to Blender blockout to Wan VACE</span>}
                        {shotState[i]?.judge != null && <span className="dchip on">Judge {shotState[i].judge}/100</span>}
                        {shotState[i]?.judgeDetail && <span className="dchip">angle {shotState[i].judgeDetail.angle} · wheels {shotState[i].judgeDetail.wheel} · text risk {shotState[i].judgeDetail.textRisk}{shotState[i].judgeDetail.vision != null ? ` · vision ${shotState[i].judgeDetail.vision}` : ""}{shotState[i].judgeDetail.transition != null ? ` · match cut ${shotState[i].judgeDetail.transition}` : ""}{shotState[i].judgeDetail.loop != null ? ` · loop ${shotState[i].judgeDetail.loop}` : ""}{shotState[i].judgeDetail.fails?.length ? ` · fail ${shotState[i].judgeDetail.fails.join(", ")}` : " · gates pass"}</span>}
                      </div>
                      <p className="dsmall">Audio: {shot.audio}</p>
                      {shotState[i]?.candidates && <div className="drow">{shotState[i].candidates.map((c, ci) => (
                        <button key={ci} className="dchip" title="Use this start frame next run"
                          onClick={() => { candidatePickRef.current[i] = ci; setNotice(`Start frame candidate ${ci + 1} picked for shot ${i + 1}. Run agent to use it.`); }}>
                          <img src={c.url} alt="" style={{width:44,height:64,objectFit:"cover",borderRadius:6,display:"block"}} />gate {c.score}</button>))}</div>}
                    </div>))}
                </div>
                <label className="vspec"><span>Caption</span>
                  <textarea className="vtext" rows={3} value={agentPlan.caption}
                    onChange={(e) => setAgentPlan({ ...agentPlan, caption: e.target.value })} /></label>
                <label className="vspec"><span>Hashtags</span>
                  <input className="dinput" type="text" value={(agentPlan.hashtags || []).join(" ")}
                    onChange={(e) => setAgentPlan({ ...agentPlan, hashtags: e.target.value.split(/\s+/).filter(Boolean) })} /></label>
                <label className="vspec"><span>Seed comment</span>
                  <input className="dinput" type="text" value={agentPlan.seedComment || ""}
                    onChange={(e) => setAgentPlan({ ...agentPlan, seedComment: e.target.value })} /></label>
                <div className="drow">
                  <button className={`dchip ${agentApproved?"on":""}`} onClick={() => setAgentApproved(!agentApproved)}>
                    {agentApproved ? "Plan approved" : "Approve plan"}</button>
                  <button className="dgenerate" style={{flex:1}} disabled={!agentApproved || !!agentBusy} onClick={runAgent}>
                    {agentBusy ? agentBusy : "Run agent: film every shot"} →</button>
                </div>
                <p className="dsmall">Approve gate: nothing generates until you approve. Quality loop: reference gate picks the start frame, legs match-cut, judge gates motion angle wheels and text, weak legs reroll up to 2 times, finish pass upscales 1080x1920 with grade and handheld shake.</p>
                {agentPlan.shots.some((s) => s.blockout) && <div>
                  <p className="dsmall">Identity pipeline: Tripo mesh, Blender clay blockout driver, Wan VACE follows driver depth, gated start frame locks look. {VACE_ROUTE.note}</p>
                  {BLOCKOUT_STEPS.map((s) => <p key={s} className="dsmall">{s}</p>)}
                </div>}
              </>}
              {agentPack && <div className="vnode vagentplan" style={{position:"relative",left:0,top:0,width:"100%"}}>
                {nodeHead("preview", "Content pack", `${agentPack.done.length} clips`)}
                <p className="dsmall">{agentPack.plan.caption}</p>
                <p className="dsmall">{(agentPack.plan.hashtags || []).join(" ")}</p>
                <p className="dsmall">Seed comment: {agentPack.plan.seedComment}</p>
                {(agentPack.plan.checklist || []).map((c) => <p key={c} className="dsmall">[ ] {c}</p>)}
                <div className="drow">
                  <button className="dchip on" onClick={downloadAgentPack}>Download pack (.zip)</button>
                  <button className="dchip" disabled={!!busy || sceneIds.length < 2} onClick={stitchScene}>Stitch reel ({sceneIds.length})</button>
                  <button className="dchip" onClick={() => setTab("library")}>Open library</button>
                  <button className="dchip" onClick={() => navigator.clipboard?.writeText(`${agentPack.plan.caption}\n\n${(agentPack.plan.hashtags||[]).join(" ")}`)}>Copy caption</button>
                </div>
                <p className="dsmall">Instagram posting is not automated. Export pack plus checklist is the handoff, same as Pulse gives you.</p>
              </div>}
            </div>
          </section>
          ) : tab === "editor" ? (
          <div className="vedwrap">{editorUI}</div>
          ) : tab === "library" ? (
          <section className="vlibwrap">
            <div className="dpanel" style={{marginTop:0}}>
              <div className="dhead"><h2>Library</h2><span>{library.length ? `${library.length} takes, everything editable` : "Your generations land here"}</span>
                <span className="drow" style={{margin:0}}>
                {sceneIds.length > 0 && <button className="dchip" onClick={() => setSceneIds([])}>Clear scene</button>}
                <button className="dchip" disabled={!!busy || sceneIds.length < 2} onClick={stitchScene}>Stitch scene ({sceneIds.length})</button>
                <button className="dchip on" onClick={() => setTab("generate")}>New take</button></span></div>
              {library.length === 0
                ? <div className="dempty">No generations yet. Describe a shot on the canvas and hit Generate.</div>
                : <div className="dlib">
                    {library.filter((i) => !assetQ || (i.prompt || "").toLowerCase().includes(assetQ.toLowerCase())).map((i) => (
                      <div className="dcard" key={i.id}>
                        {i.type === "image"
                          ? <img src={i.url} alt="Generated, click to edit" style={{cursor:"pointer"}} onClick={() => { setSelected(i); setEditText(""); }} />
                          : <video src={i.url} controls playsInline muted loop />}
                        <p className="dmeta">{i.type === "image" ? "Image" : "Video"} · {i.model || i.mode} · {i.preset}{i.type === "image" ? "" : judgeLabel(i.judge)}</p>
                        {i.prompt && <p className="dprompt">{i.prompt}</p>}
                        <div className="drow"><a className="dchip on" href={i.url} download={`vima-${i.preset}.${i.ext || "webm"}`}>Download</a></div>
                        {itemActions(i)}
                      </div>
                    ))}
                  </div>}
            </div>
          </section>
          ) : (
          <section className="vcanvas" ref={canvasBoxRef} aria-label="Visual canvas editor"
            onPointerDown={canvasPointerDown} onPointerMove={canvasPointerMove}
            onPointerUp={canvasPointerUp} onPointerCancel={canvasPointerUp} onWheel={canvasWheel}>
            <div className="vworld" style={{ transform: `translate(${cview.x}px,${cview.y}px) scale(${cview.k})` }}>
              <svg className="vwires" width="1600" height="940" aria-hidden="true">
                {Object.keys(DEFAULT_POS).filter((id) => id !== "preview").map((id) => (
                  <path key={id} className={stage ? "live" : ""} d={wire(id)} />))}
              </svg>

              <div className={`vnode ${selNode==="prompt"?"sel":""} ${dragNode==="prompt"?"dragging":""}`} data-node="prompt" style={{ left: nodePos.prompt[0], top: nodePos.prompt[1], width: NODE_W.prompt }} onPointerDown={(e) => nodePointerDown(e, "prompt")}> 
                {nodeHead("prompt", "Prompt", "your idea")}
                <textarea className="vtext" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the shot. Vima casts the model." />
                <div className="drow">
                  <button className="dchip" disabled={!!busy} onClick={enhancePrompt}>Read prompt</button>
                  <button className="dchip" disabled={!!busy} onClick={makeAIImage}>Make image</button>
                </div>
                {routerSuggestion && routerSuggestion.preset !== preset && (
                  <button className="dchip suggest" onClick={() => setPreset(routerSuggestion.preset)}>
                    Camera: {PRESETS.find((p) => p[0] === routerSuggestion.preset)?.[2]} {Math.round(routerSuggestion.confidence * 100)}%
                  </button>)}
                {(() => { const r = recallPrompt(prompt); return r ? (
                  <button className="dchip suggest" onClick={() => setPrompt(r.item.prompt)}>Memory match {Math.round(r.score * 100)}%: reuse</button>) : null; })()}
              </div>

              <div className={`vnode ${selNode==="reference"?"sel":""} ${dragNode==="reference"?"dragging":""}`} data-node="reference" style={{ left: nodePos.reference[0], top: nodePos.reference[1], width: NODE_W.reference }} onPointerDown={(e) => nodePointerDown(e, "reference")}> 
                {nodeHead("reference", "Reference image", "start frame")}
                {refUrl ? <img className="vrefimg" src={refUrl} alt="Reference" /> : <div className="vrefempty">No reference yet. Upload a photo or make an image.</div>}
                <div className="drow">
                  <label className="dchip on">Upload<input type="file" accept="image/*" hidden onChange={onPhoto} /></label>
                  <button className="dchip" disabled={!!busy} onClick={makeAIImage}>AI image</button>
                  {refUrl && <button className="dchip" onClick={() => { setRefUrl(""); setSourceKind("scene"); photoRef.current = null; }}>Remove</button>}
                </div>
                <p className="dsmall">{sourceKind === "photo" ? "Start frame locked into generation." : "Text only until you add a frame."}</p>
              </div>

              <div className={`vnode ${selNode==="character"?"sel":""} ${dragNode==="character"?"dragging":""}`} data-node="character" style={{ left: nodePos.character[0], top: nodePos.character[1], width: NODE_W.character }} onPointerDown={(e) => nodePointerDown(e, "character")}> 
                {nodeHead("character", "Character", charLock ? "locked" : "free")}
                <img className="vrefimg small" src={refUrl || "/hero/face.jpg"} alt="Character" />
                <input className="dinput" type="text" placeholder="Character name / look" value={charName} onChange={(e) => setCharName(e.target.value)} />
                <label className="dashlock">Character lock
                  <input type="checkbox" checked={charLock} onChange={(e) => setCharLock(e.target.checked)} /></label>
              </div>

              <div className={`vnode ${selNode==="emotion"?"sel":""} ${dragNode==="emotion"?"dragging":""}`} data-node="emotion" style={{ left: nodePos.emotion[0], top: nodePos.emotion[1], width: NODE_W.emotion }} onPointerDown={(e) => nodePointerDown(e, "emotion")}> 
                {nodeHead("emotion", "Emotion", `${emotionLevel}%`)}
                <div className="drow">
                  {["Joy","Awe","Tension","Calm","Drama","Playful"].map((em) => (
                    <button key={em} className={`dchip ${emotion===em?"on":""}`} onClick={() => setEmotion(em)}>{em}</button>))}
                </div>
                <div className="drow"><span className="dsmall">Intensity</span>
                  <input type="range" min="0" max="100" value={emotionLevel} onChange={(e) => setEmotionLevel(+e.target.value)} style={{ flex: 1 }} />
                  <b>{emotionLevel}%</b></div>
              </div>

              <div className={`vnode ${selNode==="audio"?"sel":""} ${dragNode==="audio"?"dragging":""}`} data-node="audio" style={{ left: nodePos.audio[0], top: nodePos.audio[1], width: NODE_W.audio }} onPointerDown={(e) => nodePointerDown(e, "audio")}> 
                {nodeHead("audio", "Audio / Voice", voiceMute ? "muted" : voice)}
                <div className="drow">
                  {["Warm narrator","Deep narrator","Bright creator"].map((v) => (
                    <button key={v} className={`dchip ${voice===v?"on":""}`} onClick={() => setVoice(v)}>{v}</button>))}
                </div>
                <textarea className="vtext" rows={2} value={voiceScript} onChange={(e) => setVoiceScript(e.target.value)} placeholder="Spoken line, optional" />
                <div className="drow">
                  <button className="dchip" onClick={speakVoice}>Preview voice</button>
                  <button className={`dchip ${voiceMute?"on":""}`} onClick={() => setVoiceMute(!voiceMute)}>{voiceMute ? "Muted" : "Mute"}</button>
                </div>
              </div>

              <div className={`vnode ${selNode==="camera"?"sel":""} ${dragNode==="camera"?"dragging":""}`} data-node="camera" style={{ left: nodePos.camera[0], top: nodePos.camera[1], width: NODE_W.camera }} onPointerDown={(e) => nodePointerDown(e, "camera")}> 
                {nodeHead("camera", "Camera", PRESETS.find((p) => p[0] === preset)?.[2])}
                <div className="vcamgrid">
                  {PRESETS.map(([id, ic, nm]) => (
                    <button key={id} className={preset === id ? "on" : ""} onClick={() => setPreset(id)}><span>{ic}</span>{nm}</button>))}
                </div>
                <div className="drow"><span className="dsmall">Intensity {intensity.toFixed(1)}x</span>
                  <input type="range" min="0.4" max="1.6" step="0.1" value={intensity} onChange={(e) => setIntensity(+e.target.value)} style={{ flex: 1 }} /></div>
                <div className="drow">
                  {Object.entries({ vignette: "Vignette", grain: "Grain", letterbox: "Letterbox", caption: "Caption" }).map(([k, nm]) => (
                    <button key={k} className={`dchip ${fx[k] ? "on" : ""}`} onClick={() => setFx({ ...fx, [k]: !fx[k] })}>{nm}</button>))}
                </div>
              </div>

              <div className={`vnode ${selNode==="director"?"sel":""} ${dragNode==="director"?"dragging":""}`} data-node="director" style={{ left: nodePos.director[0], top: nodePos.director[1], width: NODE_W.director }} onPointerDown={(e) => nodePointerDown(e, "director")}> 
                {nodeHead("director", "Director", stage || "ready")}
                <div className="vstages">
                  {["Understand","Cast","Film","Judge"].map((st) => <span key={st} className={stage === st ? "on" : ""}>{st}</span>)}
                </div>
                <div className="drow">
                  {[["auto","Auto brain"],["astra","Astra"],["opus","Opus"],["gemini","Gemini"],["groq","Groq"],["free","Free"]].map(([id, nm]) => (
                    <button key={id} className={`dchip ${brainChoice===id?"on":""}`} onClick={() => { setBrainChoice(id); localStorage.setItem("mf-brain", id); }}>{nm}</button>))}
                  <button className={`dchip ${enhance?"on":""}`} onClick={() => setEnhance(!enhance)}>Director {enhance ? "on" : "auto"}</button>
                </div>
                {spec ? <>
                  {[["subject","Subject"],["action","Action"],["setting","Setting"],["mood","Mood"]].map(([k, nm]) => (
                    <label key={k} className="vspec"><span>{nm}</span>
                      <input className="dinput" type="text" value={spec[k] || ""} onChange={(e) => setSpec({ ...spec, [k]: e.target.value })} /></label>))}
                  <textarea className="vtext" rows={3} value={spec.video_prompt || ""} onChange={(e) => setSpec({ ...spec, video_prompt: e.target.value })} />
                  <div className="drow">
                    {spec.shots?.length > 1 && spec.shots.map((sh, i) => (
                      <button key={i} className="dchip" onClick={() => setSpec({ ...spec, video_prompt: sh.video_prompt })}>Beat {i + 1}</button>))}
                    <button className="dchip" disabled={!!busy} onClick={enhancePrompt}>Re-read</button>
                    <button className="dchip" onClick={() => setSpec(null)}>Clear</button>
                  </div>
                </> : <p className="dsmall">Hit Read prompt and the shot spec appears here, fully editable before you generate.</p>}
              </div>

              <div className={`vnode ${selNode==="format"?"sel":""} ${dragNode==="format"?"dragging":""}`} data-node="format" style={{ left: nodePos.format[0], top: nodePos.format[1], width: NODE_W.format }} onPointerDown={(e) => nodePointerDown(e, "format")}> 
                {nodeHead("format", "Format", `${aspect} · ${duration}s`)}
                <div className="dseg">
                  {[["text", "Text"], ["frames", "Frames"], ["ingredients", "Ingredients"]].map(([id, nm]) => (
                    <button key={id} className={flowMode === id ? "on" : ""} onClick={() => { setFlowMode(id); if (id === "text") setSourceKind("scene"); }}>{nm}</button>))}
                </div>
                <div className="drow">
                  <div className="dseg" style={{flex:1}}>{Object.keys(SIZES).map((a) => (
                    <button key={a} className={aspect === a ? "on" : ""} onClick={() => setAspect(a)}>{a}</button>))}</div>
                  <div className="dseg" style={{flex:1}}>{[3, 5, 8].map((d) => (
                    <button key={d} className={duration === d ? "on" : ""} onClick={() => setDuration(d)}>{d}s</button>))}</div>
                </div>
                <div className="dseg">
                  {ENGINES.map(([id, nm]) => (
                    <button key={id} className={mode === id ? "on" : ""} onClick={() => setMode(id)}>{nm.replace("Vima ","")}</button>))}
                </div>
                {mode === "freeai" && <>
                  <div className="dseg">
                    {[["auto", "Auto route"], ["wan", "Motion"], ["hunyuan", "Cinema"], ["ltx", "Draft"]].map(([id, nm]) => (
                      <button key={id} className={freeModel === id ? "on" : ""} onClick={() => setFreeModel(id)}>{nm}</button>))}
                  </div>
                  <input className="dinput" type="password" placeholder="Studio access token, optional and free" value={hfToken} autoComplete="off"
                    onChange={(e) => { setHfToken(e.target.value); localStorage.setItem("mf-hf-token", e.target.value.trim()); setHfStatus(""); }}
                    onBlur={verifyHfToken} />
                  {hfStatus && <p className="dsmall">{hfStatus}</p>}
                </>}
                {mode === "flow" && <div className="drow"><a className="dchip" href="https://labs.google/fx/tools/flow" target="_blank" rel="noreferrer">Open overflow studio</a></div>}
                {mode === "wangp" && <div className="drow">
                  <a className="dchip" href="https://github.com/deepbeepmeep/Wan2GP" target="_blank" rel="noreferrer">Local engine repo</a>
                  <a className="dchip" href="https://github.com/kumailrizvi890/vima/blob/main/kaggle/wangp-free-ai.md" target="_blank" rel="noreferrer">Kaggle guide</a>
                </div>}
              </div>

              <div className={`vnode vpreview ${selNode==="preview"?"sel":""} ${dragNode==="preview"?"dragging":""}`} data-node="preview" style={{ left: nodePos.preview[0], top: nodePos.preview[1], width: NODE_W.preview }} onPointerDown={(e) => nodePointerDown(e, "preview")}> 
                {nodeHead("preview", "Live preview", busy ? stage || "working" : "ready")}
                {result ? (result.type==="image" ? <img className="vprevmedia" src={result.url} alt="Latest take, click to edit" onClick={() => document.getElementById("preview-edit")?.focus()} /> : <video className="vprevmedia" src={result.url} controls playsInline loop />)
                  : library[0] ? (library[0].type==="image" ? <img className="vprevmedia" src={library[0].url} alt="Latest take, click to edit" onClick={() => document.getElementById("preview-edit")?.focus()} /> : <video className="vprevmedia" src={library[0].url} controls playsInline muted loop />)
                  : refUrl ? <img className="vprevmedia" src={refUrl} alt="Preview" />
                  : <img className="vprevmedia" src="/hero/desert.jpg" alt="Preview" />}
                <div className="vstages">
                  {["Understand","Cast","Film","Judge"].map((st) => <span key={st} className={stage === st ? "on" : ""}>{st}</span>)}
                </div>
                {busy && <><p className="dsmall">{busy}</p>{progress > 0 && <div className="dprogress"><i style={{ width: `${progress}%` }} /></div>}</>}
                <div className="noderow"><span>{(result?.prompt || library[0]?.prompt || prompt).slice(0, 46)}</span>
                  <b>{result?.judge?.motion != null ? `Judge ${result.judge.motion}` : busy ? "Filming" : "Ready"}</b></div>
                <button className="dgenerate" disabled={!!busy} onClick={genAction}>{genLabel} →</button>
                {result && <div className="drow">
                  <a className="dchip on" href={result.url} download={`vima-${result.preset}.${result.ext || "webm"}`}>Download</a>
                  <button className="dchip" onClick={shareResult}>Share</button>
                  <button className="dchip" onClick={() => setTab("library")}>Library</button>
                </div>}
                {<>
                  <label className="vspec"><span>Edit this take</span>
                    <input id="preview-edit" className="dinput" type="text" value={editText}
                      placeholder="make it daytime, add snow, remove the car"
                      onChange={(e) => setEditText(e.target.value)}
                      onKeyDown={(e) => { if (e.key === "Enter" && !busy) editImage(result || library[0]); }} /></label>
                  <div className="drow">
                    <button className="dchip on" disabled={!!busy || !(result || library[0])} onClick={() => editImage(result || library[0])}>Apply edit</button>
                    <button className="dchip" disabled={!!busy || !(result || library[0])} onClick={() => variation(result || library[0])}>Variation</button>
                    <button className="dchip" disabled={!!busy} onClick={genAction}>Regenerate</button>
                  </div>
                  <p className="dsmall">{(result || library[0]) ? "Edits save as a new take. Original stays in your library." : "Generate a take, then edit it right here."}</p>
                </>}
                {result && itemActions(result)}
                <div className="drow">
                  <button className="dchip" disabled={!!busy || sceneIds.length < 2} onClick={stitchScene}>Stitch scene ({sceneIds.length})</button>
                  {sceneIds.length > 0 && <button className="dchip" onClick={() => setSceneIds([])}>Clear scene</button>}
                </div>
              </div>
            </div>
            <div className="vzoom" onPointerDown={(e) => e.stopPropagation()}>
              <button aria-label="Zoom in" onClick={() => zoomBtn(1.2)}>+</button>
              <span>{Math.round(cview.k * 100)}%</span>
              <button aria-label="Zoom out" onClick={() => zoomBtn(0.83)}>−</button>
              <button aria-label="Reset view" onClick={resetView}>⌂</button>
              <button aria-label="Reset node positions" onClick={() => { setNodePos(DEFAULT_POS); resetView(); }}>Reset</button>
            </div>
            <div className="vcanvashint">Drag nodes · drag background to pan · scroll or pinch to zoom</div>
          </section>
          )}
        </div>
        {tab === "generate" && editorUI}
        {(error || notice) && <div className="dashstatus">
          {error && <p className="derr">{error}</p>}
          {notice && <p className="dok">{notice}</p>}
        </div>}
        <canvas ref={canvasRef} width={W} height={H} style={{ display: "none" }} />

        {selected && (
          <div className="authback" onClick={() => setSelected(null)}>
          <div className="vdrawer deditor" onClick={(e) => e.stopPropagation()}>
            <button className="authx" aria-label="Close editor" onClick={() => setSelected(null)}>×</button>
            <p className="dashlabel">Edit {selected.type === "image" ? "image" : "video frame"}</p>
            {selected.type === "image" ? <img className="dmedia" src={selected.url} alt="Editing" /> : <video className="dmedia" src={selected.url} controls playsInline muted loop />}
            <input className="dinput" type="text" placeholder="make it daytime, add snow, remove the car" value={editText} onChange={(e) => setEditText(e.target.value)} />
            <div className="drow">
              <button className="dchip on" disabled={!!busy} onClick={() => editImage(selected)}>Apply edit</button>
              <button className="dchip" disabled={!!busy} onClick={() => variation(selected)}>Variation</button>
              <button className="dchip" disabled={!!busy} onClick={() => animateItem(selected)}>Animate</button>
              <button className="dchip" onClick={() => setSelected(null)}>Close</button>
            </div>
          </div>
          </div>
        )}

        {backstageOpen && <div className="authback" onClick={() => setBackstageOpen(false)}><div className="vdrawer" onClick={(e) => e.stopPropagation()}><button className="authx" aria-label="Close backstage" onClick={() => setBackstageOpen(false)}>×</button><h2>Backstage: engines, keys, owner</h2>

        <p className="dashlabel">Infinity stones: every free power, one engine (yours)</p>
        <div className="dsmall" style={{ marginBottom: 12 }}>🔒 Hard $0 cap on Vima itself: no card on file, free routes can never charge you. Pro brains (Astra/Opus) only run on a paid key you add yourself below.</div>
        <div className="dlimits">
          {[
            ["🧠 GPT-6.3 Astra", "Pro brain · paid key · audio/video", "https://platform.openai.com/api-keys"],
            ["🧠 Claude Opus 5.6", "Pro brain · paid key · hardest shots", "https://console.anthropic.com/settings/keys"],
            ["🧠 Gemini brain", "Free key · best understanding", "https://aistudio.google.com/apikey"],
            ["🧠 Groq brain", "Free key · Llama 70B fast", "https://console.groq.com/keys"],
            ["🎬 Wan 2.2 Lightning", "Free GPU · distilled 4-step", "https://huggingface.co/settings/tokens"],
            ["🎬 FramePack F1", "Free GPU · long motion", "https://huggingface.co/spaces/linoyts/FramePack-F1"],
            ["🎬 LTX Distilled", "Free GPU · image+text video", "https://huggingface.co/spaces/Lightricks/ltx-video-distilled"],
            ["🎬 HunyuanVideo 1.5", "Free GPU · Tencent", "https://huggingface.co/spaces/multimodalart/Hunyuan-Video-1-5"],
            ["🖼 FLUX image + Kontext edit", "Free · Pollinations + HF", "https://pollinations.ai"],
            ["🌊 Google Flow", "50 free credits/day · Veo", "https://labs.google/fx/tools/flow"],
            ["🖥️ WanGP repo", "Unlimited · Kaggle/NVIDIA", "https://github.com/deepbeepmeep/Wan2GP"],
            ["🧠 Distilled router", "Your model · on-device", "https://github.com/kumailrizvi890/vima"],
            ["🎬 PixVerse", "Free daily credits · web", "https://pixverse.ai"],
            ["🎬 Hailuo / MiniMax", "Free daily credits · web", "https://hailuoai.video"],
            ["🎬 Kling AI", "Free daily credits · web", "https://klingai.com"],
            ["🎬 Luma Dream Machine", "Free tier · web", "https://lumalabs.ai/dream-machine"],
            ["🎬 Agnes Video API", "Signup credits · OpenAI-compatible", "https://apihub.agnes-ai.com"],
            ["🎬 Alibaba Wan API", "50s free quota · 90 days", "https://www.alibabacloud.com/product/modelstudio"],
            ["🎬 Kling", "66 free credits/day · web", "https://klingai.com"],
          ].map(([nm, ds, url]) => (
            <a key={nm} className="dlimit" href={url} target="_blank" rel="noreferrer" style={{ textDecoration: "none" }}>
              <b>{nm}</b><span>{ds}</span>
            </a>
          ))}
        </div>
        {Object.keys(gateway).length > 0 && (
          <p className="dsmall" style={{ marginTop: 12 }}>
            Gateway ledger: {Object.entries(gateway).map(([id, g]) =>
              `${id} ${g.calls} calls · ~${g.quotaUsed}s quota${circuitOpen(id) ? " · circuit OPEN" : ""}`).join(" · ")}
          </p>
        )}
        <div className="dstack" style={{ marginTop: 14 }}>
          <p className="dashlabel">Video GPU quota</p>
          <input className="dinput" type="password" placeholder="Hugging Face token (huggingface.co/settings/tokens), free, browser only"
            value={hfToken} autoComplete="off" aria-label="Hugging Face token"
            onChange={(e) => { setHfToken(e.target.value); localStorage.setItem("mf-hf-token", e.target.value.trim()); setHfStatus(""); }}
            onBlur={verifyHfToken} />
          {hfStatus && <p className="dsmall">{hfStatus}</p>}
          <p className="dsmall">Free token unlocks your own ZeroGPU quota for Wan, FramePack, LTX and Hunyuan video. Paste it here, it saves in this browser only and verifies instantly.</p>
          <input className="dinput" type="password" placeholder="Gemini free API key (aistudio.google.com/apikey), browser only"
            value={geminiKey} autoComplete="off"
            onChange={(e) => { setGeminiKey(e.target.value); localStorage.setItem("mf-gemini-key", e.target.value.trim()); }} />
          <input className="dinput" type="password" placeholder="Groq free API key (console.groq.com/keys), browser only"
            value={groqKey} autoComplete="off"
            onChange={(e) => { setGroqKey(e.target.value); localStorage.setItem("mf-groq-key", e.target.value.trim()); }} />
          <input className="dinput" type="password" placeholder="Pollinations free API key (enter.pollinations.ai/keys), backend video stone"
            value={pollKey} autoComplete="off"
            onChange={(e) => { setPollKey(e.target.value); localStorage.setItem("mf-poll-key", e.target.value.trim()); }} />
          <p className="dsmall">Free brains, no card. With either key the director brain becomes a real frontier-class LLM that catches every detail of your prompt. Keys never leave this browser except to Google/Groq.</p>
          <p className="dashlabel" style={{ marginTop: 10 }}>Director brain</p>
          <div className="drow" style={{ flexWrap: "wrap", gap: 8 }}>
            {[["auto","Auto (routed)"],["astra","GPT-6.3 Astra"],["opus","Claude Opus 5.6"],["gemini","Gemini"],["groq","Groq"],["free","Free only"]].map(([id, nm]) => (
              <button key={id} className={`dchip ${brainChoice === id ? "on" : ""}`}
                onClick={() => { setBrainChoice(id); localStorage.setItem("mf-brain", id); }}>{nm}</button>
            ))}
          </div>
          <p className="dsmall">Auto routes sound/dialogue/reference shots to Astra, complex multi-shot to Opus, everything else to the free/Gemini brain. Pro brains are paid APIs, they only run with your key below, and Vima never bills you for them.</p>
          <input className="dinput" type="password" placeholder="OpenAI key for GPT-6.3 Astra (platform.openai.com/api-keys), paid, browser only"
            value={openaiKey} autoComplete="off"
            onChange={(e) => { setOpenaiKey(e.target.value); localStorage.setItem("mf-openai-key", e.target.value.trim()); }} />
          <input className="dinput" type="password" placeholder="Anthropic key for Claude Opus 5.6 (console.anthropic.com), paid, browser only"
            value={anthropicKey} autoComplete="off"
            onChange={(e) => { setAnthropicKey(e.target.value); localStorage.setItem("mf-anthropic-key", e.target.value.trim()); }} />
          <input className="dinput" type="text" placeholder="Vima-1 endpoint URL (your model, routed first when set)"
            defaultValue={typeof window !== "undefined" ? localStorage.getItem("mf-vima1-endpoint") || "" : ""}
            onChange={(e) => localStorage.setItem("mf-vima1-endpoint", e.target.value.trim())} />
          <label className="dsmall" style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={owner} onChange={(e) => { setOwner(e.target.checked); localStorage.setItem("mf-owner", e.target.checked ? "1" : "0"); }} />
            Owner mode, Kumail unlimited, hard $0, no credits ever
          </label>
          {owner && <p className="dsmall">Owner mode on: every route free, no limits applied to you.</p>}
        </div>
        
        </div></div>}
      </div>

      </>)}

      {authOpen && (
        <div className="authback" onClick={()=>setAuthOpen(false)}>
          <div className="authcard" onClick={(e)=>e.stopPropagation()}>
            <button className="authx" aria-label="Close" onClick={()=>setAuthOpen(false)}>×</button>
            <p className="vlogo"><VimaLogo /></p>
            <h2>{authMode==="in"?"Welcome back":"Create your studio"}</h2>
            <p className="small">One prompt. Every top model. We pick, you create.</p>
            <button className="vbtn authgoogle" onClick={signInGoogle}>Continue with Google</button>
            <div className="authdiv">or email</div>
            <input type="email" placeholder="Email" value={authEmail} onChange={(e)=>setAuthEmail(e.target.value)} autoComplete="email" />
            <input type="password" placeholder="Password" value={authPass} onChange={(e)=>setAuthPass(e.target.value)} autoComplete={authMode==="in"?"current-password":"new-password"} />
            <button className="vbtn dark" onClick={authEmailSubmit}>{authMode==="in"?"Sign in":"Create account"}</button>
            <button className="authswitch" onClick={()=>setAuthMode(authMode==="in"?"up":"in")}>
              {authMode==="in"?"New here? Create account":"Already have an account? Sign in"}</button>
            {authMsg && <p className="authmsg">{authMsg}</p>}
            <button className="authswitch" onClick={()=>{setAuthOpen(false);openApp("generate");}}>Enter studio without account</button>
          </div>
        </div>
      )}
      {view === "landing" && <footer className="foot">
        vima: one studio, every model, zero searching. Describe it. Vima directs.
        Share → Add to Home Screen to run it like an app. <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a>
      </footer>}
    </main>
  );
}
