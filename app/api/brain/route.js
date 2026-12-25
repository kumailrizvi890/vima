export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req) {
  const { instruction } = await req.json().catch(() => ({}));
  if (!instruction || instruction.length > 6000)
    return Response.json({ error: "instruction required" }, { status: 400 });
  const r = await fetch(`https://text.pollinations.ai/${encodeURIComponent(instruction)}?model=openai-fast`);
  const body = await r.text();
  return new Response(body, { status: r.ok ? 200 : 429, headers: { "Content-Type": "text/plain" } });
}
