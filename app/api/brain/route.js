// Director brain route. Server env brains first (lib/server-brain),
// fallback Pollinations free text brain. Server brain errors ride along
// in x-vima-brain-errors so fallback never hides a broken Gemini key.
import { serverBrain } from "../../../lib/server-brain";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req) {
  const { instruction } = await req.json().catch(() => ({}));
  if (!instruction || instruction.length > 12000)
    return Response.json({ error: "instruction required" }, { status: 400 });
  const server = await serverBrain(instruction);
  const errHeader = server.errors?.length
    ? encodeURIComponent(JSON.stringify(server.errors)).slice(0, 900) : "";
  if (server.text)
    return new Response(server.text, { status: 200, headers: {
      "Content-Type": "text/plain", "x-vima-brain": server.brain,
      ...(server.model ? { "x-vima-model": server.model } : {}),
      ...(errHeader ? { "x-vima-brain-errors": errHeader } : {}),
    } });
  for (const model of ["openai", "openai-fast"]) {
    try {
      const r = await fetch(`https://text.pollinations.ai/${encodeURIComponent(instruction)}?model=${model}`);
      const body = await r.text();
      if (r.ok && body && !body.includes("Free limit")) {
        return new Response(body, { status: 200, headers: {
          "Content-Type": "text/plain", "x-vima-brain": `pollinations-${model}`,
          ...(errHeader ? { "x-vima-brain-errors": errHeader } : {}),
        } });
      }
    } catch {}
  }
  return Response.json(
    { error: "free brain at limit, add a free Gemini or Groq key in Backstage", brainErrors: server.errors },
    { status: 429, headers: errHeader ? { "x-vima-brain-errors": errHeader } : {} }
  );
}
