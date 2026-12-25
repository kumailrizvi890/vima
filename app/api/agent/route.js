// Vima Agent planning route. Server-side brains only (lib/server-brain).
// Failures return sanitized brainErrors so the UI can show why a
// configured brain did not answer instead of silently falling back.
import { serverBrain, configuredBrains, brainStatus, verifiedBrains } from "../../../lib/server-brain";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  const status = await brainStatus();
  const brains = status.filter((b) => b.id !== "local").map((b) => b.id);
  return Response.json({ serverBrain: brains.length > 0, brains, status, chain: "Gemini > Groq > Pollinations > local", quota: "per user daily cap, zero cost owner" });
}

export async function POST(req) {
  const { instruction, brain } = await req.json().catch(() => ({}));
  const only = ["gemini","groq","pollinations"].includes(brain) ? brain : "";
  if (!instruction || instruction.length > 12000)
    return Response.json({ error: "instruction required" }, { status: 400 });
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  const out = await serverBrain(instruction, ip, only);
  if (out.text)
    return Response.json({ text: out.text, brain: out.brain, model: out.model || null, brainErrors: out.errors });
  return Response.json(
    { error: configuredBrains().length ? "server brains failed" : "no server brain configured", brainErrors: out.errors },
    { status: configuredBrains().length ? 502 : 501 }
  );
}
