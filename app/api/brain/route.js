// Director brain route. Server env brains first (lib/server-brain),
// fallback Pollinations free text brain. Server brain errors ride along
// in x-vima-brain-errors so fallback never hides a broken Gemini key.
import { serverBrain } from "../../../lib/server-brain";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req) {
  const { instruction, brain } = await req.json().catch(() => ({}));
  const only = ["gemini","groq","openrouter","pollinations"].includes(brain) ? brain : "";
  if (!instruction || instruction.length > 12000)
    return Response.json({ error: "instruction required" }, { status: 400 });
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const server = await serverBrain(instruction, ip, only);
  const errHeader = server.errors?.length
    ? encodeURIComponent(JSON.stringify(server.errors)).slice(0, 900) : "";
  if (server.text)
    return new Response(server.text, { status: 200, headers: {
      "Content-Type": "text/plain", "x-vima-brain": server.brain,
      ...(server.model ? { "x-vima-model": server.model } : {}),
      ...(errHeader ? { "x-vima-brain-errors": errHeader } : {}),
    } });
  return Response.json(
    { error: "free brain at limit, add a free Gemini or Groq key in Backstage", brainErrors: server.errors },
    { status: 429, headers: errHeader ? { "x-vima-brain-errors": errHeader } : {} }
  );
}
