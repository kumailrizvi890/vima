// Vision gate: score start-frame candidates against the reference spec.
// Gemini server key only, free tier. Returns per-candidate scores.
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req) {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) return Response.json({ error: "no vision brain configured" }, { status: 501 });
  const { images, spec, mode } = await req.json().catch(() => ({}));
  if (!Array.isArray(images) || !images.length || images.length > 4)
    return Response.json({ error: "images required" }, { status: 400 });
  const clip = mode === "clip";
  const parts = [{
    text: clip
      ? `These are frames sampled in order from one generated video clip. Judge the clip against this reference spec: ${spec || "rear three-quarter car, wheels turning, wet night reflections, handheld imperfect, zero text, photoreal real camera footage"}. ` +
        `Score dimensions 0-100: angle (rear three-quarter held), wheels (turning readable, black, not warped), realism (real footage vs CGI/AI look), transition (scale or scene change seamless if present), textFree (100 = no text watermark logo). ` +
        `Any visible text or watermark caps score at 40. Straight rear or side profile caps angle at 30. Static or stills-animated caps score at 35. ` +
        `Reply ONLY JSON {"score":n,"dims":{"angle":n,"wheels":n,"realism":n,"transition":n,"textFree":n},"text":true|false,"why":"one short line naming the biggest gap vs reference"}`
      : `Score each image 0-100 as a video start frame against this spec: ${spec || "rear three-quarter angle, black wheels, rainy windowsill at night, diecast scale model, no text, no watermark"}. ` +
        `Reject front view and pure side profile hard (max 30). Watermark or text max 40. ` +
        `Reply ONLY JSON {"scores":[n,...],"best":index,"why":"one short line"}`,
  }];
  for (const img of images) {
    const b64 = String(img).split(",").pop();
    if (!b64 || b64.length > 2_500_000) return Response.json({ error: "image too large" }, { status: 400 });
    parts.push({ inlineData: { mimeType: "image/jpeg", data: b64 } });
  }
  for (const model of ["gemini-3.8-flash", "gemini-3.5-flash-lite"]) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ parts }] }),
      });
      const d = await r.json().catch(() => ({}));
      const text = d.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
      const m = text.match(/\{[\s\S]*\}/);
      if (r.ok && m) {
        const out = JSON.parse(m[0]);
        if (Array.isArray(out.scores) || typeof out.score === "number") return Response.json({ ...out, model });
      }
    } catch {}
  }
  return Response.json({ error: "vision brain failed" }, { status: 502 });
}
