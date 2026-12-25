// Director brain route. Server env keys first (ANTHROPIC_API_KEY,
// OPENAI_API_KEY, GEMINI_API_KEY, GROQ_API_KEY), never exposed to client.
// Fallback: Pollinations free text brain (model=openai verified live
// 2026-12-25; openai-fast hit its daily network limit that day).
export const runtime = "nodejs";
export const maxDuration = 60;
async function serverBrain(instruction) {
  if (process.env.ANTHROPIC_API_KEY) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: process.env.VIMA_CLAUDE_MODEL || "claude-opus-5-6", max_tokens: 2500, messages: [{ role: "user", content: instruction }] }),
      });
      const d = await r.json();
      const text = (d.content || []).map((c) => c.text || "").join("");
      if (r.ok && text) return { text, brain: "claude-server" };
    } catch {}
  }
  if (process.env.OPENAI_API_KEY) {
    try {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({ model: process.env.VIMA_OPENAI_MODEL || "gpt-6.3-astra", messages: [{ role: "user", content: instruction }] }),
      });
      const d = await r.json();
      const text = d.choices?.[0]?.message?.content || "";
      if (r.ok && text) return { text, brain: "astra-server" };
    } catch {}
  }
  if (process.env.GEMINI_API_KEY) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${process.env.GEMINI_API_KEY}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ parts: [{ text: instruction }] }] }),
      });
      const d = await r.json();
      const text = d.candidates?.[0]?.content?.parts?.[0]?.text || "";
      if (r.ok && text) return { text, brain: "gemini-server" };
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
      if (r.ok && text) return { text, brain: "groq-server" };
    } catch {}
  }
  return null;
}
export async function POST(req) {
  const { instruction } = await req.json().catch(() => ({}));
  if (!instruction || instruction.length > 12000)
    return Response.json({ error: "instruction required" }, { status: 400 });
  const server = await serverBrain(instruction);
  if (server) return new Response(server.text, { status: 200, headers: { "Content-Type": "text/plain", "x-vima-brain": server.brain } });
  for (const model of ["openai", "openai-fast"]) {
    try {
      const r = await fetch(`https://text.pollinations.ai/${encodeURIComponent(instruction)}?model=${model}`);
      const body = await r.text();
      if (r.ok && body && !body.includes("Free limit")) {
        return new Response(body, { status: 200, headers: { "Content-Type": "text/plain", "x-vima-brain": `pollinations-${model}` } });
      }
    } catch {}
  }
  return Response.json({ error: "free brain at limit, add a free Gemini or Groq key in Backstage" }, { status: 429 });
}
