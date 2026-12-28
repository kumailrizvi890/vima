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
  const plateCheck = mode === "platecheck"; // zoomed rear-bumper crop of the gate winner
  const parts = [{
    text: plateCheck
      ? `This is a zoomed crop of a car rear bumper and taillights. Look closely at the center of the bumper. ` +
        `Flag plate=true if there is any license plate, plate rectangle, plate frame, or letter-like gibberish marks anywhere, even blurry or partial. ` +
        `Flag text=true for any letters, numbers, logo, badge text, or watermark. A smooth unmarked bumper with no plate at all is the only pass. When unsure, flag true. ` +
        `Reply ONLY JSON {"plate":true|false,"text":true|false,"why":"one short line"}`
      : clip
      ? `These are frames sampled in order from one generated video clip. Judge the clip against this reference spec: ${spec || "rear three-quarter car, wheels turning, wet night reflections, handheld imperfect, zero text, photoreal real camera footage"}. ` +
        `Compare wheel spoke positions frame to frame: identical spokes means stationary, wheels max 20. Score dimensions 0-100: angle (rear three-quarter held), wheels (turning readable, black, not warped, stationary car max 20), realism (real footage vs CGI/AI look, studio CGI max 45), transition (scale or scene change seamless if present), identity (same exact car, color, wheels, body parts every frame, nothing appears or morphs), environment (scene matches spec, wet night street or rainy windowsill, never studio or daylight unless spec says so), camera (imperfect handheld phone, never smooth orbit or gimbal glide), textFree (100 = no text watermark logo, gibberish license plate letters count as text). ` +
        `Any visible text, watermark, or gibberish plate letters caps score at 40 and text=true. Straight rear or side profile caps angle at 30: rear three-quarter needs both taillights plus rear bumper face plus one side visible, one taillight only is a side view. Static or stills-animated caps score at 35. A wing, spoiler, badge, or body part appearing or morphing caps identity at 25 and score at 40. Color change caps identity at 30. Studio, showroom, or bright daylight when spec is wet night caps environment at 20 and score at 40. Smooth orbit or gimbal glide caps camera at 25. ` +
        `Reply ONLY JSON {"score":n,"dims":{"angle":n,"wheels":n,"realism":n,"transition":n,"identity":n,"environment":n,"camera":n,"textFree":n},"text":true|false,"why":"one short line naming the biggest gap vs reference"}`
      : `Score each image 0-100 as a video start frame against this spec: ${spec || "rear three-quarter angle, black wheels, rainy windowsill at night, diecast scale model, no text, no watermark"}. ` +
        `Reject front view and side profile hard (max 30). Rear three-quarter means BOTH taillights and the rear bumper face are visible AND one side of the car shows; if only one taillight is visible or the side profile dominates the frame it is a side view, max 30, even if the rear corner shows. Watermark, text, any license plate or plate rectangle or gibberish plate letters max 40: the rear bumper must be smooth with no plate at all, a blank plate still fails. Silver or light grey paint when the spec says dark or charcoal max 45. Studio or daylight background when spec is rainy night max 35. Car cut off by a frame edge max 45. Car small in frame with the top half empty max 55. Count the glowing red taillight shapes out loud in your head: rear three-quarter needs exactly two separate taillights; one visible taillight is a side view max 30 no matter how good it looks. Camera high above the car looking down so the roof dominates and wheels are barely visible is a top-down view max 35: the reference camera sits low near sill height. Any rear wing, spoiler fin, or raised spoiler blade max 40. Wheels with red, silver, or chrome rims or trim when spec says black wheels max 45. No visible windowsill or window glass when spec says rainy windowsill max 35, wet pavement alone does not count. Scene too dark to read sill, rain glass, and city lights max 40. More than one car in frame, a second car behind or above, or a row of cars max 30: exactly one diecast car. ` +
        `Also flag per image: text (any text watermark logo or gibberish plate letters), plate (any plate, plate rectangle or frame on the bumper, even blank or blurry), wrongColor (paint reads silver, grey, or metallic light on the body panels even in shadow when spec says dark or charcoal; only near-black paint passes, a grey-looking car at night is still wrongColor), badAngle (front view, side profile, straight rear, or only one taillight visible), badScene (studio showroom or daylight when spec is rainy night, OR no windowsill and no window glass visible when spec says rainy windowsill: wet ground or wet street alone is badScene), cropped (any part of the car cut off by or touching a frame edge, including nose or tail running out of frame), weakComposition (car occupies under a third of frame height or top half of frame is empty), highAngle (camera far above car, roof dominates, top-down or steep overhead view, wheels barely visible), wing (any rear wing, spoiler fin, or raised spoiler blade on the trunk), wrongWheels (rims or trim read red, silver, or chrome instead of gloss black), duplicateCar (more than one car visible anywhere in frame, second car behind, above, reflected as a full car, or a row of cars), tooDark (scene so dark the windowsill, rain glass, and city lights are not readable, or the black car merges into a black background with only taillights readable). Reply ONLY JSON {"scores":[n,...],"text":[bool,...],"plate":[bool,...],"wrongColor":[bool,...],"badAngle":[bool,...],"badScene":[bool,...],"cropped":[bool,...],"weakComposition":[bool,...],"highAngle":[bool,...],"wing":[bool,...],"wrongWheels":[bool,...],"duplicateCar":[bool,...],"tooDark":[bool,...],"best":index,"why":"one short line"}`,
  }];
  for (const img of images) {
    const b64 = String(img).split(",").pop();
    if (!b64 || b64.length > 2_500_000) return Response.json({ error: "image too large" }, { status: 400 });
    parts.push({ inlineData: { mimeType: "image/jpeg", data: b64 } });
  }
  for (const model of ["gemini-3.5-flash-lite", "gemini-3.8-flash"]) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST", signal: AbortSignal.timeout(22000),
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ parts }] }),
      });
      const d = await r.json().catch(() => ({}));
      const text = d.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
      const m = text.match(/\{[\s\S]*\}/);
      if (r.ok && m) {
        const out = JSON.parse(m[0]);
        // Fail closed: a missing text flag reads as text present, never clean.
        if (plateCheck && typeof out.plate === "boolean")
          return Response.json({ ...out, text: typeof out.text === "boolean" ? out.text : true, model });
        if (Array.isArray(out.scores) || typeof out.score === "number") {
          if (clip && typeof out.score === "number") { // deterministic caps, lite model cannot pass morph/studio/static/text
            const d = out.dims || {}; let cap = 100;
            if (out.text || (d.textFree ?? 100) < 70) cap = Math.min(cap, 40);
            if ((d.identity ?? 100) <= 30) cap = Math.min(cap, 40);
            if ((d.environment ?? 100) <= 25) cap = Math.min(cap, 40);
            if ((d.camera ?? 100) <= 25) cap = Math.min(cap, 45);
            if ((d.wheels ?? 100) <= 20) cap = Math.min(cap, 35);
            if ((d.angle ?? 100) <= 30) cap = Math.min(cap, 45);
            out.score = Math.min(out.score, cap);
          }
          if (!clip && Array.isArray(out.scores)) { // deterministic gate caps, lite model over-scored gibberish plate at 75
            out.scores = out.scores.map((sc, i) => Math.min(sc,
              out.text?.[i] || out.plate?.[i] ? 40 : 100, out.wrongColor?.[i] ? 45 : 100,
              out.badAngle?.[i] ? 30 : 100, out.badScene?.[i] ? 35 : 100,
              out.cropped?.[i] ? 45 : 100, out.weakComposition?.[i] ? 55 : 100,
              out.highAngle?.[i] ? 35 : 100, out.wing?.[i] ? 40 : 100, out.wrongWheels?.[i] ? 45 : 100, out.duplicateCar?.[i] ? 30 : 100, out.tooDark?.[i] ? 40 : 100));
            out.best = out.scores.indexOf(Math.max(...out.scores));
          }
          return Response.json({ ...out, model });
        }
      }
    } catch {}
  }
  return Response.json({ error: "vision brain failed" }, { status: 502 });
}
