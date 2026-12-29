// Mongoose-like casting, setters, defaults, sub-document _ids and validation, driven by prisma/meta.json.
import { CastError, ValidationError } from "./errors.js";
import { isValidId, newId, toId } from "./ids.js";

const TRUE = new Set([true, 1, "1", "true", "yes", "on"]);
const FALSE = new Set([false, 0, "0", "false", "no", "off"]);

export const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date) && !Buffer.isBuffer(v) && !v._bsontype && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null);

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

/** Cast one primitive to the meta type (t). null/undefined pass through. */
export const castScalar = (t, v, path = "") => {
  if (v === null || v === undefined) return v;
  switch (t) {
    case "String":
      if (typeof v === "string") return v;
      if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") return String(v);
      if (v instanceof Date) return v.toISOString();
      if (v._bsontype || v._id !== undefined) return toId(v);
      throw new CastError("string", v, path);
    case "Float": {
      if (v === "") return null;
      const n = typeof v === "boolean" ? Number(v) : Number(v instanceof Date ? v.getTime() : v);
      if (typeof v === "object" && !(v instanceof Date)) throw new CastError("Number", v, path);
      if (!Number.isFinite(n)) throw new CastError("Number", v, path);
      return n;
    }
    case "Boolean":
      if (TRUE.has(v)) return true;
      if (FALSE.has(v)) return false;
      throw new CastError("Boolean", v, path);
    case "DateTime": {
      if (v === "") return null;
      const d = v instanceof Date ? new Date(v.getTime()) : new Date(typeof v === "string" && /^-?\d+$/.test(v) ? Number(v) : v);
      if (Number.isNaN(d.getTime())) throw new CastError("date", v, path);
      return d;
    }
    case "OID": {
      if (v === "") return null;
      const s = toId(v);
      if (!isValidId(s)) throw new CastError("ObjectId", v, path);
      return s.toLowerCase();
    }
    case "Int": {
      if (v === "") return null;
      const n = Number(v);
      if (typeof v === "object" || !Number.isFinite(n)) throw new CastError("Number", v, path);
      return Math.trunc(n);
    }
    case "BigInt": try { return BigInt(v); } catch { throw new CastError("BigInt", v, path); }
    case "Decimal": return String(v);
    case "Bytes": return Buffer.isBuffer(v) ? v : Buffer.from(v);
    default: return v; // Json / Mixed
  }
};

const applySetters = (f, v) => {
  if (typeof v !== "string") return v;
  let s = v;
  if (f.trim) s = s.trim();
  if (f.lc) s = s.toLowerCase();
  if (f.uc) s = s.toUpperCase();
  return s;
};

const defaultValue = (def) => (def ? (def.now ? new Date() : clone(def.v)) : undefined);

const getIn = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
const setIn = (obj, path, value) => {
  const ks = path.split(".");
  let o = obj;
  ks.slice(0, -1).forEach((k, i) => {
    if (o[k] === null || typeof o[k] !== "object" || o[k] instanceof Date) o[k] = /^\d+$/.test(ks[i + 1]) ? [] : {};
    o = o[k];
  });
  o[ks.at(-1)] = value;
};

/** Cast an object against a flat map of dotted sub-paths (group paths or subdoc fields). Unknown keys are dropped (Mongoose strict). */
const castNested = (paths, value, prefix, { isNew }) => {
  if (value === null) return null;
  if (!isPlainObject(value)) throw new CastError("Embedded", value, prefix);
  const out = {};
  for (const [p, pm] of Object.entries(paths)) {
    let v = getIn(value, p);
    if (v === undefined && isNew) v = defaultValue(pm.def);
    if (v === undefined) continue;
    if (pm.t === "List") v = Array.isArray(v) ? clone(v) : [v];
    else if (pm.t === "Json") v = v === null ? null : clone(v);
    else v = applySetters(pm, castScalar(pm.t, v, `${prefix}.${p}`));
    setIn(out, p, v);
  }
  return out;
};

const castSubdoc = (sub, value, prefix, opts) => {
  if (value === null || value === undefined) return value;
  const out = castNested(sub.fields, value, prefix, { isNew: opts.isNew || value._id === undefined });
  // Subdocument schemas with `timestamps: true` carry both fields; stamp new items as Mongoose does.
  if (value._id === undefined && sub.fields.createdAt && sub.fields.updatedAt) {
    out.createdAt ??= new Date();
    out.updatedAt ??= out.createdAt;
  }
  if (sub.id) out._id = value._id !== undefined ? castScalar("OID", value._id, `${prefix}._id`) : newId();
  return sub.id ? { _id: out._id, ...out } : out;
};

/** Cast a value for top-level field meta f. */
export const castField = (f, v, path, opts = {}) => {
  if (v === undefined) return undefined;
  switch (f.k) {
    case "scalar":
      return applySetters(f, castScalar(f.t, v, path));
    case "list": {
      if (v === null) return [];
      const arr = Array.isArray(v) ? v : [v];
      return arr.map((x, i) => applySetters(f, castScalar(f.t, x, `${path}.${i}`)));
    }
    case "docArray": {
      if (v === null) return [];
      const arr = Array.isArray(v) ? v : [v];
      return arr.map((x, i) => castSubdoc(f.sub, x, `${path}.${i}`, opts));
    }
    case "doc":
      return castSubdoc(f.sub, v, path, { ...opts, isNew: true });
    case "group":
      return castNested(f.paths, v, path, opts);
    default:
      return v === null ? null : v;
  }
};

/** Cast a whole (partial) document. Unknown top-level keys are dropped (strict). `_id` is kept. */
export const castDoc = (meta, input = {}, { isNew = false } = {}) => {
  const out = {};
  if (input._id !== undefined && input._id !== null) out._id = castScalar("OID", input._id, "_id");
  for (const [k, v] of Object.entries(input)) {
    if (k === "_id" || k === "id") continue;
    if (k.includes(".")) { // dotted keys on a create/set: merge into the parent Json field
      const [top, ...rest] = k.split(".");
      const f = meta.fields[top];
      if (!f) continue;
      const cur = isPlainObject(out[top]) ? out[top] : isPlainObject(input[top]) ? clone(input[top]) : {};
      setIn(cur, rest.join("."), v);
      out[top] = castField(f, cur, top, { isNew });
      continue;
    }
    const f = meta.fields[k];
    if (!f) continue;
    const cv = castField(f, v, k, { isNew });
    if (cv !== undefined) out[k] = cv;
  }
  if (isNew) {
    for (const [k, f] of Object.entries(meta.fields)) {
      if (out[k] !== undefined) continue;
      if (f.def) out[k] = castField(f, defaultValue(f.def), k, { isNew });
      else if (f.k === "list" || f.k === "docArray") out[k] = [];
      else if (f.k === "group") {
        const g = castNested(f.paths, {}, k, { isNew: true });
        if (Object.keys(g).length) out[k] = g;
      }
    }
    if (meta.timestamps) {
      const now = new Date();
      out.createdAt ??= now;
      out.updatedAt ??= out.createdAt;
    }
  }
  return out;
};

const fmt = (tpl, vars) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (vars[k] !== undefined ? String(vars[k] instanceof Date ? vars[k].toString() : vars[k]) : m));

const checkRules = (rules, value, path, errors) => {
  const missing = value === undefined || value === null || value === "";
  if (rules.req && missing) { errors[path] = fmt(rules.req, { PATH: path, VALUE: value }); return; }
  if (missing) return;
  const values = Array.isArray(value) ? value : [value];
  for (const v of values) {
    if (rules.enum && rules.enum.values.length && typeof v === "string" && !rules.enum.values.includes(v)) {
      errors[path] = fmt(rules.enum.msg ?? "`{VALUE}` is not a valid enum value for path `{PATH}`.", { PATH: path, VALUE: v }); return;
    }
  }
  if (Array.isArray(value)) return;
  const num = value instanceof Date ? value.getTime() : value;
  if (rules.min && rules.min.v != null && num < (rules.min.v instanceof Date ? rules.min.v.getTime() : rules.min.v)) errors[path] = fmt(rules.min.msg ?? "Path `{PATH}` ({VALUE}) is less than minimum allowed value ({MIN}).", { PATH: path, VALUE: value, MIN: rules.min.v });
  else if (rules.max && rules.max.v != null && num > (rules.max.v instanceof Date ? rules.max.v.getTime() : rules.max.v)) errors[path] = fmt(rules.max.msg ?? "Path `{PATH}` ({VALUE}) is more than maximum allowed value ({MAX}).", { PATH: path, VALUE: value, MAX: rules.max.v });
  else if (typeof value === "string" && rules.minlength && value.length < rules.minlength.v) errors[path] = fmt(rules.minlength.msg ?? "Path `{PATH}` (`{VALUE}`, length {LENGTH}) is shorter than the minimum allowed length ({MINLENGTH}).", { PATH: path, VALUE: value, LENGTH: value.length, MINLENGTH: rules.minlength.v });
  else if (typeof value === "string" && rules.maxlength && value.length > rules.maxlength.v) errors[path] = fmt(rules.maxlength.msg ?? "Path `{PATH}` (`{VALUE}`, length {LENGTH}) is longer than the maximum allowed length ({MAXLENGTH}).", { PATH: path, VALUE: value, LENGTH: value.length, MAXLENGTH: rules.maxlength.v });
  else if (typeof value === "string" && rules.match?.src && !new RegExp(rules.match.src, rules.match.flags).test(value)) errors[path] = fmt(rules.match.msg ?? "Path `{PATH}` is invalid ({VALUE}).", { PATH: path, VALUE: value });
};

/**
 * Validate a document; throws a Mongoose-shaped ValidationError.
 * @param {Set<string>} [only] for loaded docs: validate only these top-level fields (Mongoose skips paths
 *   that were not selected, e.g. select:false fields or a narrowed projection).
 */
export const validateDoc = (modelName, meta, doc, only) => {
  const errors = {};
  for (const [k, f] of Object.entries(meta.fields)) {
    if (only && !only.has(k)) continue;
    if (f.k === "group") {
      for (const [p, pm] of Object.entries(f.paths)) checkRules(pm, getIn(doc[k] ?? {}, p), `${k}.${p}`, errors);
      continue;
    }
    if (f.k === "docArray" || f.k === "doc") { if (f.req && (doc[k] === undefined || doc[k] === null)) errors[k] = fmt(f.req, { PATH: k }); continue; }
    checkRules(f, doc[k], k, errors);
  }
  if (Object.keys(errors).length) throw new ValidationError(modelName, errors);
};

/** Json columns come back with ISO strings; restore Date objects where the schema says Date. */
export const reviveDates = (meta, doc) => {
  for (const [k, f] of Object.entries(meta.fields)) {
    const v = doc[k];
    if (v === null || v === undefined) continue;
    if (f.k === "group") {
      for (const [p, pm] of Object.entries(f.paths)) if (pm.t === "DateTime") { const x = getIn(v, p); if (typeof x === "string") setIn(v, p, new Date(x)); }
    } else if (f.k === "docArray" || f.k === "doc") {
      const dates = Object.entries(f.sub.fields).filter(([, sm]) => sm.t === "DateTime").map(([p]) => p);
      if (!dates.length) continue;
      for (const item of Array.isArray(v) ? v : [v]) if (item) for (const p of dates) { const x = getIn(item, p); if (typeof x === "string") setIn(item, p, new Date(x)); }
    }
  }
  return doc;
};

export { getIn, setIn, clone };
