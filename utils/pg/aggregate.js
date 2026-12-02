// Mongo aggregation pipelines on Postgres: a leading $match is pushed down to SQL (Prisma where),
// the remaining stages run in memory. Covers the stages/operators this codebase uses
// ($match $group $sort $limit $skip $project $addFields/$set $unset $unwind $lookup $count
//  $replaceRoot $facet $sortByCount and the common expression operators).
// Hot, large reports can later be rewritten to SQL (Model.prisma.groupBy / $queryRaw).
import { getIn, isPlainObject } from "./cast.js";
import { UnsupportedQueryError } from "./errors.js";
import { matches } from "./filter.js";
import { sameId, toId } from "./ids.js";

// ---------- helpers ----------
const typeRank = (v) => {
  if (v === undefined || v === null) return 1;
  if (typeof v === "number" || typeof v === "bigint") return 2;
  if (typeof v === "string") return 3;
  if (Array.isArray(v)) return 5;
  if (typeof v === "boolean") return 8;
  if (v instanceof Date) return 9;
  if (v && v._bsontype) return 7;
  return 4;
};
export const compareValues = (a, b) => {
  const ra = typeRank(a), rb = typeRank(b);
  if (ra !== rb) return ra - rb;
  if (a instanceof Date) return a.getTime() - b.getTime();
  if (ra === 1) return 0;
  if (ra === 4 || ra === 5) { const x = JSON.stringify(a), y = JSON.stringify(b); return x < y ? -1 : x > y ? 1 : 0; }
  const x = ra === 7 ? String(a) : a, y = ra === 7 ? String(b) : b;
  return x < y ? -1 : x > y ? 1 : 0;
};
const equal = (a, b) => {
  if ((a && a._bsontype) || (b && b._bsontype)) return sameId(a, b);
  if (typeof a === "string" && typeof b === "string") return a === b;
  return compareValues(a, b) === 0;
};
const keyOf = (v) => JSON.stringify(v === undefined ? null : v && v._bsontype ? String(v) : v instanceof Date ? { $date: v.getTime() } : v, (k, x) => (x && x._bsontype ? String(x) : x));
const num = (v) => (v === null || v === undefined ? null : v instanceof Date ? v.getTime() : Number(v));
const toDate = (v) => (v instanceof Date ? v : v === null || v === undefined ? null : new Date(v));

/** Mongo field path lookup that maps through arrays ("$items.price" -> [..]). */
const pathGet = (doc, path) => {
  let cur = [doc];
  let wasArray = false;
  for (const seg of path.split(".")) {
    const next = [];
    for (const c of cur) {
      if (Array.isArray(c)) { wasArray = true; for (const e of c) if (e && typeof e === "object") next.push(e[seg]); }
      else if (c && typeof c === "object") next.push(c[seg]);
      else next.push(undefined);
    }
    cur = next;
  }
  const flat = cur.flatMap((x) => (wasArray && Array.isArray(x) ? x : [x])).filter((x) => !wasArray || x !== undefined);
  return wasArray ? flat : cur[0];
};

// ---------- dates ----------
const tzParts = (d, tz) => {
  if (!tz || tz === "UTC" || tz === "Z" || tz === "GMT") return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, day: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds(), ms: d.getUTCMilliseconds(), wd: d.getUTCDay() };
  const off = /^([+-])(\d{2}):?(\d{2})$/.exec(tz);
  if (off) { const sign = off[1] === "-" ? -1 : 1; return tzParts(new Date(d.getTime() + sign * (Number(off[2]) * 60 + Number(off[3])) * 60000), "UTC"); }
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", weekday: "short" });
  const p = Object.fromEntries(f.formatToParts(d).map((x) => [x.type, x.value]));
  const wdMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return { y: +p.year, m: +p.month, day: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, ms: d.getUTCMilliseconds(), wd: wdMap[p.weekday] };
};
const dayOfYear = (p) => Math.floor((Date.UTC(p.y, p.m - 1, p.day) - Date.UTC(p.y, 0, 1)) / 86400000) + 1;
const weekOf = (p) => Math.floor((dayOfYear(p) - 1 + 7 - p.wd) / 7); // Mongo $week (%U)
const isoWeek = (p) => { const d = new Date(Date.UTC(p.y, p.m - 1, p.day)); const n = (p.wd + 6) % 7; d.setUTCDate(d.getUTCDate() - n + 3); const fy = d.getUTCFullYear(); const fj = new Date(Date.UTC(fy, 0, 4)); return { week: 1 + Math.round(((d - fj) / 86400000 - 3 + ((fj.getUTCDay() + 6) % 7)) / 7), year: fy }; };
const pad = (n, w = 2) => String(n).padStart(w, "0");
const dateToString = (d, format = "%Y-%m-%dT%H:%M:%S.%LZ", tz) => {
  const p = tzParts(d, tz);
  return format.replace(/%([YmdHMSLjwUuGV%])/g, (_, c) => ({ Y: p.y, m: pad(p.m), d: pad(p.day), H: pad(p.h), M: pad(p.mi), S: pad(p.s), L: pad(p.ms, 3), j: pad(dayOfYear(p), 3), w: p.wd + 1, U: pad(weekOf(p)), u: p.wd === 0 ? 7 : p.wd, G: isoWeek(p).year, V: pad(isoWeek(p).week), "%": "%" })[c]);
};
const dateArg = (arg, doc, vars) => {
  if (isPlainObject(arg) && "date" in arg) return { d: toDate(evalExpr(arg.date, doc, vars)), tz: arg.timezone ? evalExpr(arg.timezone, doc, vars) : undefined };
  return { d: toDate(evalExpr(arg, doc, vars)), tz: undefined };
};

// ---------- expressions ----------
const args = (a, doc, vars) => (Array.isArray(a) ? a.map((x) => evalExpr(x, doc, vars)) : [evalExpr(a, doc, vars)]);
const truthy = (v) => !(v === false || v === null || v === undefined || v === 0);

const OPS = {
  $literal: (a) => a,
  $add: (a, d, v) => { const xs = args(a, d, v); if (xs.some((x) => x == null)) return null; const date = xs.find((x) => x instanceof Date); const s = xs.reduce((t, x) => t + num(x), 0); return date ? new Date(s) : s; },
  $subtract: (a, d, v) => { const [x, y] = args(a, d, v); if (x == null || y == null) return null; if (x instanceof Date && y instanceof Date) return x - y; if (x instanceof Date) return new Date(x.getTime() - num(y)); return num(x) - num(y); },
  $multiply: (a, d, v) => { const xs = args(a, d, v); return xs.some((x) => x == null) ? null : xs.reduce((t, x) => t * num(x), 1); },
  $divide: (a, d, v) => { const [x, y] = args(a, d, v); return x == null || y == null ? null : num(x) / num(y); },
  $mod: (a, d, v) => { const [x, y] = args(a, d, v); return x == null || y == null ? null : num(x) % num(y); },
  $abs: (a, d, v) => { const x = evalExpr(a, d, v); return x == null ? null : Math.abs(num(x)); },
  $ceil: (a, d, v) => { const x = evalExpr(a, d, v); return x == null ? null : Math.ceil(num(x)); },
  $floor: (a, d, v) => { const x = evalExpr(a, d, v); return x == null ? null : Math.floor(num(x)); },
  $round: (a, d, v) => { const [x, p = 0] = args(a, d, v); if (x == null) return null; const f = 10 ** p; return Math.round(num(x) * f) / f; },
  $trunc: (a, d, v) => { const [x, p = 0] = args(a, d, v); if (x == null) return null; const f = 10 ** p; return Math.trunc(num(x) * f) / f; },
  $sum: (a, d, v) => { const xs = args(a, d, v).flatMap((x) => (Array.isArray(x) ? x : [x])); return xs.reduce((t, x) => (typeof x === "number" ? t + x : t), 0); },
  $avg: (a, d, v) => { const xs = args(a, d, v).flatMap((x) => (Array.isArray(x) ? x : [x])).filter((x) => typeof x === "number"); return xs.length ? xs.reduce((t, x) => t + x, 0) / xs.length : null; },
  $min: (a, d, v) => { const xs = args(a, d, v).flatMap((x) => (Array.isArray(x) ? x : [x])).filter((x) => x != null); return xs.length ? xs.reduce((m, x) => (compareValues(x, m) < 0 ? x : m)) : null; },
  $max: (a, d, v) => { const xs = args(a, d, v).flatMap((x) => (Array.isArray(x) ? x : [x])).filter((x) => x != null); return xs.length ? xs.reduce((m, x) => (compareValues(x, m) > 0 ? x : m)) : null; },
  $eq: (a, d, v) => { const [x, y] = args(a, d, v); return equal(x, y); },
  $ne: (a, d, v) => { const [x, y] = args(a, d, v); return !equal(x, y); },
  $gt: (a, d, v) => { const [x, y] = args(a, d, v); return compareValues(x, y) > 0; },
  $gte: (a, d, v) => { const [x, y] = args(a, d, v); return compareValues(x, y) >= 0; },
  $lt: (a, d, v) => { const [x, y] = args(a, d, v); return compareValues(x, y) < 0; },
  $lte: (a, d, v) => { const [x, y] = args(a, d, v); return compareValues(x, y) <= 0; },
  $cmp: (a, d, v) => { const [x, y] = args(a, d, v); return Math.sign(compareValues(x, y)); },
  $and: (a, d, v) => args(a, d, v).every(truthy),
  $or: (a, d, v) => args(a, d, v).some(truthy),
  $not: (a, d, v) => !truthy(args(a, d, v)[0]),
  $in: (a, d, v) => { const [x, arr] = args(a, d, v); return Array.isArray(arr) && arr.some((y) => equal(x, y)); },
  $cond: (a, d, v) => { const [c, t, e] = Array.isArray(a) ? a : [a.if, a.then, a.else]; return truthy(evalExpr(c, d, v)) ? evalExpr(t, d, v) : evalExpr(e, d, v); },
  $ifNull: (a, d, v) => { for (const x of a) { const r = evalExpr(x, d, v); if (r !== null && r !== undefined) return r; } return null; },
  $switch: (a, d, v) => { for (const b of a.branches) if (truthy(evalExpr(b.case, d, v))) return evalExpr(b.then, d, v); return evalExpr(a.default, d, v); },
  $size: (a, d, v) => { const x = evalExpr(a, d, v); return Array.isArray(x) ? x.length : 0; },
  $isArray: (a, d, v) => Array.isArray(args(a, d, v)[0]),
  $arrayElemAt: (a, d, v) => { const [arr, i] = args(a, d, v); return Array.isArray(arr) ? arr.at(i) : null; },
  $first: (a, d, v) => { const x = evalExpr(a, d, v); return Array.isArray(x) ? x[0] : x; },
  $last: (a, d, v) => { const x = evalExpr(a, d, v); return Array.isArray(x) ? x.at(-1) : x; },
  $concatArrays: (a, d, v) => args(a, d, v).flatMap((x) => x ?? []),
  $filter: (a, d, v) => { const arr = evalExpr(a.input, d, v) ?? []; const as = a.as ?? "this"; return arr.filter((e) => truthy(evalExpr(a.cond, d, { ...v, [as]: e }))); },
  $map: (a, d, v) => { const arr = evalExpr(a.input, d, v) ?? []; const as = a.as ?? "this"; return arr.map((e) => evalExpr(a.in, d, { ...v, [as]: e })); },
  $reduce: (a, d, v) => (evalExpr(a.input, d, v) ?? []).reduce((acc, e) => evalExpr(a.in, d, { ...v, value: acc, this: e }), evalExpr(a.initialValue, d, v)),
  $concat: (a, d, v) => { const xs = args(a, d, v); return xs.some((x) => x == null) ? null : xs.join(""); },
  $toLower: (a, d, v) => String(evalExpr(a, d, v) ?? "").toLowerCase(),
  $toUpper: (a, d, v) => String(evalExpr(a, d, v) ?? "").toUpperCase(),
  $trim: (a, d, v) => String(evalExpr(a.input, d, v) ?? "").trim(),
  $substr: (a, d, v) => { const [s, i, n] = args(a, d, v); return String(s ?? "").substr(i, n < 0 ? undefined : n); },
  $substrCP: (a, d, v) => OPS.$substr(a, d, v),
  $split: (a, d, v) => { const [s, sep] = args(a, d, v); return s == null ? null : String(s).split(sep); },
  $strLenCP: (a, d, v) => String(evalExpr(a, d, v) ?? "").length,
  $toString: (a, d, v) => { const x = evalExpr(a, d, v); return x == null ? null : x instanceof Date ? x.toISOString() : String(x); },
  $toDate: (a, d, v) => toDate(evalExpr(a, d, v)),
  $toInt: (a, d, v) => { const x = evalExpr(a, d, v); return x == null ? null : Math.trunc(Number(x)); },
  $toLong: (a, d, v) => OPS.$toInt(a, d, v),
  $toDouble: (a, d, v) => { const x = evalExpr(a, d, v); return x == null ? null : Number(x); },
  $toDecimal: (a, d, v) => OPS.$toDouble(a, d, v),
  $toObjectId: (a, d, v) => { const x = evalExpr(a, d, v); return x == null ? null : toId(x); },
  $toBool: (a, d, v) => truthy(evalExpr(a, d, v)),
  $type: (a, d, v) => { const x = evalExpr(a, d, v); if (x === undefined) return "missing"; if (x === null) return "null"; if (Array.isArray(x)) return "array"; if (x instanceof Date) return "date"; if (typeof x === "number") return Number.isInteger(x) ? "int" : "double"; if (typeof x === "string") return /^[0-9a-f]{24}$/i.test(x) ? "objectId" : "string"; if (typeof x === "boolean") return "bool"; return "object"; },
  $dateToString: (a, d, v) => { const dt = toDate(evalExpr(a.date, d, v)); if (!dt || Number.isNaN(dt.getTime())) return a.onNull !== undefined ? evalExpr(a.onNull, d, v) : null; return dateToString(dt, a.format, a.timezone ? evalExpr(a.timezone, d, v) : undefined); },
  $year: (a, d, v) => { const { d: dt, tz } = dateArg(a, d, v); return dt ? tzParts(dt, tz).y : null; },
  $month: (a, d, v) => { const { d: dt, tz } = dateArg(a, d, v); return dt ? tzParts(dt, tz).m : null; },
  $dayOfMonth: (a, d, v) => { const { d: dt, tz } = dateArg(a, d, v); return dt ? tzParts(dt, tz).day : null; },
  $dayOfWeek: (a, d, v) => { const { d: dt, tz } = dateArg(a, d, v); return dt ? tzParts(dt, tz).wd + 1 : null; },
  $dayOfYear: (a, d, v) => { const { d: dt, tz } = dateArg(a, d, v); return dt ? dayOfYear(tzParts(dt, tz)) : null; },
  $hour: (a, d, v) => { const { d: dt, tz } = dateArg(a, d, v); return dt ? tzParts(dt, tz).h : null; },
  $minute: (a, d, v) => { const { d: dt, tz } = dateArg(a, d, v); return dt ? tzParts(dt, tz).mi : null; },
  $week: (a, d, v) => { const { d: dt, tz } = dateArg(a, d, v); return dt ? weekOf(tzParts(dt, tz)) : null; },
  $isoWeek: (a, d, v) => { const { d: dt, tz } = dateArg(a, d, v); return dt ? isoWeek(tzParts(dt, tz)).week : null; },
  $mergeObjects: (a, d, v) => Object.assign({}, ...args(a, d, v).filter((x) => x && typeof x === "object")),
  $objectToArray: (a, d, v) => Object.entries(evalExpr(a, d, v) ?? {}).map(([k, x]) => ({ k, v: x })),
  $arrayToObject: (a, d, v) => Object.fromEntries((args(a, d, v)[0] ?? []).map((e) => (Array.isArray(e) ? e : [e.k, e.v]))),
  $setUnion: (a, d, v) => { const out = []; for (const x of args(a, d, v).flat()) if (!out.some((y) => equal(x, y))) out.push(x); return out; },
};

export const evalExpr = (expr, doc, vars = {}) => {
  if (typeof expr === "string") {
    if (expr.startsWith("$$")) {
      const [name, ...rest] = expr.slice(2).split(".");
      const base = name === "ROOT" || name === "CURRENT" ? vars.ROOT ?? doc : vars[name];
      return rest.length ? pathGet(base, rest.join(".")) : base;
    }
    if (expr.startsWith("$")) return pathGet(doc, expr.slice(1));
    return expr;
  }
  if (Array.isArray(expr)) return expr.map((e) => evalExpr(e, doc, vars));
  if (!isPlainObject(expr)) return expr;
  const keys = Object.keys(expr);
  if (keys.length === 1 && keys[0].startsWith("$")) {
    const op = OPS[keys[0]];
    if (!op) throw new UnsupportedQueryError(`aggregate expression ${keys[0]}`);
    return op(expr[keys[0]], doc, vars);
  }
  return Object.fromEntries(keys.map((k) => [k, evalExpr(expr[k], doc, vars)]));
};

// ---------- $group accumulators ----------
const ACC = {
  $sum: { init: () => 0, step: (s, x) => (typeof x === "number" ? s + x : s) },
  $count: { init: () => 0, step: (s) => s + 1, expr: () => 1 },
  $avg: { init: () => ({ t: 0, n: 0 }), step: (s, x) => (typeof x === "number" ? { t: s.t + x, n: s.n + 1 } : s), done: (s) => (s.n ? s.t / s.n : null) },
  $min: { init: () => undefined, step: (s, x) => (x == null ? s : s === undefined || compareValues(x, s) < 0 ? x : s), done: (s) => s ?? null },
  $max: { init: () => undefined, step: (s, x) => (x == null ? s : s === undefined || compareValues(x, s) > 0 ? x : s), done: (s) => s ?? null },
  $first: { init: () => ({ set: false }), step: (s, x) => (s.set ? s : { set: true, v: x }), done: (s) => s.v ?? null },
  $last: { init: () => ({}), step: (s, x) => ({ v: x }), done: (s) => s.v ?? null },
  $push: { init: () => [], step: (s, x) => (s.push(x), s) },
  $addToSet: { init: () => [], step: (s, x) => (s.some((y) => equal(x, y)) ? s : (s.push(x), s)) },
  $mergeObjects: { init: () => ({}), step: (s, x) => Object.assign(s, x ?? {}) },
};

const groupStage = (docs, spec) => {
  const groups = new Map();
  const fields = Object.entries(spec).filter(([k]) => k !== "_id");
  for (const doc of docs) {
    const id = evalExpr(spec._id ?? null, doc);
    const key = keyOf(id);
    let g = groups.get(key);
    if (!g) { g = { _id: id === undefined ? null : id, acc: fields.map(([, f]) => { const [op] = Object.keys(f); if (!ACC[op]) throw new UnsupportedQueryError(`$group accumulator ${op}`); return ACC[op].init(); }) }; groups.set(key, g); }
    fields.forEach(([, f], i) => {
      const [op] = Object.keys(f);
      const x = ACC[op].expr ? ACC[op].expr() : evalExpr(f[op], doc);
      g.acc[i] = ACC[op].step(g.acc[i], op === "$sum" && Array.isArray(x) ? x.reduce((t, y) => t + (typeof y === "number" ? y : 0), 0) : x);
    });
  }
  return [...groups.values()].map((g) => {
    const out = { _id: g._id };
    fields.forEach(([k, f], i) => { const [op] = Object.keys(f); out[k] = ACC[op].done ? ACC[op].done(g.acc[i]) : g.acc[i]; });
    return out;
  });
};

const sortStage = (docs, spec) => {
  const entries = Object.entries(spec);
  return [...docs].sort((a, b) => {
    for (const [k, dir] of entries) {
      if (isPlainObject(dir)) continue;
      const c = compareValues(pathGet(a, k), pathGet(b, k));
      if (c) return dir === -1 || dir === "desc" ? -c : c;
    }
    return 0;
  });
};

const setPath = (obj, path, value) => {
  const ks = path.split(".");
  let o = obj;
  for (const k of ks.slice(0, -1)) { if (!isPlainObject(o[k])) o[k] = {}; o = o[k]; }
  o[ks.at(-1)] = value;
};
const delPath = (obj, path) => {
  const ks = path.split(".");
  const parent = ks.length > 1 ? getIn(obj, ks.slice(0, -1).join(".")) : obj;
  if (parent && typeof parent === "object") delete parent[ks.at(-1)];
};

const projectStage = (docs, spec) => {
  const entries = Object.entries(spec);
  const isExclusion = entries.every(([k, v]) => v === 0 || v === false || (k === "_id" && (v === 0 || v === false)));
  if (isExclusion) return docs.map((d) => { const o = structuredClone(d); for (const [k] of entries) delPath(o, k); return o; });
  return docs.map((d) => {
    const o = {};
    if (spec._id === undefined || truthy(spec._id)) o._id = d._id;
    for (const [k, v] of entries) {
      if (k === "_id" && (v === 1 || v === true)) continue;
      if (k === "_id" && (v === 0 || v === false)) { delete o._id; continue; }
      if (v === 1 || v === true) { const x = pathGet(d, k); if (x !== undefined) setPath(o, k, x); }
      else if (v !== 0 && v !== false) setPath(o, k, evalExpr(v, d));
    }
    return o;
  });
};

const unwindStage = (docs, spec) => {
  const { path, preserveNullAndEmptyArrays = false, includeArrayIndex } = typeof spec === "string" ? { path: spec } : spec;
  const p = path.replace(/^\$/, "");
  const out = [];
  for (const d of docs) {
    const v = getIn(d, p);
    if (Array.isArray(v) && v.length) v.forEach((e, i) => { const o = { ...d }; setPath(o, p, e); if (includeArrayIndex) o[includeArrayIndex] = i; out.push(o); });
    else if (v !== undefined && v !== null && !Array.isArray(v)) out.push(d);
    else if (preserveNullAndEmptyArrays) { const o = { ...d }; if (Array.isArray(v)) delPath(o, p); out.push(o); }
  }
  return out;
};

/**
 * Top-level fields a pipeline reads from the source documents, or null when it needs whole documents.
 * Only prunes when a shaping stage ($group, inclusion $project, $count, $sortByCount) fixes the output
 * shape; fields referenced up to and including that stage are what must be loaded.
 */
export const referencedFields = (pipeline) => {
  const SHAPING = new Set(["$group", "$count", "$sortByCount"]);
  const isInclusionProject = (spec) => Object.entries(spec).some(([k, v]) => k !== "_id" && !(v === 0 || v === false));
  const end = pipeline.findIndex((st) => { const [op] = Object.keys(st); return SHAPING.has(op) || (op === "$project" && isInclusionProject(st[op])); });
  if (end === -1) return null;
  const fields = new Set(["_id"]);
  let whole = false;
  const walk = (node, keysArePaths) => {
    if (typeof node === "string") {
      if (node.startsWith("$$")) { if (/^\$\$(ROOT|CURRENT)\b/.test(node)) whole = true; }
      else if (node.startsWith("$")) fields.add(node.slice(1).split(".")[0]);
      return;
    }
    if (Array.isArray(node)) { node.forEach((n) => walk(n, keysArePaths)); return; }
    if (!node || typeof node !== "object" || node instanceof Date || node instanceof RegExp || node._bsontype) return;
    for (const [k, v] of Object.entries(node)) {
      if (keysArePaths && !k.startsWith("$")) fields.add(k.split(".")[0]);
      walk(v, keysArePaths && (k === "$and" || k === "$or" || k === "$nor"));
    }
  };
  for (const st of pipeline.slice(0, end + 1)) {
    const [op] = Object.keys(st);
    const spec = st[op];
    if (op === "$facet" || op === "$replaceRoot" || op === "$replaceWith" || op === "$unionWith") return null;
    if (op === "$lookup") { if (spec.localField) fields.add(spec.localField.split(".")[0]); walk(spec.let ?? {}, false); continue; }
    if (op === "$unwind") { fields.add((typeof spec === "string" ? spec : spec.path).replace(/^\$/, "").split(".")[0]); continue; }
    walk(spec, op === "$match" || op === "$sort" || op === "$project" || op === "$unset");
  }
  return whole ? null : fields;
};

/**
 * Run a pipeline.
 * @param {object} io { fetch(where|null) -> docs, toWhere(filter) -> where, lookup(from, filter) -> docs }
 */
export const runPipeline = async (pipeline, io, initialDocs) => {
  let stages = [...pipeline];
  let docs = initialDocs;
  if (!docs) {
    let where = null;
    if (stages[0]?.$match && !JSON.stringify(stages[0].$match, (k, v) => (v instanceof RegExp ? v.source : v)).includes('"$expr"')) {
      try { where = io.toWhere(stages[0].$match); stages = stages.slice(1); } catch (e) { if (!(e instanceof UnsupportedQueryError)) throw e; }
    }
    docs = await io.fetch(where, referencedFields(pipeline));
  }
  for (const stage of stages) {
    const [op] = Object.keys(stage);
    const spec = stage[op];
    switch (op) {
      case "$match": docs = docs.filter((d) => (spec.$expr ? truthy(evalExpr(spec.$expr, d)) && matches(d, Object.fromEntries(Object.entries(spec).filter(([k]) => k !== "$expr"))) : matches(d, spec))); break;
      case "$group": docs = groupStage(docs, spec); break;
      case "$sort": docs = sortStage(docs, spec); break;
      case "$limit": docs = docs.slice(0, spec); break;
      case "$skip": docs = docs.slice(spec); break;
      case "$count": docs = docs.length ? [{ [spec]: docs.length }] : []; break;
      case "$project": docs = projectStage(docs, spec); break;
      case "$addFields": case "$set": docs = docs.map((d) => { const o = { ...d }; for (const [k, v] of Object.entries(spec)) setPath(o, k, evalExpr(v, d)); return o; }); break;
      case "$unset": docs = docs.map((d) => { const o = structuredClone(d); for (const k of [].concat(spec)) delPath(o, k); return o; }); break;
      case "$unwind": docs = unwindStage(docs, spec); break;
      case "$replaceRoot": case "$replaceWith": docs = docs.map((d) => evalExpr(op === "$replaceRoot" ? spec.newRoot : spec, d)); break;
      case "$sortByCount": docs = sortStage(groupStage(docs, { _id: spec, count: { $sum: 1 } }), { count: -1 }); break;
      case "$facet": {
        const out = {};
        for (const [k, p] of Object.entries(spec)) out[k] = await runPipeline(p, io, docs);
        docs = [out];
        break;
      }
      case "$lookup": {
        const as = spec.as;
        if (spec.localField) {
          const keys = [...new Set(docs.flatMap((d) => [].concat(pathGet(d, spec.localField) ?? [])).filter((x) => x != null).map((x) => (x && x._bsontype ? String(x) : x)))];
          const foreign = keys.length ? await io.lookup(spec.from, { [spec.foreignField]: { $in: keys } }) : [];
          docs = docs.map((d) => { const local = [].concat(pathGet(d, spec.localField) ?? []); const matched = foreign.filter((f) => [].concat(pathGet(f, spec.foreignField) ?? []).some((fv) => local.some((lv) => equal(lv, fv)))); return { ...d, [as]: spec.pipeline ? [] : matched }; });
          if (spec.pipeline) throw new UnsupportedQueryError("$lookup with both localField and pipeline");
        } else {
          const all = await io.lookup(spec.from, {});
          const out = [];
          for (const d of docs) {
            const vars = Object.fromEntries(Object.entries(spec.let ?? {}).map(([k, e]) => [k, evalExpr(e, d)]));
            out.push({ ...d, [as]: await runPipeline(substituteVars(spec.pipeline ?? [], vars), io, all) });
          }
          docs = out;
        }
        break;
      }
      default: throw new UnsupportedQueryError(`aggregate stage ${op}`);
    }
  }
  return docs;
};

// $lookup sub-pipelines reference outer variables as "$$name": inline them.
const substituteVars = (node, vars) => {
  if (typeof node === "string" && node.startsWith("$$")) { const [n, ...rest] = node.slice(2).split("."); if (n in vars) return rest.length ? pathGet(vars[n], rest.join(".")) : vars[n]; }
  if (Array.isArray(node)) return node.map((x) => substituteVars(x, vars));
  if (isPlainObject(node)) return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, substituteVars(v, vars)]));
  return node;
};

/** Mongoose-like Aggregate builder (thenable). */
export class Aggregate {
  constructor(runner, pipeline = []) { this._runner = runner; this._pipeline = [...pipeline]; }
  append(...stages) { this._pipeline.push(...stages.flat()); return this; }
  pipeline() { return this._pipeline; }
  match(s) { return this.append({ $match: s }); }
  group(s) { return this.append({ $group: s }); }
  sort(s) { return this.append({ $sort: typeof s === "string" ? Object.fromEntries(s.split(/\s+/).filter(Boolean).map((k) => (k.startsWith("-") ? [k.slice(1), -1] : [k, 1]))) : s }); }
  project(s) { return this.append({ $project: s }); }
  limit(n) { return this.append({ $limit: n }); }
  skip(n) { return this.append({ $skip: n }); }
  unwind(p) { return this.append({ $unwind: p }); }
  lookup(s) { return this.append({ $lookup: s }); }
  addFields(s) { return this.append({ $addFields: s }); }
  count(name) { return this.append({ $count: name }); }
  facet(s) { return this.append({ $facet: s }); }
  allowDiskUse() { return this; } option() { return this; } session() { return this; } read() { return this; } hint() { return this; } collation() { return this; }
  exec() { return this._runner(this._pipeline); }
  then(a, b) { return this.exec().then(a, b); }
  catch(b) { return this.exec().catch(b); }
  finally(f) { return this.exec().finally(f); }
}
