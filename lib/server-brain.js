// Shared server brain chain. Keys from env only, never sent to client.
// Errors are collected and surfaced (sanitized) so a configured brain that
// fails is visible instead of silently falling back.
const clean = (s) => String(s || "").replace(/key=[^&\s"]+/gi, "key=REDACTED").slice(0, 300);

async function call(name, fn, errors) {
  try {
    const out = await fn();
    if (out?.text) return out;
    errors.push({ brain: name, error: clean(out?.error || "empty response") });
  } catch (e) {
    errors.push({ brain: name, error: clean(e.message) });
  }
  return null;
}

async function gemini(instruction, errors) {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) return null;
  const models = [...new Set([
    process.env.VIMA_GEMINI_MODEL, "gemini-2.5-flash", "gemini-2.0-flash", "gemini-2.5-flash-lite",
  ].filter(Boolean))];
  for (const model of models) {
    const out = await call(`gemini:${model}`, async () => {
      // AQ style keys from AI Studio need the x-goog-api-key header;
      // the old ?key= query auth only works for legacy AIza keys.
      const generationConfig = { maxOutputTokens: 2500, temperature: 0.7 };
      if (model.startsWith("gemini-2.5")) generationConfig.thinkingConfig = { thinkingBudget: 0 };
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-goog-api-key": key },
          body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: instruction }] }], generationConfig }),
        }
      );
      const d = await r.json().catch(() => ({}));
      const text = (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
      if (r.ok && text) return { text, brain: "gemini-server", model };
      const why = d.error?.message || d.promptFeedback?.blockReason ||
        d.candidates?.[0]?.finishReason || `HTTP ${r.status}`;
      console.error(`[vima brain] gemini ${model} failed ${r.status}: ${clean(why)}`);
      return { error: `${r.status} ${why}` };
    }, errors);
    if (out) return out;
    // Auth or permission errors will not heal by switching model.
    if (errors.some((e) => /^40[13] /.test(e.error))) break;
  }
  return null;
}

export async function serverBrain(instruction) {
  const errors = [];
  if (process.env.ANTHROPIC_API_KEY) {
    const out = await call("claude", async () => {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: process.env.VIMA_CLAUDE_MODEL || "claude-opus-5-6", max_tokens: 2500, messages: [{ role: "user", content: instruction }] }),
      });
      const d = await r.json().catch(() => ({}));
      const text = (d.content || []).map((c) => c.text || "").join("");
      if (r.ok && text) return { text, brain: "claude-server" };
      console.error(`[vima brain] claude failed ${r.status}: ${clean(d.error?.message)}`);
      return { error: `${r.status} ${d.error?.message || "empty"}` };
    }, errors);
    if (out) return { ...out, errors };
  }
  if (process.env.OPENAI_API_KEY) {
    const out = await call("astra", async () => {
      const r = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
        body: JSON.stringify({ model: process.env.VIMA_OPENAI_MODEL || "gpt-6.3-astra", messages: [{ role: "user", content: instruction }] }),
      });
      const d = await r.json().catch(() => ({}));
      const text = d.choices?.[0]?.message?.content || "";
      if (r.ok && text) return { text, brain: "astra-server" };
      console.error(`[vima brain] astra failed ${r.status}: ${clean(d.error?.message)}`);
      return { error: `${r.status} ${d.error?.message || "empty"}` };
    }, errors);
    if (out) return { ...out, errors };
  }
  const g = await gemini(instruction, errors);
  if (g) return { ...g, errors };
  if (process.env.GROQ_API_KEY) {
    const out = await call("groq", async () => {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GROQ_API_KEY}` },
        body: JSON.stringify({ model: "llama-3.3-70b-versatile", messages: [{ role: "user", content: instruction }] }),
      });
      const d = await r.json().catch(() => ({}));
      const text = d.choices?.[0]?.message?.content || "";
      if (r.ok && text) return { text, brain: "groq-server" };
      console.error(`[vima brain] groq failed ${r.status}: ${clean(d.error?.message)}`);
      return { error: `${r.status} ${d.error?.message || "empty"}` };
    }, errors);
    if (out) return { ...out, errors };
  }
  return { text: "", brain: "", errors };
}

export function configuredBrains() {
  return [
    process.env.ANTHROPIC_API_KEY ? "claude" : null,
    process.env.OPENAI_API_KEY ? "openai" : null,
    process.env.GEMINI_API_KEY ? "gemini" : null,
    process.env.GROQ_API_KEY ? "groq" : null,
  ].filter(Boolean);
}
