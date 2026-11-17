import ai from "./gemini.js";

const MODEL = process.env.NOVYA_KORA_MODEL || "gemini-2.0-flash";

export const NOVYA_SYSTEM = `You are Kora, the AI operations assistant inside the NOVYA admin console.
NOVYA is a platform that gives businesses (organizations) AI phone, WhatsApp, website-chat and automation agents.
You help NOVYA platform admins investigate organizations, systems, finance, team and support topics.
Rules: never invent data, only use the CONTEXT provided; be concise and structured; when a change is needed,
propose an action and say that it requires Admin approval. Never claim an action was executed unless the context says so.`;

/**
 * Which LLM provider Kora uses. KORA_AI_PROVIDER=gemini|openai forces one;
 * otherwise Gemini when GEMINI_API_KEY is set, else OpenAI when OPENAI_API_KEY is set.
 */
export const koraProvider = () => {
  const forced = String(process.env.KORA_AI_PROVIDER || "").toLowerCase();
  if (forced === "gemini" && process.env.GEMINI_API_KEY) return "gemini";
  if (forced === "openai" && process.env.OPENAI_API_KEY) return "openai";
  if (process.env.GEMINI_API_KEY) return "gemini";
  if (process.env.OPENAI_API_KEY) return "openai";
  return null;
};

const askOpenAI = async ({ system, history, userText }) => {
  const res = await fetch(`${(process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.KORA_OPENAI_MODEL || "gpt-4o",
      messages: [
        ...(system ? [{ role: "system", content: system }] : []),
        ...history.map((m) => ({ role: m.role === "kora" || m.role === "model" || m.role === "assistant" ? "assistant" : "user", content: String(m.content ?? "") })),
        { role: "user", content: userText },
      ],
    }),
    signal: AbortSignal.timeout(90000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`OpenAI ${res.status}: ${body?.error?.message || "request failed"}`);
  return body.choices?.[0]?.message?.content || "";
};

/**
 * Ask Kora (Gemini or OpenAI). Returns { ok, text }.
 * Degrades gracefully when no AI key is configured so the app never crashes.
 */
export const askKora = async ({ system = NOVYA_SYSTEM, history = [], prompt, context = "" }) => {
  const provider = koraProvider();
  if (!provider) {
    return { ok: false, text: "Kora AI is not configured (set GEMINI_API_KEY or OPENAI_API_KEY). Showing raw platform data only." };
  }
  const userText = context ? `CONTEXT:\n${context}\n\nREQUEST:\n${prompt}` : prompt;
  try {
    if (provider === "openai") return { ok: true, text: await askOpenAI({ system, history, userText }) };
    const contents = [
      ...history.map((m) => ({ role: m.role === "kora" ? "model" : "user", parts: [{ text: m.content }] })),
      { role: "user", parts: [{ text: userText }] },
    ];
    const res = await ai.models.generateContent({ model: MODEL, contents, config: { systemInstruction: system } });
    return { ok: true, text: res.text || "" };
  } catch (e) {
    console.error("Kora AI error:", e.message);
    return { ok: false, text: "Kora could not complete this request right now. Please retry." };
  }
};

/** Ask Kora for strict JSON; returns parsed object or null */
export const askKoraJSON = async ({ system, prompt, context }) => {
  const r = await askKora({ system: `${system || NOVYA_SYSTEM}\nRespond with ONLY valid minified JSON. No markdown fences.`, prompt, context });
  if (!r.ok) return null;
  try {
    return JSON.parse(r.text.replace(/```json|```/g, "").trim());
  } catch {
    return null;
  }
};
