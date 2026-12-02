// Mongo update documents ($set, $inc, $push, ...) applied to plain docs, plus a "native" fast path
// that turns simple updates into a single atomic Prisma update (no read-modify-write).
import { castField, castScalar, clone, getIn, isPlainObject, setIn } from "./cast.js";
import { UnsupportedQueryError } from "./errors.js";
import { matches } from "./filter.js";
import { newId, sameId } from "./ids.js";
import { resolvePath } from "./meta.js";

const OPS = new Set(["$set", "$unset", "$inc", "$mul", "$min", "$max", "$push", "$addToSet", "$pull", "$pullAll", "$pop", "$setOnInsert", "$currentDate"]);

/** Non-operator keys are treated as $set (Mongoose behaviour). Pipelines are not supported. */
export const normalizeUpdate = (update = {}) => {
  if (Array.isArray(update)) throw new UnsupportedQueryError("aggregation-pipeline updates");
  const out = {};
  for (const [k, v] of Object.entries(update)) {
    if (k.startsWith("$")) {
      if (!OPS.has(k)) throw new UnsupportedQueryError(`update operator ${k}`);
      out[k] = { ...(out[k] ?? {}), ...v };
    } else (out.$set ??= {})[k] = v;
  }
  return out;
};

const castAt = (meta, path, value) => {
  const r = resolvePath(meta, path);
  if (!r.f) return { known: false };
  if (!r.rest.length) return { known: true, top: r.top, value: castField(r.f, value, path) };
  const leaf = r.leaf;
  let v = value;
  if (leaf && leaf.t && leaf.t !== "Json" && leaf.t !== "List") v = castScalar(leaf.t, value, path);
  else if (r.f.k === "docArray" && r.rest.filter((s) => !/^\d+$/.test(s) && !s.startsWith("$")).length === 0 && isPlainObject(value)) {
    v = castField(r.f, [value], path)[0]; // replacing a whole array element
  }
  return { known: true, top: r.top, value: v };
};

/** Expand positional operators in a path to concrete paths. */
const expandPositional = (doc, path, filter, arrayFilters = []) => {
  const segs = path.split(".");
  const i = segs.findIndex((s) => s === "$" || s === "$[]" || /^\$\[\w+\]$/.test(s));
  if (i === -1) return [path];
  const arrPath = segs.slice(0, i).join(".");
  const arr = getIn(doc, arrPath);
  if (!Array.isArray(arr)) return [];
  const restPath = segs.slice(i + 1).join(".");
  let idxs;
  const s = segs[i];
  if (s === "$[]") idxs = arr.map((_, j) => j);
  else if (s === "$") {
    const prefix = `${arrPath}.`;
    const sub = Object.fromEntries(Object.entries(filter ?? {}).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v]));
    const em = filter?.[arrPath]?.$elemMatch;
    const cond = em ?? sub;
    const j = arr.findIndex((e) => Object.keys(cond).length && matches(isPlainObject(e) ? e : { "": e }, cond));
    idxs = j === -1 ? [] : [j];
  } else {
    const name = s.slice(2, -1);
    const af = arrayFilters.find((f) => Object.keys(f).some((k) => k === name || k.startsWith(`${name}.`)));
    const cond = Object.fromEntries(Object.entries(af ?? {}).map(([k, v]) => [k === name ? "" : k.slice(name.length + 1), v]));
    idxs = arr.map((_, j) => j).filter((j) => (cond[""] !== undefined ? matches({ "": arr[j] }, { "": cond[""] }) : matches(arr[j], cond)));
  }
  return idxs.flatMap((j) => expandPositional(doc, [arrPath, String(j), restPath].filter(Boolean).join("."), filter, arrayFilters));
};

const deepEqualLoose = (a, b) => {
  if (sameId(a, b) && typeof a === "string") return true;
  if (isPlainObject(a) && isPlainObject(b)) {
    const strip = ({ _id, ...r }) => r;
    return JSON.stringify(b._id === undefined ? strip(a) : a) === JSON.stringify(b._id === undefined ? strip(b) : b);
  }
  if (a instanceof Date || b instanceof Date) return new Date(a).getTime() === new Date(b).getTime();
  return a === b;
};

const castElements = (meta, path, values) => {
  const r = resolvePath(meta, path);
  if (!r.f) return values;
  if (r.rest.length) return values; // array nested inside Json: store as given
  if (r.f.k === "list" || r.f.k === "docArray") return castField(r.f, values, path);
  return values;
};

/**
 * Apply a normalized Mongo update to a plain doc (mutates and returns the set of touched top-level fields).
 * @param {object} ctx { filter, isNew, arrayFilters }
 */
export const applyUpdate = (meta, doc, update, ctx = {}) => {
  const touched = new Set();
  const forPaths = (obj, fn) => {
    for (const [rawPath, value] of Object.entries(obj ?? {})) {
      for (const path of expandPositional(doc, rawPath, ctx.filter, ctx.arrayFilters)) {
        const top = path.split(".")[0] === "_id" ? "id" : path.split(".")[0];
        if (!meta.fields[top]) continue; // strict: unknown paths are ignored
        touched.add(top);
        fn(path, value);
      }
    }
  };
  const set = (path, value) => {
    const c = castAt(meta, path, value);
    if (!c.known) return;
    if (!path.includes(".")) doc[path] = c.value;
    else { if (!isPlainObject(doc[c.top]) && !Array.isArray(doc[c.top])) doc[c.top] = {}; setIn(doc, path, c.value); }
  };

  forPaths(update.$set, set);
  if (ctx.isNew) forPaths(update.$setOnInsert, set);
  forPaths(update.$unset, (path) => {
    if (!path.includes(".")) { const f = meta.fields[path]; doc[path] = f.k === "list" || f.k === "docArray" ? [] : null; return; }
    const segs = path.split(".");
    const parent = getIn(doc, segs.slice(0, -1).join("."));
    if (parent && typeof parent === "object") delete parent[segs.at(-1)];
  });
  forPaths(update.$currentDate, (path) => set(path, new Date()));
  const num = (path, fn) => (v) => { const cur = getIn(doc, path); set(path, fn(cur == null ? null : Number(cur), Number(v))); };
  forPaths(update.$inc, (path, v) => num(path, (c, x) => (c ?? 0) + x)(v));
  forPaths(update.$mul, (path, v) => num(path, (c, x) => (c ?? 0) * x)(v));
  forPaths(update.$min, (path, v) => { const cur = getIn(doc, path); if (cur == null || v < cur) set(path, v); });
  forPaths(update.$max, (path, v) => { const cur = getIn(doc, path); if (cur == null || v > cur) set(path, v); });

  const arrayAt = (path) => {
    let arr = getIn(doc, path);
    if (!Array.isArray(arr)) { arr = []; setIn(doc, path, arr); }
    return arr;
  };
  forPaths(update.$push, (path, v) => {
    const mods = isPlainObject(v) && "$each" in v ? v : { $each: [v] };
    const items = castElements(meta, path, mods.$each);
    const arr = arrayAt(path);
    if (mods.$position !== undefined) arr.splice(mods.$position, 0, ...items); else arr.push(...items);
    if (mods.$sort !== undefined) {
      const [[sk, sd]] = isPlainObject(mods.$sort) ? Object.entries(mods.$sort) : [["", mods.$sort]];
      arr.sort((a, b) => { const x = sk ? getIn(a, sk) : a, y = sk ? getIn(b, sk) : b; return (x > y ? 1 : x < y ? -1 : 0) * sd; });
    }
    if (mods.$slice !== undefined) { const kept = mods.$slice < 0 ? arr.slice(mods.$slice) : arr.slice(0, mods.$slice); arr.splice(0, arr.length, ...kept); }
  });
  forPaths(update.$addToSet, (path, v) => {
    const raw = isPlainObject(v) && "$each" in v ? v.$each : [v];
    const arr = arrayAt(path);
    raw.forEach((item, i) => {
      if (arr.some((e) => deepEqualLoose(e, item))) return;
      arr.push(castElements(meta, path, [raw[i]])[0]);
    });
  });
  forPaths(update.$pull, (path, cond) => {
    const arr = getIn(doc, path);
    if (!Array.isArray(arr)) return;
    const keep = arr.filter((e) => {
      if (isPlainObject(cond) && !isPlainObject(e)) return !matches({ v: e }, { v: cond });
      if (isPlainObject(cond)) return !matches(e, cond);
      return !deepEqualLoose(e, cond) && !sameId(e, cond);
    });
    arr.splice(0, arr.length, ...keep);
  });
  forPaths(update.$pullAll, (path, vals) => {
    const arr = getIn(doc, path);
    if (Array.isArray(arr)) arr.splice(0, arr.length, ...arr.filter((e) => !vals.some((v) => deepEqualLoose(e, v))));
  });
  forPaths(update.$pop, (path, dir) => { const arr = getIn(doc, path); if (Array.isArray(arr)) dir === -1 ? arr.shift() : arr.pop(); });
  return touched;
};

/**
 * Try to express the update as one atomic Prisma `data` object (no current row needed).
 * Returns null when the update needs read-modify-write.
 */
export const nativeData = (meta, update) => {
  const data = {};
  for (const [op, body] of Object.entries(update)) {
    if (op === "$setOnInsert") continue;
    for (const [path, v] of Object.entries(body)) {
      if (path.includes(".") || path.includes("$")) return null;
      const f = meta.fields[path];
      if (!f) continue;
      const col = f.col ?? path;
      if (data[col] !== undefined) return null;
      const numeric = f.k === "scalar" && (f.t === "Float" || f.t === "Int");
      if (op === "$set") { if (f.k !== "scalar" && f.k !== "list" && f.k !== "json") return null; data[col] = castField(f, v, path); }
      else if (op === "$unset") { if (f.k !== "scalar" || f.col) return null; data[col] = null; }
      else if (op === "$inc") { if (!numeric) return null; data[col] = { increment: castScalar(f.t, v, path) }; }
      else if (op === "$mul") { if (!numeric) return null; data[col] = { multiply: castScalar(f.t, v, path) }; }
      else if (op === "$currentDate") { if (f.k !== "scalar") return null; data[col] = new Date(); }
      else if (op === "$push") { if (f.k !== "list" || (isPlainObject(v) && Object.keys(v).some((k) => k !== "$each"))) return null; data[col] = { push: castField(f, isPlainObject(v) ? v.$each : [v], path) }; }
      else return null;
    }
  }
  return data;
};

export { newId, clone };
