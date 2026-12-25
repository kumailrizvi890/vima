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

function makeScene(W, H, prompt, ideaMode) {
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const x = c.getContext("2d");
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#1b2a4a"); g.addColorStop(0.55, "#7a2e4d"); g.addColorStop(0.8, "#e8763a"); g.addColorStop(1, "#14100e");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // sun + glow
  const sx = W * 0.68, sy = H * 0.34;
  const rg = x.createRadialGradient(sx, sy, 10, sx, sy, W * 0.55);
  rg.addColorStop(0, "rgba(255,190,110,.95)"); rg.addColorStop(0.25, "rgba(255,130,80,.45)"); rg.addColorStop(1, "rgba(255,120,80,0)");
  x.fillStyle = rg; x.fillRect(0, 0, W, H);
  x.fillStyle = "#ffd9a0"; x.beginPath(); x.arc(sx, sy, W * 0.075, 0, 7); x.fill();
  // rain / stars
  x.fillStyle = "rgba(255,255,255,.75)";
  let seed = 42; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 160; i++) { x.globalAlpha = rnd() * 0.8; x.fillRect(rnd() * W, rnd() * H * 0.55, 2, 2); }
  x.globalAlpha = 1;
  // skyline layers
  const skyline = (base, hMax, color, s) => {
    x.fillStyle = color; let px = -20;
    while (px < W + 20) { const bw = 40 + rnd() * 90, bh = hMax * (0.35 + rnd() * 0.85); x.fillRect(px, base - bh, bw, bh);
      x.fillStyle = "rgba(255,205,120,.9)";
      for (let wy = base - bh + 14; wy < base - 16; wy += 22) for (let wx = px + 8; wx < px + bw - 10; wx += 18) if (rnd() > 0.55) x.fillRect(wx, wy, 7, 10);
      x.fillStyle = color; px += bw + 6 + rnd() * 26; }
  };
  skyline(H * 0.86, H * 0.34, "#241c2e", 1);
  // Space Needle-ish tower
  x.strokeStyle = "#120e18"; x.lineWidth = W * 0.016;
  x.beginPath(); x.moveTo(W * 0.3, H * 0.88); x.lineTo(W * 0.36, H * 0.42); x.moveTo(W * 0.42, H * 0.88); x.lineTo(W * 0.36, H * 0.42); x.stroke();
  x.fillStyle = "#120e18"; x.beginPath(); x.ellipse(W * 0.36, H * 0.4, W * 0.11, H * 0.022, 0, 0, 7); x.fill();
  x.fillRect(W * 0.355, H * 0.27, W * 0.01, H * 0.13);
  skyline(H * 1.0, H * 0.26, "#0c0a10", 2);
  // wet street reflection
  const wg = x.createLinearGradient(0, H * 0.86, 0, H);
  wg.addColorStop(0, "rgba(232,118,58,.35)"); wg.addColorStop(1, "rgba(0,0,0,.1)");
  x.fillStyle = wg; x.fillRect(0, H * 0.86, W, H * 0.14);
  if (ideaMode && prompt.trim()) {
    x.textAlign = "center"; x.fillStyle = "#fff";
    x.shadowColor = "rgba(0,0,0,.6)"; x.shadowBlur = 24;
    const words = prompt.trim().toUpperCase().split(/\s+/).slice(0, 8);
    const lines = []; let line = "";
    for (const w of words) { if ((line + " " + w).trim().length > 14) { lines.push(line.trim()); line = w; } else line += " " + w; }
    if (line.trim()) lines.push(line.trim());
    x.font = `900 ${Math.round(W * 0.105)}px -apple-system, sans-serif`;
    lines.slice(0, 4).forEach((l, i) => x.fillText(l, W / 2, H * 0.16 + i * W * 0.12));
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
  const [prompt, setPrompt] = useState("Rainy Seattle at dusk, cinematic, neon reflections on wet pavement");
  const [preset, setPreset] = useState("dolly-in");
  const [aspect, setAspect] = useState("9:16");
  const [duration, setDuration] = useState(5);
  const [intensity, setIntensity] = useState(1);
  const [mode, setMode] = useState("free");
  const [sourceKind, setSourceKind] = useState("sample"); // sample | photo | idea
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
    if (sourceKind !== "photo") sourceRef.current = makeScene(W, H, prompt, sourceKind === "idea");
  }, [sourceKind, aspect, prompt, W, H]);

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
    if (!src) { setError("Add a photo first, or use the sample scene."); setBusy(""); return; }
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
              <button className={`chip ${sourceKind === "sample" ? "on" : ""}`} onClick={() => setSourceKind("sample")}>Sample scene</button>
              <label className={`chip ${sourceKind === "photo" ? "on" : ""}`} style={{ cursor: "pointer" }}>
                📷 Upload photo
                <input type="file" accept="image/*" hidden onChange={onPhoto} />
              </label>
              <button className={`chip ${sourceKind === "idea" ? "on" : ""}`} onClick={() => setSourceKind("idea")}>💡 Idea only</button>
            </div>
            <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe the shot… e.g. slow push-in on a rainy Seattle street, neon reflections" />
            <p className="small">Free mode animates your photo/scene with a real camera move and burns in the caption. AI mode sends this prompt (+ photo) to HappyWan.</p>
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
            </div>
            {mode === "free" ? (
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
        <button className="gen" disabled={!!busy} onClick={mode === "free" ? generateFree : generateAI}>
          {busy || (mode === "free" ? `Generate free video · ${duration}s` : `Generate with AI · ${cost > 0 ? "$" + cost.toFixed(2) : "free try"}`)}
        </button>
      </div></div>
    </main>
  );
}
