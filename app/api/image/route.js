export const runtime = "nodejs";
export const maxDuration = 60;
const SIZES = { "9:16": [512, 704], "16:9": [704, 512], "1:1": [640, 640] };
export async function GET(req) {
  const u = new URL(req.url);
  const prompt = (u.searchParams.get("prompt") || "").slice(0, 500);
  const aspect = u.searchParams.get("aspect") || "9:16";
  const seed = u.searchParams.get("seed") || "1";
  if (!prompt) return Response.json({ error: "prompt required" }, { status: 400 });
  const [w, h] = SIZES[aspect] || SIZES["9:16"];
  const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt + ", cinematic, photorealistic, detailed")}?width=${w}&height=${h}&seed=${seed}&model=flux&nologo=true`;
  const r = await fetch(url);
  const ct = r.headers.get("content-type") || "";
  if (!r.ok || !ct.includes("image")) {
    let msg = "free image queue busy";
    try { msg = (await r.json())?.error?.message || msg; } catch {}
    return Response.json({ error: msg }, { status: 429 });
  }
  return new Response(await r.arrayBuffer(), { headers: { "Content-Type": ct, "Cache-Control": "no-store" } });
}
