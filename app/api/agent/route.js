// Vima Agent planning route. Server-side brains only (lib/server-brain).
// Failures return sanitized brainErrors so the UI can show why a
// configured brain did not answer instead of silently falling back.
import { serverBrain, configuredBrains } from "../../../lib/server-brain";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  const brains = configuredBrains();
  return Response.json({ serverBrain: brains.length > 0, brains });
}

export async function POST(req) {
  const { instruction } = await req.json().catch(() => ({}));
  if (!instruction || instruction.length > 12000)
    return Response.json({ error: "instruction required" }, { status: 400 });
  const out = await serverBrain(instruction);
  if (out.text)
    return Response.json({ text: out.text, brain: out.brain, model: out.model || null, brainErrors: out.errors });
  return Response.json(
    { error: configuredBrains().length ? "server brains failed" : "no server brain configured", brainErrors: out.errors },
    { status: configuredBrains().length ? 502 : 501 }
  );
}
