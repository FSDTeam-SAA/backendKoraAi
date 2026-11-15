import ai from "./gemini.js";

const MODEL = process.env.NOVYA_KORA_MODEL || "gemini-2.0-flash";

export const NOVYA_SYSTEM = `You are Kora, the AI operations assistant inside the NOVYA admin console.
NOVYA is a platform that gives businesses (organizations) AI phone, WhatsApp, website-chat and automation agents.
You help NOVYA platform admins investigate organizations, systems, finance, team and support topics.
Rules: never invent data, only use the CONTEXT provided; be concise and structured; when a change is needed,
propose an action and say that it requires Admin approval. Never claim an action was executed unless the context says so.`;

/**
 * Ask Kora (Gemini). Returns { ok, text }.
 * Degrades gracefully when GEMINI_API_KEY is missing so the app never crashes.
 */
export const askKora = async ({ system = NOVYA_SYSTEM, history = [], prompt, context = "" }) => {
  if (!process.env.GEMINI_API_KEY) {
    return { ok: false, text: "Kora AI is not configured (GEMINI_API_KEY missing). Showing raw platform data only." };
  }
  try {
    const contents = [
      ...history.map((m) => ({ role: m.role === "kora" ? "model" : "user", parts: [{ text: m.content }] })),
      { role: "user", parts: [{ text: context ? `CONTEXT:\n${context}\n\nREQUEST:\n${prompt}` : prompt }] },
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
