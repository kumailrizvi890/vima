// Optional Supabase library sync. Server-only service key; when the env
// vars are absent the app keeps its library in the phone's IndexedDB.
function configured() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}
function headers() {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey: k, Authorization: `Bearer ${k}`, "Content-Type": "application/json" };
}

export async function GET() {
  if (!configured()) return Response.json({ mode: "local", items: [] });
  const r = await fetch(
    `${process.env.SUPABASE_URL}/rest/v1/generations?select=*&order=created_at.desc&limit=50`,
    { headers: headers() }
  );
  if (!r.ok) return Response.json({ mode: "supabase", error: `Supabase ${r.status}`, items: [] }, 502);
  return Response.json({ mode: "supabase", items: await r.json() });
}

export async function POST(req) {
  if (!configured()) return Response.json({ mode: "local", saved: false });
  const b = await req.json().catch(() => ({}));
  const row = {
    prompt: String(b.prompt || "").slice(0, 2000),
    preset: String(b.preset || "").slice(0, 80),
    model: String(b.model || "local").slice(0, 80),
    mode: b.mode === "ai" ? "ai" : "free",
    aspect_ratio: String(b.aspectRatio || "9:16").slice(0, 10),
    duration_seconds: Math.min(60, Math.max(1, Number(b.duration) || 5)),
  };
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/generations`, {
    method: "POST",
    headers: { ...headers(), Prefer: "return=representation" },
    body: JSON.stringify(row),
  });
  if (!r.ok) return Response.json({ mode: "supabase", saved: false, error: `Supabase ${r.status}` }, 502);
  return Response.json({ mode: "supabase", saved: true, item: (await r.json())[0] });
}
