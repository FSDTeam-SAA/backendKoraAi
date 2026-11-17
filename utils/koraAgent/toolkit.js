// Small helpers shared by every Kora agent tool module.

/**
 * Define a tool the LLM can call.
 * @param {string} name        snake_case name (kept identical to the Python tool name)
 * @param {string} description what the tool does — shown to the model
 * @param {Record<string,{type?:string,description?:string,required?:boolean,enum?:string[],items?:object,default?:any}>} params
 * @param {(args:object)=>Promise<string>|string} run  returns the text the model sees
 */
export const defineTool = (name, description, params, run) => {
  const properties = {};
  const required = [];
  for (const [key, spec] of Object.entries(params || {})) {
    const { required: isRequired, default: dflt, ...schema } = spec;
    properties[key] = { type: "string", ...schema };
    if (dflt !== undefined) properties[key].description = `${schema.description || ""} (default: ${JSON.stringify(dflt)})`.trim();
    if (isRequired) required.push(key);
  }
  const defaults = Object.fromEntries(
    Object.entries(params || {}).filter(([, s]) => s.default !== undefined).map(([k, s]) => [k, s.default])
  );
  return {
    name,
    description: description.trim().replace(/\s+\n/g, "\n"),
    parameters: { type: "object", properties, required },
    run: (args = {}) => run({ ...defaults, ...args }),
  };
};

/** First 10 chars of an ISO date, or "N/A". */
export const fmtDate = (raw) => (raw ? String(raw).slice(0, 10) : "N/A");

/** Pull a list out of the many response shapes the backend uses. */
export const asList = (res, ...keys) => {
  let data = res?.data ?? res;
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    for (const k of [...keys, "data", "items", "results", "docs"]) {
      if (Array.isArray(data[k])) return data[k];
    }
  }
  return [];
};

/** Unwrap `{ data: {...} }` into an object (first element if it's a list). */
export const asObj = (res) => {
  const data = res?.data ?? res;
  if (Array.isArray(data)) return data[0] || {};
  return data && typeof data === "object" ? data : {};
};

/** Python-style str() for nested values (name if it's a populated ref). */
export const show = (v, fallback = "N/A") => {
  if (v === undefined || v === null || v === "") return fallback;
  if (typeof v === "object") return v.name || v.fullName || v.title || v.email || v._id || JSON.stringify(v);
  return String(v);
};

export const upper = (v, fallback = "N/A") => String(v || fallback).toUpperCase();
