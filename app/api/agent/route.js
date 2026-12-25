// Vima Agent planning route. Server-side brains only: keys come from env
// (ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY) and never reach the
// client. With no env key this returns 501 and the app falls back to the
// user's browser keys, then the free brain, then the local Seattle planner.
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  return Response.json({
    serverBrain: Boolean(process.env.ANTHROPIC_API_KEY || process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY),
    brains: [
      process.env.ANTHROPIC_API_KEY ? "claude" : null,
      process.env.OPENAI_API_KEY ? "openai" : null,
      process.env.GEMINI_API_KEY ? "gemini" : null,
      process.env.GROQ_API_KEY ? "groq" : null,
    ].filter(Boolean),
  });
}

export async function POST(req) {
  const { instruction } = await req.json().catch(() => ({}));
  if (!instruction || instruction.length > 12000)
    return Response.json({ error: "instruction required" }, { status: 400 });

  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": process.env.ANTHROPIC_API_KEY,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model: process.env.VIMA_CLAUDE_MODEL || "claude-opus-5-6",
          max_tokens: 2500,
          messages: [{ role: "user", content: instruction }],
        }),
      });
      const d = await r.json();
      const text = (d.content || []).map((c) => c.text || "").join("");
      if (r.ok && text) return Response.json({ text, brain: "claude-server" });
    } catch {}
  }
  if (process.env.OPENAI_API_KEY) {
    try {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({
          model: process.env.VIMA_OPENAI_MODEL || "gpt-6.3-astra",
          messages: [{ role: "user", content: instruction }],
        }),
      });
      const d = await r.json();
      const text = d.choices?.[0]?.message?.content || "";
      if (r.ok && text) return Response.json({ text, brain: "astra-server" });
    } catch {}
  }
  if (process.env.GEMINI_API_KEY) {
    try {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contents: [{ parts: [{ text: instruction }] }] }),
        }
      );
      const d = await r.json();
      const text = d.candidates?.[0]?.content?.parts?.[0]?.text || "";
      if (r.ok && text) return Response.json({ text, brain: "gemini-server" });
    } catch {}
  }
  if (process.env.GROQ_API_KEY) {
    try {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        body: JSON.stringify({ model: "llama-3.3-70b-versatile", messages: [{ role: "user", content: instruction }] }),
      });
      const d = await r.json();
      const text = d.choices?.[0]?.message?.content || "";
      if (r.ok && text) return Response.json({ text, brain: "groq-server" });
    } catch {}
  }
  return Response.json({ error: "no server brain configured" }, { status: 501 });
}
