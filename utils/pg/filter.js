// Mongo query filter / sort / projection -> Prisma where / orderBy / select|omit.
// Keeps Mongo semantics where SQL differs (e.g. $ne / $nin also match NULL, missing fields).
import { Prisma } from "../../config/prisma.js";
import { castField, castScalar, getIn, isPlainObject } from "./cast.js";
import { UnsupportedQueryError } from "./errors.js";
import { sameId, toId } from "./ids.js";
import { resolvePath } from "./meta.js";

const NOTHING = { id: { in: [] } };
const isOps = (v) => isPlainObject(v) && Object.keys(v).length > 0 && Object.keys(v).every((k) => k.startsWith("$"));
const escapeRe = /[.*+?^${}()|[\]\\]/;

/** Literal regex -> Prisma string filter (contains / startsWith / endsWith / equals). */
export const regexToString = (re, options = "") => {
  const source = re instanceof RegExp ? re.source : String(re);
  const flags = re instanceof RegExp ? re.flags : options;
  let s = source, start = false, end = false;
  if (s.startsWith("^")) { start = true; s = s.slice(1); }
  if (s.endsWith("$") && !s.endsWith("\\$")) { end = true; s = s.slice(0, -1); }
  let lit = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\") { const n = s[++i]; if (n === undefined || /[dDwWsSbB0-9]/.test(n)) return null; lit += n; continue; }
    if (escapeRe.test(c)) return null;
    lit += c;
  }
  const mode = flags.includes("i") ? { mode: "insensitive" } : {};
  if (start && end) return { equals: lit, ...mode };
  if (start) return { startsWith: lit, ...mode };
  if (end) return { endsWith: lit, ...mode };
  return { contains: lit, ...mode };
};

const regexFilter = (re, options, path) => {
  const f = regexToString(re, options);
  if (!f) throw new UnsupportedQueryError(`regex /${re.source ?? re}/ on "${path}" is not a plain literal; rewrite with contains/startsWith`);
  return f;
};

/** Regex on a column -> where; supports literal alternation /a|b|c/ as OR. */
const regexWhere = (top, re, options, path) => {
  const single = regexToString(re, options);
  if (single) return { [top]: single };
  const source = re instanceof RegExp ? re.source : String(re);
  const flags = re instanceof RegExp ? re.flags : options ?? "";
  if (!/[()\[\]]/.test(source) && source.includes("|")) {
    const parts = source.split("|").map((p) => regexToString(new RegExp(p, flags)));
    if (parts.every(Boolean)) return { OR: parts.map((p) => ({ [top]: p })) };
  }
  throw new UnsupportedQueryError(`regex /${source}/ on "${path}" is not a plain literal; rewrite with contains/startsWith`);
};

const castFor = (leaf, v, path) => {
  if (!leaf) return v;
  if (leaf.k === "list") return castScalar(leaf.t, v, path);
  if (leaf.t && leaf.t !== "Json" && leaf.t !== "List") return castScalar(leaf.t, v, path);
  return v;
};

// ---- scalar column ----
const scalarCond = (top, leaf, cond, path) => {
  const c = (v) => castFor(leaf, v, path);
  // NOT NULL columns cannot be compared with null in Prisma (and can never be null anyway)
  const nullable = top !== "id" && top !== "createdAt" && top !== "updatedAt" && !leaf?.req && !leaf?.col;
  if (cond instanceof RegExp) return regexWhere(top, cond, "", path);
  if (!isOps(cond)) return cond === null ? (nullable ? { [top]: null } : NOTHING) : { [top]: c(cond) };
  const AND = [];
  for (const [op, v] of Object.entries(cond)) {
    switch (op) {
      case "$eq": AND.push(v === null ? { [top]: null } : { [top]: c(v) }); break;
      case "$ne": AND.push(v === null ? { [top]: { not: null } } : nullable ? { OR: [{ [top]: { not: c(v) } }, { [top]: null }] } : { [top]: { not: c(v) } }); break;
      case "$in": {
        const vals = v.filter((x) => x !== null && !(x instanceof RegExp)).map(c);
        const res = v.filter((x) => x instanceof RegExp).map((r) => regexWhere(top, r, "", path));
        const ors = [...(vals.length ? [{ [top]: { in: vals } }] : []), ...res, ...(v.includes(null) && nullable ? [{ [top]: null }] : [])];
        AND.push(ors.length === 1 ? ors[0] : ors.length ? { OR: ors } : NOTHING);
        break;
      }
      case "$nin": {
        const vals = v.filter((x) => x !== null).map(c);
        const base = vals.length ? { [top]: { notIn: vals } } : {};
        AND.push(v.includes(null) ? { AND: [base, { [top]: { not: null } }] } : nullable && vals.length ? { OR: [base, { [top]: null }] } : base);
        break;
      }
      case "$gt": AND.push({ [top]: { gt: c(v) } }); break;
      case "$gte": AND.push({ [top]: { gte: c(v) } }); break;
      case "$lt": AND.push({ [top]: { lt: c(v) } }); break;
      case "$lte": AND.push({ [top]: { lte: c(v) } }); break;
      case "$exists": AND.push(v ? { [top]: { not: null } } : nullable ? { [top]: null } : NOTHING); break;
      case "$regex": AND.push(regexWhere(top, v, cond.$options ?? "", path)); break;
      case "$options": break;
      case "$not": {
        const inner = v instanceof RegExp ? regexWhere(top, v, "", path) : scalarCond(top, leaf, v, path);
        AND.push({ OR: [{ NOT: inner }, ...(nullable ? [{ [top]: null }] : [])] });
        break;
      }
      case "$type": if (v === "string" || v === 2 || v === "date" || v === "number" || v === "bool" || v === "objectId") AND.push({ [top]: { not: null } }); else throw new UnsupportedQueryError(`$type ${v} on ${path}`); break;
      default: throw new UnsupportedQueryError(`operator ${op} on "${path}"`);
    }
  }
  return AND.length === 1 ? AND[0] : { AND };
};

// ---- scalar list column (String[] etc.) ----
const listCond = (top, f, cond, path) => {
  const c = (v) => castScalar(f.t, v, path);
  if (Array.isArray(cond)) return { [top]: { equals: cond.map(c) } };
  if (cond === null) return { [top]: { isEmpty: true } };
  if (cond instanceof RegExp) throw new UnsupportedQueryError(`regex on array field "${path}"`);
  if (!isOps(cond)) return { [top]: { has: c(cond) } };
  const AND = [];
  for (const [op, v] of Object.entries(cond)) {
    switch (op) {
      case "$eq": AND.push(Array.isArray(v) ? { [top]: { equals: v.map(c) } } : { [top]: { has: c(v) } }); break;
      case "$ne": AND.push({ NOT: { [top]: { has: c(v) } } }); break;
      case "$in": AND.push(v.length ? { [top]: { hasSome: v.filter((x) => x !== null).map(c) } } : NOTHING); break;
      case "$nin": AND.push(v.length ? { NOT: { [top]: { hasSome: v.filter((x) => x !== null).map(c) } } } : {}); break;
      case "$all": AND.push({ [top]: { hasEvery: v.map(c) } }); break;
      case "$size": if (v === 0) AND.push({ [top]: { isEmpty: true } }); else throw new UnsupportedQueryError(`$size ${v} on "${path}"`); break;
      case "$exists": AND.push(v ? {} : NOTHING); break;
      case "$not": AND.push({ NOT: listCond(top, f, v, path) }); break;
      default: throw new UnsupportedQueryError(`operator ${op} on array "${path}"`);
    }
  }
  return AND.length === 1 ? AND[0] : { AND };
};

const nestObj = (segments, value) => segments.reduceRight((acc, k) => ({ [k]: acc }), value);
const jsonValue = (leaf, v, path) => {
  const x = castFor(leaf, v, path);
  return x instanceof Date ? x.toISOString() : x;
};

// ---- Json column (group / doc / docArray / Mixed) ----
const jsonCond = (r, cond, path) => {
  const { top, f, rest, leaf } = r;
  const segs = rest.filter((s) => !s.startsWith("$"));
  if (!segs.length) { // whole Json column
    if (cond === null || (isOps(cond) && cond.$exists === false)) return { [top]: { equals: Prisma.AnyNull } };
    if (isOps(cond) && cond.$exists === true) return { NOT: { [top]: { equals: Prisma.AnyNull } } };
    if (isOps(cond) && cond.$elemMatch && f.k === "docArray") {
      const em = cond.$elemMatch;
      if (!Object.values(em).every((v) => !isOps(v) && !(v instanceof RegExp))) throw new UnsupportedQueryError(`$elemMatch with operators on "${path}"`);
      const obj = {};
      for (const [k, v] of Object.entries(em)) Object.assign(obj, nestObj(k.split("."), jsonValue(f.sub.fields[k] ?? (k === "_id" ? { t: "OID" } : null), v, `${path}.${k}`)));
      return { [top]: { array_contains: [obj] } };
    }
    if (isOps(cond) && cond.$size === 0) return { OR: [{ [top]: { equals: [] } }, { [top]: { equals: Prisma.AnyNull } }] };
    if (isOps(cond) && cond.$ne === null) return { NOT: { [top]: { equals: Prisma.AnyNull } } };
    if (!isOps(cond)) return { [top]: { equals: cond } };
    throw new UnsupportedQueryError(`operators ${Object.keys(cond)} on Json field "${path}"`);
  }
  const arrayBranch = () => {
    // element match inside an array of objects: {"items.status": "x"} -> array_contains [{status:"x"}]
    const contains = (v) => ({ [top]: { array_contains: [nestObj(segs, jsonValue(leaf, v, path))] } });
    if (cond instanceof RegExp) throw new UnsupportedQueryError(`regex inside array field "${path}"`);
    if (!isOps(cond)) return cond === null ? {} : contains(cond);
    const AND = [];
    for (const [op, v] of Object.entries(cond)) {
      if (op === "$eq") AND.push(contains(v));
      else if (op === "$in") AND.push(v.length ? { OR: v.map(contains) } : NOTHING);
      else if (op === "$ne") AND.push({ NOT: contains(v) });
      else if (op === "$nin") AND.push(...v.map((x) => ({ NOT: contains(x) })));
      else if (op === "$exists") AND.push(v ? { NOT: { [top]: { equals: [] } } } : {});
      else throw new UnsupportedQueryError(`operator ${op} inside array field "${path}"`);
    }
    return AND.length === 1 ? AND[0] : { AND };
  };
  if (f.k === "docArray") return arrayBranch();
  if (f.k === "json") { // Mixed: the stored value may be an object or an array of objects
    const objectWhere = objectBranch();
    let arrayWhere = null;
    try { arrayWhere = arrayBranch(); } catch (e) { if (!(e instanceof UnsupportedQueryError)) throw e; }
    return arrayWhere && Object.keys(arrayWhere).length ? { OR: [objectWhere, arrayWhere] } : objectWhere;
  }
  return objectBranch();

  function objectBranch() {
  // object path: {"verificationInfo.verified": true}
  const at = (filter) => ({ [top]: { path: segs, ...filter } });
  if (cond instanceof RegExp) {
    const s = regexToString(cond);
    if (!s || s.mode) throw new UnsupportedQueryError(`regex on Json path "${path}" (only case-sensitive literals)`);
    if (s.contains !== undefined) return at({ string_contains: s.contains });
    if (s.startsWith !== undefined) return at({ string_starts_with: s.startsWith });
    if (s.endsWith !== undefined) return at({ string_ends_with: s.endsWith });
    return at({ equals: s.equals });
  }
  if (!isOps(cond)) return cond === null ? { OR: [at({ equals: Prisma.AnyNull }), { [top]: { equals: Prisma.AnyNull } }] } : at({ equals: jsonValue(leaf, cond, path) });
  const AND = [];
  for (const [op, v] of Object.entries(cond)) {
    const jv = (x) => jsonValue(leaf, x, path);
    switch (op) {
      case "$eq": AND.push(at({ equals: jv(v) })); break;
      case "$ne": AND.push({ OR: [{ NOT: at({ equals: jv(v) }) }, { [top]: { equals: Prisma.AnyNull } }] }); break;
      case "$in": AND.push(v.length ? { OR: v.map((x) => (x === null ? at({ equals: Prisma.AnyNull }) : at({ equals: jv(x) }))) } : NOTHING); break;
      case "$nin": AND.push(...v.map((x) => ({ NOT: at({ equals: jv(x) }) }))); break;
      case "$gt": AND.push(at({ gt: jv(v) })); break;
      case "$gte": AND.push(at({ gte: jv(v) })); break;
      case "$lt": AND.push(at({ lt: jv(v) })); break;
      case "$lte": AND.push(at({ lte: jv(v) })); break;
      case "$exists": AND.push(v ? { NOT: at({ equals: Prisma.AnyNull }) } : { OR: [at({ equals: Prisma.AnyNull }), { [top]: { equals: Prisma.AnyNull } }] }); break;
      default: throw new UnsupportedQueryError(`operator ${op} on Json path "${path}"`);
    }
  }
  return AND.length === 1 ? AND[0] : { AND };
  }
};

const textCond = (meta, search) => {
  const fields = meta.textFields ?? [];
  const words = String(search ?? "").split(/\s+/).filter(Boolean);
  if (!fields.length || !words.length) return NOTHING;
  return { OR: words.flatMap((w) => fields.map((fname) => (meta.fields[fname]?.k === "list" ? { [fname]: { has: w } } : { [fname]: { contains: w, mode: "insensitive" } }))) };
};

const fieldCond = (meta, path, cond) => {
  const r = resolvePath(meta, path);
  if (!r.f) { // unknown path: Mongo matches nothing unless asking for null/missing
    if (cond === null || (isOps(cond) && (cond.$exists === false || cond.$eq === null))) return {};
    if (isOps(cond) && (cond.$ne !== undefined || cond.$nin !== undefined || cond.$exists === false)) return {};
    return NOTHING;
  }
  if (r.f.k === "scalar" && !r.rest.length) return scalarCond(r.top, r.f, cond, path);
  if (r.f.k === "list" && !r.rest.length) return listCond(r.top, r.f, cond, path);
  if (r.f.k === "list") throw new UnsupportedQueryError(`path into scalar array "${path}"`);
  return jsonCond(r, cond, path);
};

/** Mongo filter -> Prisma where. */
export const toWhere = (meta, filter) => {
  if (!filter || typeof filter !== "object") return {};
  const AND = [];
  for (const [key, cond] of Object.entries(filter)) {
    if (cond === undefined) continue;
    if (key === "$and") { AND.push(...cond.map((c) => toWhere(meta, c))); continue; }
    if (key === "$or") { AND.push(cond.length ? { OR: cond.map((c) => toWhere(meta, c)) } : NOTHING); continue; }
    if (key === "$nor") { AND.push({ NOT: cond.map((c) => toWhere(meta, c)) }); continue; }
    if (key === "$text") { AND.push(textCond(meta, cond.$search)); continue; }
    if (key === "$comment") continue;
    if (key.startsWith("$")) throw new UnsupportedQueryError(`top-level ${key}`);
    AND.push(fieldCond(meta, key, cond));
  }
  const parts = AND.filter((w) => Object.keys(w).length);
  return parts.length === 0 ? {} : parts.length === 1 ? parts[0] : { AND: parts };
};

// ---- sort ----
const NON_NULL = (meta, f, fm) => f === "id" || f === "createdAt" || f === "updatedAt" || !!fm?.col || fm?.req || fm?.k === "list";
export const toOrderBy = (meta, sort) => {
  if (!sort) return undefined;
  let entries;
  if (typeof sort === "string") entries = sort.split(/\s+/).filter(Boolean).map((s) => (s.startsWith("-") ? [s.slice(1), -1] : [s.replace(/^\+/, ""), 1]));
  else if (Array.isArray(sort)) entries = sort;
  else entries = Object.entries(sort);
  const out = [];
  for (const [k, dir] of entries) {
    if (isPlainObject(dir)) continue; // {$meta:"textScore"}
    const d = dir === -1 || dir === "desc" || dir === "descending" ? "desc" : "asc";
    const r = resolvePath(meta, k);
    if (!r.f) continue; // Mongo ignores sorting by a missing field
    if (r.rest.length || !["scalar"].includes(r.f.k) && r.top !== "id") throw new UnsupportedQueryError(`sort by "${k}" (Json/array) — sort in JS or add a column`);
    // Mongo: nulls sort first ascending, last descending (Postgres default is the opposite)
    out.push(NON_NULL(meta, r.top, r.f) ? { [r.top]: d } : { [r.top]: { sort: d, nulls: d === "asc" ? "first" : "last" } });
  }
  return out.length ? out : undefined;
};

// ---- projection ----
/** Parse a Mongoose projection (string or object). */
export const parseProjection = (proj) => {
  const inc = new Set(), exc = new Set(), plus = new Set();
  if (!proj) return { inc, exc, plus };
  const add = (k, v) => {
    if (k.startsWith("+")) { plus.add(k.slice(1)); return; }
    if (k.startsWith("-")) { exc.add(k.slice(1)); return; }
    if (v === 0 || v === false) exc.add(k); else inc.add(k);
  };
  if (typeof proj === "string") proj.split(/\s+/).filter(Boolean).forEach((k) => add(k, 1));
  else if (Array.isArray(proj)) proj.forEach((k) => add(k, 1));
  else Object.entries(proj).forEach(([k, v]) => add(k, typeof v === "object" ? 1 : v));
  return { inc, exc, plus };
};

export const mergeProjection = (a, b) => {
  const pa = a?.inc ? a : parseProjection(a), pb = parseProjection(b);
  return { inc: new Set([...pa.inc, ...pb.inc]), exc: new Set([...pa.exc, ...pb.exc]), plus: new Set([...pa.plus, ...pb.plus]) };
};

/** -> { select } | { omit } plus JS-side post-processing info. */
export const projectionArgs = (meta, p) => {
  const proj = p?.inc ? p : parseProjection(p);
  const hidden = Object.entries(meta.fields).filter(([, f]) => f.hidden).map(([k]) => k);
  const exposeId = !proj.exc.has("_id");
  if (proj.inc.size && [...proj.inc].some((k) => k !== "_id")) {
    const select = { id: true };
    for (const k of proj.inc) { const top = k === "_id" ? "id" : k.split(".")[0]; if (top === "id") select.id = true; else if (meta.fields[top]) select[meta.fields[top].col ?? top] = true; }
    for (const k of proj.plus) if (meta.fields[k]) select[meta.fields[k].col ?? k] = true;
    // dotted inclusions ("employment.location") select the Json column, then keep only those sub-paths
    const pick = {};
    for (const k of proj.inc) { const [top, ...rest] = k.split("."); if (rest.length && !proj.inc.has(top) && meta.fields[top]) (pick[top] ??= []).push(rest.join(".")); }
    return { args: { select }, exposeId, strip: [], pick };
  }
  const omit = {};
  for (const k of hidden) if (!proj.plus.has(k)) omit[k] = true;
  const strip = [];
  for (const k of proj.exc) { if (k === "_id") continue; if (k.includes(".")) strip.push(k); else if (meta.fields[k]) omit[meta.fields[k].col ?? k] = true; }
  return { args: Object.keys(omit).length ? { omit } : {}, exposeId, strip };
};

// ---- in-memory matcher (for $pull conditions, positional updates, populate match) ----
const eqVal = (a, b) => {
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
  if ((typeof a === "string" && /^[0-9a-f]{24}$/i.test(a)) || (b && b._bsontype)) return sameId(a, b);
  if (Array.isArray(a)) return a.some((x) => eqVal(x, b));
  if (isPlainObject(a) && isPlainObject(b)) return JSON.stringify(a) === JSON.stringify(b);
  return a === b || (a == null && b == null);
};
const cmp = (a, b) => (a instanceof Date || b instanceof Date ? new Date(a) - new Date(b) : a < b ? -1 : a > b ? 1 : 0);
export const matches = (doc, filter) => {
  if (!isPlainObject(filter)) return eqVal(doc, filter);
  return Object.entries(filter).every(([k, cond]) => {
    if (k === "$and") return cond.every((c) => matches(doc, c));
    if (k === "$or") return cond.some((c) => matches(doc, c));
    if (k === "$nor") return !cond.some((c) => matches(doc, c));
    const v = k.startsWith("$") ? doc : getIn(doc, k);
    if (k.startsWith("$")) return opMatch(v, k, cond);
    if (cond instanceof RegExp) return typeof v === "string" && cond.test(v);
    if (!isOps(cond)) return eqVal(v, cond);
    return Object.entries(cond).every(([op, x]) => (op === "$options" ? true : opMatch(v, op, x, cond.$options)));
  });
};
const opMatch = (v, op, x, options) => {
  switch (op) {
    case "$eq": return eqVal(v, x);
    case "$ne": return !eqVal(v, x);
    case "$in": return x.some((y) => (y instanceof RegExp ? typeof v === "string" && y.test(v) : eqVal(v, y)));
    case "$nin": return !x.some((y) => eqVal(v, y));
    case "$gt": return v != null && cmp(v, x) > 0;
    case "$gte": return v != null && cmp(v, x) >= 0;
    case "$lt": return v != null && cmp(v, x) < 0;
    case "$lte": return v != null && cmp(v, x) <= 0;
    case "$exists": return x ? v !== undefined && v !== null : v === undefined || v === null;
    case "$regex": return typeof v === "string" && new RegExp(x, options).test(v);
    case "$not": return !matches({ v }, { v: x });
    case "$elemMatch": return Array.isArray(v) && v.some((e) => matches(e, x));
    case "$size": return Array.isArray(v) && v.length === x;
    case "$all": return Array.isArray(v) && x.every((y) => v.some((e) => eqVal(e, y)));
    case "$type": {
      const t = v === null || v === undefined ? "null" : Array.isArray(v) ? "array" : v instanceof Date ? "date" : typeof v === "number" ? "number" : typeof v === "boolean" ? "bool" : typeof v === "string" ? "string" : "object";
      return [].concat(x).some((want) => want === t || (want === 2 && t === "string") || (want === 9 && t === "date") || (["double", "int", "long", "decimal", 1, 16, 18].includes(want) && t === "number") || (want === "objectId" && t === "string" && /^[0-9a-f]{24}$/i.test(v)));
    }
    default: throw new UnsupportedQueryError(`in-memory operator ${op}`);
  }
};

export { castField, toId };
