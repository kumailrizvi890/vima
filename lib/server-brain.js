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
    process.env.VIMA_GEMINI_MODEL, "gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-2.5-flash",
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


// Quota guard: hard zero cost for the owner. Free brains only by default.
// Paid brains (Claude/Astra env keys) run ONLY if VIMA_ALLOW_PAID_BRAINS=1.
// Per-IP and global daily caps stop abuse burning free quotas. In-memory
// per instance, resets on redeploy or UTC day change.
const quota = { day: "", global: 0, byIp: new Map() };
function quotaCheck(ip) {
  const day = new Date().toISOString().slice(0, 10);
  if (quota.day !== day) { quota.day = day; quota.global = 0; quota.byIp.clear(); }
  const perIpCap = Number(process.env.VIMA_BRAIN_PER_IP_DAILY || 60);
  const globalCap = Number(process.env.VIMA_BRAIN_GLOBAL_DAILY || 2000);
  const used = quota.byIp.get(ip || "unknown") || 0;
  if (used >= perIpCap) return `daily brain cap reached for this user (${perIpCap}/day, resets UTC midnight)`;
  if (quota.global >= globalCap) return `daily brain cap reached for vima (${globalCap}/day, resets UTC midnight)`;
  quota.byIp.set(ip || "unknown", used + 1); quota.global += 1;
  return "";
}

async function groq(instruction, errors) {
  const key = (process.env.GROQ_API_KEY || "").trim();
  if (!key) return null;
  for (const model of ["openai/gpt-oss-120b", "openai/gpt-oss-20b"]) {
    const out = await call(`groq:${model}`, async () => {
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify({ model, messages: [{ role: "user", content: instruction }] }),
        signal: AbortSignal.timeout(30000),
      });
      const d = await r.json().catch(() => ({}));
      const text = d.choices?.[0]?.message?.content || "";
      if (r.ok && text) return { text, brain: "groq-server", model };
      console.error(`[vima brain] groq failed ${r.status}: ${clean(d.error?.message)}`);
      return { error: `${r.status} ${d.error?.message || "empty"}` };
    }, errors);
    if (out) return out;
  }
  return null;
}

async function pollinations(instruction, errors) {
  for (const model of ["openai", "openai-fast"]) {
    const out = await call(`pollinations:${model}`, async () => {
      const r = await fetch(`https://text.pollinations.ai/${encodeURIComponent(instruction)}?model=${model}`);
      const body = await r.text();
      if (r.ok && body && !body.includes("Free limit")) return { text: body, brain: `pollinations-${model}` };
      return { error: `${r.status} free limit or empty` };
    }, errors);
    if (out) return out;
  }
  return null;
}

// Chain order, zero cost first: Gemini > Groq > Pollinations free >
// local playbook (client). OpenRouter is BYOK in the browser only. Paid Claude/Astra only
// behind explicit VIMA_ALLOW_PAID_BRAINS=1, never silent.
export async function serverBrain(instruction, ip = "", only = "") {
  const errors = [];
  const capped = quotaCheck(ip);
  if (capped) return { text: "", brain: "", errors: [{ brain: "quota", error: capped }], capped: true };
  const want = (id) => !only || only === id;
  if (want("gemini")) {
    const g = await gemini(instruction, errors);
    if (g) return { ...g, errors };
    if (only) return { text: "", brain: "", errors };
  }
  if (want("groq")) {
    const gr = await groq(instruction, errors);
    if (gr) return { ...gr, errors };
  }
  if (only === "groq") return { text: "", brain: "", errors };
  if (want("pollinations")) {
    const poll = await pollinations(instruction, errors);
    if (poll) return { ...poll, errors };
    if (only) return { text: "", brain: "", errors };
  }
  if (process.env.VIMA_ALLOW_PAID_BRAINS === "1" && process.env.ANTHROPIC_API_KEY) {
    const out = await call("claude", async () => {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
        body: JSON.stringify({ model: process.env.VIMA_CLAUDE_MODEL || "claude-opus-5-6", max_tokens: 2500, messages: [{ role: "user", content: instruction }] }),
      });
      const d = await r.json().catch(() => ({}));
      const text = (d.content || []).map((c) => c.text || "").join("");
      if (r.ok && text) return { text, brain: "claude-server" };
      return { error: `${r.status} ${d.error?.message || "empty"}` };
    }, errors);
    if (out) return { ...out, errors };
  }
  return { text: "", brain: "", errors };
}

export function configuredBrains() {
  return [
    process.env.GEMINI_API_KEY ? "gemini" : null,
    process.env.GROQ_API_KEY ? "groq" : null,
    "pollinations",
  ].filter(Boolean);
}

// Verified status: probe each server brain with a tiny request, cache
// 5 minutes, and only report brains that actually answer. Local always
// answers on device. OpenRouter is BYOK in the browser, never server.
let probeCache = { at: 0, value: null };
export async function verifiedBrains() {
  if (probeCache.value && Date.now() - probeCache.at < 5 * 60 * 1000) return probeCache.value;
  const probe = "Reply with exactly: OK";
  const checks = [
    ["gemini", () => gemini(probe, [])],
    ["groq", () => groq(probe, [])],
    ["pollinations", () => pollinations(probe, [])],
  ];
  const results = await Promise.all(checks.map(async ([id, fn]) => {
    try { const out = await fn(); return out?.text ? { id, model: out.model || null } : null; }
    catch { return null; }
  }));
  const value = results.filter(Boolean);
  probeCache = { at: Date.now(), value };
  return value;
}

export async function brainStatus() {
  const meta = {
    gemini: { name: "Gemini brain (server)", cost: "free tier", detail: "First in chain. Verified answering." },
    groq: { name: "Groq GPT-OSS 120B (server)", cost: "free tier", detail: "Second in chain. Verified answering." },
    pollinations: { name: "Pollinations free brain", cost: "free, daily limit", detail: "Third in chain. Verified answering." },
  };
  const live = await verifiedBrains();
  return [
    ...live.map(({ id, model }) => ({ id, ...meta[id], kind: "brain", status: "connected", model })),
    { id: "local", name: "Local playbook brain", kind: "brain", cost: "free, on device",
      status: "connected", detail: "Last fallback. Plans without any API." },
  ];
}
