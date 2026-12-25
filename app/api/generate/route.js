// OpenRouter video generation proxy.
// The user's key arrives in a header, is forwarded once, and is never
// stored or logged. Paid models require explicit spend approval from
// the client (approvePaid) AND the cost is recomputed here server-side.
const MODELS = {
  "alibaba/happywan": { "480p": 0.05, "720p": 0.1, "1080p": 0.2 },
  "alibaba/happywan-prime": { "480p": 0.068, "720p": 0.14, "1080p": 0.28 },
  "alibaba/wan-3.0": { "480p": 0.05, "720p": 0.1, "1080p": 0.2 },
  // Listed on OpenRouter at $0 (rate-limited). Not in the current video
  // catalog, so this is an experimental free attempt, clearly labelled.
  "minimax/hailuo-3-max": { "480p": 0.05, "720p": 0.08, "1080p": 0.08 },
  "alibaba/wan-2.6:free": { "480p": 0, "720p": 0, "1080p": 0 },
};
const ORIGIN = "https://openrouter.ai";

function keyFrom(req) {
  return req.headers.get("x-openrouter-key") || process.env.OPENROUTER_API_KEY || "";
}
function json(data, status = 200) {
  return Response.json(data, { status });
}

export async function POST(req) {
  const key = keyFrom(req);
  if (!key) return json({ error: "Add your OpenRouter key in AI settings first. Free local mode needs no key." }, 401);
  let body;
  try { body = await req.json(); } catch { return json({ error: "Bad request body" }, 400); }
  const { model, prompt, imageDataUrl, duration, resolution, aspectRatio, approvePaid } = body || {};
  const rates = MODELS[model];
  if (!rates) return json({ error: "Model not allowed in this app" }, 400);
  if (!prompt || typeof prompt !== "string" || prompt.length > 2000)
    return json({ error: "Prompt required (max 2000 chars)" }, 400);
  const dur = Math.min(15, Math.max(model.startsWith("minimax/") ? 5 : 2, Number(duration) || 5));
  const res = ["480p", "720p", "1080p"].includes(resolution) ? resolution : "480p";
  const aspect = ["9:16", "16:9", "1:1", "4:3", "3:4", "21:9"].includes(aspectRatio) ? aspectRatio : "9:16";
  const cost = +(rates[res] * dur).toFixed(4);
  if (cost > 0 && approvePaid !== true)
    return json({ error: `This run costs about $${cost.toFixed(2)}. Tick the spend approval to continue.`, cost }, 402);
  if (imageDataUrl && (typeof imageDataUrl !== "string" || !imageDataUrl.startsWith("data:image/") || imageDataUrl.length > 6_000_000))
    return json({ error: "Image too large. Use a photo under ~4MB." }, 400);

  const sendRes = model === "minimax/hailuo-3-max" ? (res === "480p" ? "480p" : "768p") : res;
  const payload = { model, prompt, duration: dur, resolution: sendRes, aspect_ratio: aspect };
  if (imageDataUrl) {
    payload.frame_images = [{ type: "image_url", image_url: { url: imageDataUrl }, frame_type: "first_frame" }];
  }
  const r = await fetch(`${ORIGIN}/api/v1/videos`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return json({ error: data?.error?.message || data?.error || `OpenRouter ${r.status}`, cost }, r.status);
  return json({ id: data.id, status: data.status, pollingUrl: data.polling_url, cost });
}

export async function GET(req) {
  const key = keyFrom(req);
  if (!key) return json({ error: "Missing OpenRouter key" }, 401);
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") || "";
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return json({ error: "Bad job id" }, 400);
  const download = searchParams.get("download") === "1";
  const url = download
    ? `${ORIGIN}/api/v1/videos/${id}/content?index=0`
    : `${ORIGIN}/api/v1/videos/${id}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${key}` } });
  if (download) {
    if (!r.ok) return json({ error: `Download failed (${r.status})` }, r.status);
    return new Response(r.body, {
      headers: { "Content-Type": r.headers.get("content-type") || "video/mp4" },
    });
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return json({ error: data?.error?.message || data?.error || `OpenRouter ${r.status}` }, r.status);
  return json({
    status: data.status,
    error: data.error || null,
    usage: data.usage || null,
    ready: data.status === "completed",
  });
}
