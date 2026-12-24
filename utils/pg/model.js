// Mongoose-compatible models on top of Prisma/Postgres.
//   const User = pgModel("User", { hooks: { preSave() {...} }, methods: {...}, statics: {...} });
//   await User.findById(id).select("name").populate("org_id").lean();
// Supports the Mongoose API surface the app uses: find/findOne/findById/count/exists/distinct,
// create/insertMany/new Model().save(), update*/findOneAndUpdate/delete*, populate, select, sort,
// skip/limit, lean, sessions (via AsyncLocalStorage transactions). aggregate() must be ported by hand.
import { Prisma } from "../../config/prisma.js";
import { db, startSession, withTransaction } from "./client.js";
import { castDoc, castField, getIn, isPlainObject, reviveDates, setIn, validateDoc } from "./cast.js";
import { translateError, UnsupportedQueryError } from "./errors.js";
import { matches, mergeProjection, parseProjection, projectionArgs, toOrderBy, toWhere } from "./filter.js";
import { isValidId, newId, sameId, toId } from "./ids.js";
import { getMeta, hasMeta, modelNameForTable, resolvePath } from "./meta.js";
import { applyUpdate, nativeData, normalizeUpdate } from "./update.js";
import { Aggregate, evalExpr, runPipeline } from "./aggregate.js";

const registry = new Map();
const STATE = new WeakMap();

const isJsonField = (f) => f && (f.t === "Json" || ["json", "group", "doc", "docArray"].includes(f.k));
const fieldKey = (k) => (k === "_id" ? "id" : k);

/** Plain own-enumerable copy (drops prototypes of nested docs). */
const plain = (v) => {
  if (Array.isArray(v)) return v.map(plain);
  if (v instanceof Date || Buffer.isBuffer(v) || v === null || typeof v !== "object") return v;
  if (v._bsontype) return toId(v); // Mongo ObjectId -> hex string
  const o = {};
  for (const k of Object.keys(v)) o[k] = plain(v[k]);
  return o;
};

const pickPaths = (v, subs) => {
  if (Array.isArray(v)) return v.map((e) => pickPaths(e, subs));
  if (!v || typeof v !== "object") return v;
  const out = {};
  for (const sp of subs) { const x = getIn(v, sp); if (x !== undefined) setIn(out, sp, x); }
  return out;
};

const rowToDoc = (meta, row, exposeId = true, strip = [], pick = {}) => {
  if (!row) return row;
  const { id, vkey, ...rest } = row;
  if (vkey !== undefined) rest.__v = vkey;
  const doc = exposeId && id !== undefined ? { _id: id, ...rest } : rest;
  reviveDates(meta, doc);
  for (const [top, subs] of Object.entries(pick ?? {})) if (doc[top] !== undefined) doc[top] = pickPaths(doc[top], subs);
  for (const p of strip) {
    const segs = p.split(".");
    const parent = getIn(doc, segs.slice(0, -1).join("."));
    if (parent && typeof parent === "object") delete parent[segs.at(-1)];
  }
  return doc;
};

/** Prisma `data` for the given keys (Json nulls -> DbNull, populated refs -> ids). */
const toData = (meta, doc, keys) => {
  const data = {};
  for (const k of keys) {
    if (k === "_id" || k === "id") continue;
    const f = meta.fields[k];
    if (!f) continue;
    const v = doc[k];
    if (v === undefined) continue;
    data[f.col ?? k] = isJsonField(f) && v === null ? Prisma.DbNull : isJsonField(f) ? plain(v) : v;
  }
  return data;
};

const fixNativeJson = (meta, data) => {
  for (const [k, v] of Object.entries(data)) if (isJsonField(meta.fields[k]) && v === null) data[k] = Prisma.DbNull;
  return data;
};

/** Apply a projection in JS (used for pre-images we fetched in full). */
const projectDoc = (meta, doc, proj) => {
  if (!doc) return doc;
  const p = proj?.inc ? proj : parseProjection(proj);
  const hidden = Object.entries(meta.fields).filter(([, f]) => f.hidden).map(([k]) => k);
  if (p.inc.size && [...p.inc].some((k) => k !== "_id")) {
    const out = p.exc.has("_id") ? {} : { _id: doc._id };
    const pick = {};
    for (const k of [...p.inc, ...p.plus]) {
      const [top, ...rest] = k.split(".");
      if (doc[top] === undefined) continue;
      if (rest.length && !p.inc.has(top)) (pick[top] ??= []).push(rest.join("."));
      else out[top] = doc[top];
    }
    for (const [top, subs] of Object.entries(pick)) if (out[top] === undefined) out[top] = pickPaths(doc[top], subs);
    return out;
  }
  for (const k of hidden) if (!p.plus.has(k)) delete doc[k];
  for (const k of p.exc) {
    if (k === "_id") { delete doc._id; continue; }
    const segs = k.split(".");
    const parent = segs.length > 1 ? getIn(doc, segs.slice(0, -1).join(".")) : doc;
    if (parent && typeof parent === "object") delete parent[segs.at(-1)];
  }
  return doc;
};

/** Per-field fingerprint used to detect changes on save() (populated refs normalise to ids). */
const normalizedFields = (meta, doc) => {
  const p = plain(doc);
  let c;
  try { c = castDoc(meta, p, { isNew: false }); } catch { c = p; } // never let odd stored data break reads
  const out = {};
  for (const k of Object.keys(meta.fields)) out[k] = JSON.stringify(c[k] ?? null);
  return out;
};

const runHooks = async (Model, phase, event, doc, extra) => {
  for (const fn of Model.$hooks[`${phase}:${event}`] ?? []) {
    if (fn.length >= 1 && phase === "pre") {
      await new Promise((resolve, reject) => {
        const r = fn.call(doc, (err) => (err ? reject(err) : resolve()), extra);
        if (r && typeof r.then === "function") r.then(resolve, reject);
      });
    } else await fn.call(doc, doc, extra);
  }
};

// ---------------- populate ----------------
const normalizePopulate = (spec, select) => {
  if (!spec) return [];
  if (Array.isArray(spec)) return spec.flatMap((s) => normalizePopulate(s));
  if (typeof spec === "string") return spec.split(/\s+/).filter(Boolean).map((path) => ({ path, ...(select ? { select } : {}) }));
  if (typeof spec.path === "string" && spec.path.includes(" ")) return spec.path.split(/\s+/).filter(Boolean).map((path) => ({ ...spec, path }));
  return [spec];
};

const visitPath = (obj, segs, fn) => {
  if (obj === null || obj === undefined || typeof obj !== "object") return;
  const [head, ...rest] = segs;
  if (!rest.length) { fn(obj, head, obj[head]); return; }
  const next = obj[head];
  if (Array.isArray(next)) next.forEach((el) => visitPath(el, rest, fn));
  else visitPath(next, rest, fn);
};

const populatePath = async (Model, list, spec, lean) => {
  const r = resolvePath(Model.meta, spec.path);
  if (!r.f) throw Object.assign(new Error(`Cannot populate path \`${spec.path}\` because it is not in your schema. Set the \`strictPopulate\` option to false to override.`), { name: "StrictPopulateError" });
  const targetName = (typeof spec.model === "function" ? spec.model.modelName : spec.model) ?? r.leaf?.ref ?? r.f.ref;
  if (!targetName) return;
  const Target = getModel(targetName);
  const segs = spec.path.split(".");
  const ids = new Set();
  for (const d of list) visitPath(d, segs, (_c, _k, v) => (Array.isArray(v) ? v : [v]).forEach((x) => { if (x != null && isValidId(x)) ids.add(toId(x).toLowerCase()); }));
  if (!ids.size) return;
  let q = Target.find({ ...(spec.match ?? {}), _id: { $in: [...ids] } }, spec.select);
  if (spec.populate) q = q.populate(spec.populate);
  if (lean) q = q.lean();
  const found = await q;
  const byId = new Map(found.map((d) => [String(d._id).toLowerCase(), d]));
  const pick = (x) => (x == null ? x : byId.get(String(toId(x)).toLowerCase()) ?? null);
  for (const d of list) visitPath(d, segs, (c, k, v) => {
    if (v === undefined) return;
    c[k] = Array.isArray(v) ? v.map(pick).filter((x) => x != null) : pick(v);
  });
};

// Paths that do not overlap are fetched in parallel: each one is a round trip to the database.
const populateDocs = async (Model, docs, specs, lean) => {
  const list = (Array.isArray(docs) ? docs : [docs]).filter(Boolean);
  if (!list.length) return docs;
  const all = normalizePopulate(specs);
  const overlap = (a, b) => a === b || a.startsWith(`${b}.`) || b.startsWith(`${a}.`);
  if (all.length > 1 && all.every((s, i) => all.every((t, j) => i === j || !overlap(s.path, t.path)))) await Promise.all(all.map((spec) => populatePath(Model, list, spec, lean)));
  else for (const spec of all) await populatePath(Model, list, spec, lean);
  return docs;
};

// ---------------- documents ----------------
// Mongoose sub-document helpers on array elements (non-enumerable: invisible to JSON).
const decorateSubdoc = (el, arr) => {
  if (!el || typeof el !== "object" || Object.hasOwn(el, "toObject")) return el;
  const defs = {
    toObject: () => plain(el), toJSON: () => plain(el),
    id: { get: () => (el._id === undefined ? undefined : String(el._id)) },
    equals: (o) => sameId(el._id, o?._id ?? o),
    get: (path) => getIn(el, path),
    set: (path, v) => { if (isPlainObject(path)) Object.assign(el, path); else setIn(el, path, v); return el; },
    remove: () => { const i = arr.indexOf(el); if (i >= 0) arr.splice(i, 1); return el; },
    deleteOne: () => { const i = arr.indexOf(el); if (i >= 0) arr.splice(i, 1); return el; },
    parentArray: () => arr,
  };
  for (const [k, d] of Object.entries(defs)) Object.defineProperty(el, k, typeof d === "function" ? { value: d, enumerable: false, configurable: true, writable: true } : { ...d, enumerable: false, configurable: true });
  return el;
};

const decorateArrays = (Model, doc) => {
  for (const [k, f] of Object.entries(Model.meta.fields)) {
    const arr = doc[k];
    if (!Array.isArray(arr) || (f.k !== "docArray" && f.k !== "list")) continue;
    const defs = {
      id: { value: (x) => arr.find((e) => e && sameId(e._id, x)) ?? null },
      pull: { value: (...xs) => { const keep = arr.filter((e) => !xs.some((x) => (isPlainObject(x) && !x._id ? matches(e, x) : sameId(e?._id ?? e, x?._id ?? x) || e === x))); arr.splice(0, arr.length, ...keep); return arr; } },
      addToSet: { value: (...xs) => { for (const x of xs) if (!arr.some((e) => sameId(e?._id ?? e, x?._id ?? x) || e === x)) arr.push(x); return arr; } },
      remove: { value: (...xs) => arr.pull(...xs) },
      toObject: { value: () => plain(arr) },
    };
    if (f.k === "docArray") {
      arr.forEach((el) => decorateSubdoc(el, arr));
      defs.push = { value: (...items) => Array.prototype.push.apply(arr, castField(f, items, k).map((el) => decorateSubdoc(el, arr))) };
      defs.unshift = { value: (...items) => Array.prototype.unshift.apply(arr, castField(f, items, k).map((el) => decorateSubdoc(el, arr))) };
      defs.create = { value: (item) => decorateSubdoc(castField(f, [item], k)[0], arr) };
    }
    for (const [name, d] of Object.entries(defs)) Object.defineProperty(arr, name, { ...d, enumerable: false, configurable: true, writable: true });
  }
};

const makeDoc = (Model, data, { isNew = false } = {}) => {
  const doc = Object.create(Model.prototype);
  Object.assign(doc, data);
  STATE.set(doc, { isNew, orig: isNew ? null : normalizedFields(Model.meta, doc), version: doc.__v });
  decorateArrays(Model, doc);
  return doc;
};

// Schema toJSON/toObject transform support (docs are created with Object.create, so no #private members here).
const transformed = (doc, kind, options) => {
  const ret = plain(doc);
  const opt = doc.constructor.$schemaOptions?.[kind];
  const transform = options?.transform ?? opt?.transform;
  if (typeof transform !== "function") return ret;
  const r = transform(doc, ret, { ...(opt ?? {}), ...(options ?? {}) });
  return r === undefined ? ret : r;
};

class DocBase {
  get id() { return this._id === undefined ? undefined : String(this._id); }
  get isNew() { return STATE.get(this)?.isNew ?? false; }
  set isNew(v) { const s = STATE.get(this); if (s) s.isNew = v; }
  get $isNew() { return this.isNew; }
  get(path) { return path === "id" ? this.id : getIn(this, path); }
  set(path, value) {
    if (isPlainObject(path) || (path && typeof path === "object")) { for (const [k, v] of Object.entries(path)) this.set(k, v); return this; }
    const meta = this.constructor.meta;
    const r = resolvePath(meta, path);
    if (!r.f) return this; // strict
    if (!r.rest.length) this[r.top] = castField(r.f, value, path);
    else { if (!this[r.top] || typeof this[r.top] !== "object") this[r.top] = {}; setIn(this, path, value); }
    if (Array.isArray(this[r.top])) decorateArrays(this.constructor, this);
    return this;
  }
  isModified(path) {
    const s = STATE.get(this);
    if (!s || s.isNew) return true;
    const now = normalizedFields(this.constructor.meta, this);
    if (!path) return Object.keys(now).some((k) => now[k] !== s.orig[k]);
    return now[path.split(".")[0]] !== s.orig[path.split(".")[0]];
  }
  isDirectModified(path) { return this.isModified(path); }
  markModified() {}
  increment() { const s = STATE.get(this); if (s) s.increment = true; return this; }
  isSelected() { return true; }
  equals(other) { return sameId(this._id, other?._id ?? other); }
  toObject(options) { return transformed(this, "toObject", options); }
  toJSON(options) { return transformed(this, "toJSON", options); }
  validateSync() { try { validateDoc(this.constructor.modelName, this.constructor.meta, castDoc(this.constructor.meta, plain(this), { isNew: false }), this.isNew ? undefined : new Set(Object.keys(this))); return undefined; } catch (e) { return e; } }
  async validate() { const e = this.validateSync(); if (e) throw e; }
  async populate(spec, select) { await populateDocs(this.constructor, [this], normalizePopulate(spec, select), false); return this; }
  depopulate(path) { if (path && this[path] && typeof this[path] === "object") this[path] = Array.isArray(this[path]) ? this[path].map(toId) : toId(this[path]); return this; }
  populated(path) { const v = this[path]; return v && typeof v === "object" && !(v instanceof Date) ? (Array.isArray(v) ? v.map(toId) : toId(v)) : undefined; }
  async updateOne(update, options) { return this.constructor.updateOne({ _id: this._id }, update, options); }
  async deleteOne() {
    const M = this.constructor;
    await runHooks(M, "pre", "doc:deleteOne", this);
    await M.$call(() => db()[M.meta.delegate].delete({ where: { id: this._id } }));
    await runHooks(M, "post", "doc:deleteOne", this);
    return this;
  }
  async remove() { return this.deleteOne(); }
  async save() {
    const M = this.constructor, meta = M.meta, s = STATE.get(this);
    await runHooks(M, "pre", "validate", this);
    let data = castDoc(meta, plain(this), { isNew: false });
    if (s.isNew && !data._id) data._id = this._id ?? newId();
    validateDoc(M.modelName, meta, data, s.isNew ? undefined : new Set(Object.keys(this)));
    await runHooks(M, "post", "validate", this);
    await runHooks(M, "pre", "save", this);
    data = castDoc(meta, plain(this), { isNew: false });
    if (s.isNew) {
      const id = this._id ?? data._id ?? newId();
      const row = await M.$call(() => db()[meta.delegate].create({ data: { id, ...toData(meta, data, Object.keys(data)) }, omit: Object.fromEntries(Object.entries(meta.fields).filter(([k, f]) => f.hidden && this[k] === undefined).map(([k]) => [k, true])) }), { ...data, id });
      // keep in-memory values (incl. populated refs); take ids, timestamps and DB defaults from the row
      const fresh = rowToDoc(meta, row);
      for (const [k, v] of Object.entries(fresh)) if (this[k] === undefined || k === "_id" || k === "createdAt" || k === "updatedAt") this[k] = v;
      s.isNew = false;
    } else {
      const now = normalizedFields(meta, this);
      const changed = Object.keys(now).filter((k) => now[k] !== s.orig[k]);
      // Mongoose versioning: bump __v when array fields change
      if (changed.some((k) => ["list", "docArray"].includes(meta.fields[k]?.k)) && !changed.includes("__v")) { this.__v = (Number(this.__v) || 0) + 1; data.__v = this.__v; changed.push("__v"); }
      if (s.increment) {
        // doc.increment(): optimistic concurrency — only save if nobody bumped __v meanwhile
        const expected = Number(s.version) || 0;
        const r = await M.$call(() => db()[meta.delegate].updateMany({ where: { id: this._id, vkey: expected }, data: { ...toData(meta, data, changed.filter((k) => k !== "__v")), vkey: expected + 1 } }), data);
        if (!r.count) throw Object.assign(new Error(`No matching document found for id "${this._id}" version ${expected}`), { name: "VersionError", version: expected });
        this.__v = expected + 1;
        s.increment = false;
        if (meta.timestamps) this.updatedAt = new Date();
      } else if (changed.length) {
        const row = await M.$call(() => db()[meta.delegate].update({ where: { id: this._id }, data: toData(meta, data, changed), select: { id: true, ...(meta.timestamps ? { updatedAt: true } : {}) } }), data);
        if (row.updatedAt) this.updatedAt = row.updatedAt;
      }
    }
    decorateArrays(M, this);
    s.orig = normalizedFields(meta, this);
    s.version = this.__v;
    await runHooks(M, "post", "save", this);
    return this;
  }
}

// ---------------- queries ----------------
class Query {
  constructor(Model, op, { filter = {}, projection, options = {}, update, field, none = false } = {}) {
    this.model = Model;
    this.op = op;
    this._filter = filter ?? {};
    this._proj = projection ? parseProjection(projection) : null;
    this._opts = { ...(options ?? {}) };
    this._update = update;
    this._field = field;
    this._pop = [];
    this._lean = !!this._opts.lean;
    this._none = none;
    if (this._opts.populate) this._pop.push(...normalizePopulate(this._opts.populate));
    if (this._opts.projection || this._opts.select || this._opts.fields) this.select(this._opts.projection ?? this._opts.select ?? this._opts.fields);
  }
  populate(path, select, model, match) {
    if (typeof path === "string" && (select || model || match)) this._pop.push(...normalizePopulate(path, select).map((s) => ({ ...s, ...(model ? { model } : {}), ...(match ? { match } : {}) })));
    else this._pop.push(...normalizePopulate(path));
    return this;
  }
  select(p) { this._proj = mergeProjection(this._proj, p); return this; }
  projection(p) { return p === undefined ? this._proj : this.select(p); }
  sort(s) { this._opts.sort = s; return this; }
  skip(n) { this._opts.skip = n; return this; }
  limit(n) { this._opts.limit = n; return this; }
  lean(v = true) { this._lean = v !== false; return this; }
  where(a, b) { if (typeof a === "string") this._filter[a] = b; else Object.assign(this._filter, a); return this; }
  and(conds) { (this._filter.$and ??= []).push(...conds); return this; }
  or(conds) { (this._filter.$and ??= []).push({ $or: conds }); return this; }
  setOptions(o = {}) { Object.assign(this._opts, o); if (o.lean) this._lean = true; return this; }
  session() { return this; }
  hint() { return this; } collation() { return this; } maxTimeMS() { return this; } read() { return this; } comment() { return this; }
  allowDiskUse() { return this; } batchSize() { return this; } readConcern() { return this; } writeConcern() { return this; } setQuery(q) { this._filter = q; return this; }
  orFail(err) { this._orFail = err ?? true; return this; }
  countDocuments(f) { this.op = "countDocuments"; if (f) Object.assign(this._filter, f); return this; }
  distinct(field, f) { this.op = "distinct"; this._field = field; if (f) Object.assign(this._filter, f); return this; }
  getFilter() { return this._filter; } getQuery() { return this._filter; } getUpdate() { return this._update; } getOptions() { return this._opts; }
  then(a, b) { return this.exec().then(a, b); }
  catch(b) { return this.exec().catch(b); }
  finally(f) { return this.exec().finally(f); }
  get [Symbol.toStringTag]() { return "Query"; }
  // query-middleware helpers (this = Query inside schema.pre('updateOne', ...))
  setUpdate(u) { this._update = u; return this; }
  set(path, value) { if (isPlainObject(path)) { for (const [k, v] of Object.entries(path)) this.set(k, v); return this; } this._update ??= {}; (this._update.$set ??= {})[path] = value; return this; }
  get(path) { return this._update?.$set?.[path] ?? this._update?.[path]; }
  get model() { return this._model; }
  set model(m) { this._model = m; }
  async exec() {
    const hookName = this.op === "findOne" && this._none ? "findOne" : this.op;
    await runHooks(this.model, "pre", hookName, this);
    const res = await this.#run();
    for (const fn of this.model.$hooks[`post:${hookName}`] ?? []) await fn.call(this, res);
    if (this._orFail && (res === null || res === undefined || (this.op.startsWith("update") && res.matchedCount === 0) || (this.op.startsWith("delete") && res.deletedCount === 0))) {
      if (typeof this._orFail === "function") throw this._orFail();
      if (this._orFail instanceof Error) throw this._orFail;
      throw Object.assign(new Error(`No document found for query "${JSON.stringify(this._filter)}" on model "${this.model.modelName}"`), { name: "DocumentNotFoundError" });
    }
    return res;
  }

  get #meta() { return this.model.meta; }
  get #delegate() { return db()[this.model.meta.delegate]; }
  /**
   * Prisma where for this query. Parts SQL cannot express ($expr, complex regex, $size n, ...) are
   * evaluated in memory on the rows matched by the translatable part, then pinned by id.
   */
  async #where() {
    const meta = this.#meta;
    try { return toWhere(meta, this._filter); } catch (e) { if (!(e instanceof UnsupportedQueryError)) throw e; }
    const sqlPart = {}, residual = {};
    for (const [k, v] of Object.entries(this._filter)) {
      try { toWhere(meta, { [k]: v }); sqlPart[k] = v; } catch (e) { if (!(e instanceof UnsupportedQueryError)) throw e; residual[k] = v; }
    }
    const base = toWhere(meta, sqlPart);
    const rows = await this.model.$call(() => this.#delegate.findMany({ where: base }));
    const ids = rows.map((r) => rowToDoc(meta, r)).filter((d) => Object.entries(residual).every(([k, v]) => (k === "$expr" ? ![false, null, undefined, 0].includes(evalExpr(v, d)) : matches(d, { [k]: v })))).map((d) => d._id);
    return { AND: [base, { id: { in: ids } }] };
  }
  #wrap(docs) { return this._lean ? docs : docs.map((d) => makeDoc(this.model, d)); }
  async #finish(rows, exposeId, strip, pick) {
    const docs = rows.map((r) => rowToDoc(this.#meta, r, exposeId, strip, pick));
    if (this._pop.length) await populateDocs(this.model, docs, this._pop, this._lean);
    return this.#wrap(docs);
  }
  #returnNew() { return this._opts.new === true || this._opts.returnDocument === "after" || this._opts.returnOriginal === false; }

  async #run() {
    if (this._none) return this.op === "find" ? [] : null;
    const M = this.model, meta = this.#meta;
    switch (this.op) {
      case "find": case "findOne": {
        const where = (await this.#where());
        const { args, exposeId, strip, pick } = projectionArgs(meta, this._proj);
        const base = { where, orderBy: toOrderBy(meta, this._opts.sort), ...args };
        if (this.op === "findOne") {
          const row = await M.$call(() => this.#delegate.findFirst({ ...base, ...(this._opts.skip ? { skip: this._opts.skip } : {}) }));
          return row ? (await this.#finish([row], exposeId, strip, pick))[0] : null;
        }
        const take = this._opts.limit ? Math.abs(this._opts.limit) : undefined;
        const rows = await M.$call(() => this.#delegate.findMany({ ...base, ...(this._opts.skip ? { skip: this._opts.skip } : {}), ...(take ? { take } : {}) }));
        return this.#finish(rows, exposeId, strip, pick);
      }
      case "countDocuments": { const where = await this.#where(); return M.$call(() => this.#delegate.count({ where })); }
      case "estimatedDocumentCount": return M.$call(() => this.#delegate.count());
      case "exists": {
        const where = await this.#where();
        const row = await M.$call(() => this.#delegate.findFirst({ where, select: { id: true } }));
        return row ? { _id: row.id } : null;
      }
      case "distinct": {
        const r = resolvePath(meta, this._field);
        if (!r.f) return [];
        const where = await this.#where();
        const rows = await M.$call(() => this.#delegate.findMany({ where, select: { [r.top]: true } }));
        const seen = new Map();
        for (const row of rows) {
          const v = r.rest.length ? (Array.isArray(row[r.top]) ? row[r.top].map((e) => getIn(e, r.rest.join("."))) : getIn(row[r.top], r.rest.join("."))) : row[r.top];
          for (const x of Array.isArray(v) ? v : [v]) if (x !== undefined && x !== null) seen.set(x instanceof Date ? x.getTime() : JSON.stringify(x), x);
        }
        return [...seen.values()];
      }
      case "updateOne": case "updateMany": case "findOneAndUpdate": case "replaceOne": return this.#update();
      case "deleteOne": case "deleteMany": case "findOneAndDelete": return this.#delete();
      default: throw new UnsupportedQueryError(`query op ${this.op}`);
    }
  }

  #upsertSeed() {
    const seed = {};
    const take = (f) => {
      for (const [k, v] of Object.entries(f ?? {})) {
        if (k === "$and") v.forEach(take);
        else if (k.startsWith("$")) continue;
        else if (isPlainObject(v) && Object.keys(v).every((x) => x.startsWith("$"))) { if ("$eq" in v) setIn(seed, k, v.$eq); }
        else if (!(v instanceof RegExp)) setIn(seed, k, v);
      }
    };
    take(this._filter);
    return seed;
  }

  async #upsert(upd) {
    const M = this.model, meta = this.#meta;
    const doc = castDoc(meta, this.#upsertSeed(), { isNew: true });
    applyUpdate(meta, doc, upd, { isNew: true, filter: this._filter, arrayFilters: this._opts.arrayFilters });
    const id = doc._id ?? newId();
    const row = await M.$call(() => db()[meta.delegate].create({ data: { id, ...toData(meta, doc, Object.keys(doc)) } }), { ...doc, id });
    return row;
  }

  async #rmw(id, upd, where) {
    const M = this.model, meta = this.#meta;
    return withTransaction(async (tx) => {
      await tx.$queryRawUnsafe(`SELECT 1 FROM "${meta.table}" WHERE "_id" = $1 FOR UPDATE`, id);
      const row = await tx[meta.delegate].findFirst({ where: { AND: [where, { id }] } });
      if (!row) return null;
      const before = rowToDoc(meta, structuredClone(row));
      const doc = rowToDoc(meta, structuredClone(row));
      const touched = applyUpdate(meta, doc, upd, { filter: this._filter, arrayFilters: this._opts.arrayFilters });
      const changed = [...touched].filter((k) => JSON.stringify(doc[k] ?? null) !== JSON.stringify(before[k] ?? null));
      const after = changed.length ? await M.$call(() => tx[meta.delegate].update({ where: { id }, data: toData(meta, doc, changed) }), doc) : row;
      return { before: row, after, changed: changed.length > 0 };
    });
  }

  async #update() {
    const M = this.model, meta = this.#meta;
    const upd = this.op === "replaceOne" ? { $set: this._update } : normalizeUpdate(this._update ?? {});
    const where = (await this.#where());
    const native = nativeData(meta, upd);
    const result = (matched, modified, upsertedId = null) => ({ acknowledged: true, matchedCount: matched, modifiedCount: modified, upsertedId, upsertedCount: upsertedId ? 1 : 0 });

    if (this.op === "updateMany") {
      if (native && !this._opts.upsert) {
        const r = await M.$call(() => this.#delegate.updateMany({ where, data: fixNativeJson(meta, native) }));
        return result(r.count, r.count);
      }
      const ids = (await M.$call(() => this.#delegate.findMany({ where, select: { id: true } }))).map((r) => r.id);
      if (!ids.length && this._opts.upsert) { const row = await this.#upsert(upd); return result(0, 0, row.id); }
      let modified = 0;
      for (const id of ids) { const r = await this.#rmw(id, upd, where); if (r?.changed) modified++; }
      return result(ids.length, modified);
    }

    const proj = this._proj;
    const out = async (row) => {
      if (this.op !== "findOneAndUpdate") return row;
      if (!row) return null;
      const doc = projectDoc(meta, rowToDoc(meta, row), proj);
      if (this._pop.length) await populateDocs(M, [doc], this._pop, this._lean);
      return this.#wrap([doc])[0];
    };

    for (let attempt = 0; attempt < 5; attempt++) {
      const target = await M.$call(() => this.#delegate.findFirst({ where, orderBy: toOrderBy(meta, this._opts.sort), select: { id: true } }));
      if (!target) {
        if (!this._opts.upsert) return this.op === "findOneAndUpdate" ? null : result(0, 0);
        try {
          const row = await this.#upsert(upd);
          return this.op === "findOneAndUpdate" ? out(this.#returnNew() ? row : null) : result(0, 0, row.id);
        } catch (e) { if (e?.code === 11000 && attempt < 4) continue; throw e; }
      }
      if (native) {
        const before = this.op === "findOneAndUpdate" && !this.#returnNew() ? await this.#delegate.findUnique({ where: { id: target.id } }) : null;
        const r = await M.$call(() => this.#delegate.updateMany({ where: { AND: [where, { id: target.id }] }, data: fixNativeJson(meta, { ...native }) }));
        if (r.count === 0) continue; // lost a race; pick the next matching row
        if (this.op !== "findOneAndUpdate") return result(1, 1);
        return out(this.#returnNew() ? await this.#delegate.findUnique({ where: { id: target.id } }) : before);
      }
      const r = await this.#rmw(target.id, upd, where);
      if (!r) continue;
      if (this.op !== "findOneAndUpdate") return result(1, r.changed ? 1 : 0);
      return out(this.#returnNew() ? r.after : r.before);
    }
    return this.op === "findOneAndUpdate" ? null : result(0, 0);
  }

  async #delete() {
    const M = this.model, meta = this.#meta;
    const where = (await this.#where());
    if (this.op === "deleteMany") {
      const r = await M.$call(() => this.#delegate.deleteMany({ where }));
      return { acknowledged: true, deletedCount: r.count };
    }
    const row = await M.$call(() => this.#delegate.findFirst({ where, orderBy: toOrderBy(meta, this._opts.sort) }));
    if (!row) return this.op === "findOneAndDelete" ? null : { acknowledged: true, deletedCount: 0 };
    const r = await M.$call(() => this.#delegate.deleteMany({ where: { id: row.id } }));
    if (this.op !== "findOneAndDelete") return { acknowledged: true, deletedCount: r.count };
    if (!r.count) return null;
    const doc = projectDoc(meta, rowToDoc(meta, row), this._proj);
    if (this._pop.length) await populateDocs(M, [doc], this._pop, this._lean);
    return this.#wrap([doc])[0];
  }
}

// ---------------- model factory ----------------
const idFilter = (id) => ({ _id: id });

export function pgModel(name, opts = {}) {
  if (registry.has(name) && !opts.replace) {
    const existing = registry.get(name);
    if (opts.hooks || opts.methods || opts.statics) extendModel(existing, opts);
    return existing;
  }
  const meta = getMeta(name);
  const Model = class extends DocBase {
    constructor(data = {}) {
      super();
      const cast = castDoc(meta, plain(data ?? {}), { isNew: true });
      cast._id ??= newId();
      return makeDoc(new.target, { _id: cast._id, ...cast }, { isNew: true });
    }
  };
  Object.defineProperty(Model, "name", { value: name });
  Object.assign(Model, {
    modelName: name,
    meta,
    $hooks: {},
  });
  // Minimal native-driver style collection (raw docs, no hooks/validation), for code that bypasses Mongoose.
  Model.collection = {
    name: meta.table, collectionName: meta.table,
    findOne: (filter = {}, opts = {}) => Model.findOne(filter, opts.projection).lean(),
    find: (filter = {}, opts = {}) => { const q = Model.find(filter, opts.projection).lean(); if (opts.sort) q.sort(opts.sort); if (opts.limit) q.limit(opts.limit); return { toArray: () => q.exec(), sort(s) { q.sort(s); return this; }, limit(n) { q.limit(n); return this; }, project(p) { q.select(p); return this; } }; },
    countDocuments: (filter = {}) => Model.countDocuments(filter).exec(),
    insertOne: async (doc) => { const [d] = await Model.insertMany([doc], { lean: true }); return { acknowledged: true, insertedId: d._id }; },
    insertMany: async (docs) => { const ds = await Model.insertMany(docs, { lean: true }); return { acknowledged: true, insertedCount: ds.length, insertedIds: Object.fromEntries(ds.map((d, i) => [i, d._id])) }; },
    updateOne: (f, u, o) => Model.updateOne(f, u, o).exec(),
    updateMany: (f, u, o) => Model.updateMany(f, u, o).exec(),
    deleteOne: (f) => Model.deleteOne(f).exec(),
    deleteMany: (f) => Model.deleteMany(f).exec(),
    findOneAndUpdate: async (f, u, o = {}) => { const r = await Model.findOneAndUpdate(f, u, { ...o, new: o.returnDocument === "after" }).lean(); return o.includeResultMetadata ? { value: r } : r; },
    aggregate: (p) => ({ toArray: () => Model.aggregate(p).exec() }),
    createIndex: async () => "", dropIndex: async () => undefined, indexes: async () => [],
  };
  Object.defineProperty(Model, "prisma", { get: () => db()[meta.delegate] });

  Model.$call = async (fn, data = {}) => { try { return await fn(); } catch (e) { throw translateError(e, { table: meta.table, data }); } };
  Model.where = (filter) => toWhere(meta, filter);
  Model.pre = (event, maybeOpts, fn) => { const f = typeof maybeOpts === "function" ? maybeOpts : fn; for (const e of [].concat(event)) (Model.$hooks[`pre:${e}`] ??= []).push(f); return Model; };
  Model.post = (event, maybeOpts, fn) => { const f = typeof maybeOpts === "function" ? maybeOpts : fn; for (const e of [].concat(event)) (Model.$hooks[`post:${e}`] ??= []).push(f); return Model; };

  Model.find = (filter, projection, options) => new Query(Model, "find", { filter, projection, options });
  Model.findOne = (filter, projection, options) => new Query(Model, "findOne", { filter, projection, options });
  Model.findById = (id, projection, options) => new Query(Model, "findOne", { filter: idFilter(id), projection, options, none: id === undefined || id === null });
  Model.countDocuments = (filter) => new Query(Model, "countDocuments", { filter });
  Model.count = Model.countDocuments;
  Model.estimatedDocumentCount = () => new Query(Model, "estimatedDocumentCount");
  Model.exists = (filter) => new Query(Model, "exists", { filter });
  Model.distinct = (field, filter) => new Query(Model, "distinct", { field, filter });
  Model.updateOne = (filter, update, options) => new Query(Model, "updateOne", { filter, update, options });
  Model.updateMany = (filter, update, options) => new Query(Model, "updateMany", { filter, update, options });
  Model.replaceOne = (filter, doc, options) => new Query(Model, "replaceOne", { filter, update: doc, options });
  Model.findOneAndUpdate = (filter, update, options) => new Query(Model, "findOneAndUpdate", { filter, update, options });
  Model.findByIdAndUpdate = (id, update, options) => new Query(Model, "findOneAndUpdate", { filter: idFilter(id), update, options, none: id == null });
  Model.deleteOne = (filter) => new Query(Model, "deleteOne", { filter });
  Model.deleteMany = (filter) => new Query(Model, "deleteMany", { filter });
  Model.findOneAndDelete = (filter, options) => new Query(Model, "findOneAndDelete", { filter, options });
  Model.findByIdAndDelete = (id, options) => new Query(Model, "findOneAndDelete", { filter: idFilter(id), options, none: id == null });
  Model.findOneAndRemove = Model.findOneAndDelete;
  Model.findByIdAndRemove = Model.findByIdAndDelete;

  // create(doc) -> doc; create([docs], options) -> docs (options such as { session } are ignored)
  Model.create = async (input) => {
    const many = Array.isArray(input);
    const out = [];
    for (const item of many ? input : [input]) { const d = new Model(item); await d.save(); out.push(d); }
    return many ? out : out[0];
  };
  Model.insertMany = async (items, options = {}) => {
    const arr = Array.isArray(items) ? items : [items];
    const docs = arr.map((item) => {
      const data = castDoc(meta, plain(item), { isNew: true });
      data._id ??= newId();
      validateDoc(name, meta, data);
      return data;
    });
    if (!docs.length) return [];
    const rows = await Model.$call(() => db()[meta.delegate].createManyAndReturn({ data: docs.map((d) => ({ id: d._id, ...toData(meta, d, Object.keys(d)) })), ...projectionArgs(meta, null).args }), docs[0]);
    const res = rows.map((r) => rowToDoc(meta, r));
    return options.lean || options.rawResult ? res : res.map((d) => makeDoc(Model, d));
  };
  Model.bulkWrite = async (ops = []) => withTransaction(async () => {
    const res = { insertedCount: 0, matchedCount: 0, modifiedCount: 0, deletedCount: 0, upsertedCount: 0 };
    for (const op of ops) {
      const [kind, b] = Object.entries(op)[0];
      if (kind === "insertOne") { await Model.create(b.document); res.insertedCount++; }
      else if (kind === "updateOne" || kind === "updateMany") { const r = await Model[kind](b.filter, b.update, { upsert: b.upsert, arrayFilters: b.arrayFilters }); res.matchedCount += r.matchedCount; res.modifiedCount += r.modifiedCount; res.upsertedCount += r.upsertedCount; }
      else if (kind === "replaceOne") { const r = await Model.replaceOne(b.filter, b.replacement, { upsert: b.upsert }); res.matchedCount += r.matchedCount; res.modifiedCount += r.modifiedCount; }
      else if (kind === "deleteOne" || kind === "deleteMany") { const r = await Model[kind](b.filter); res.deletedCount += r.deletedCount; }
      else throw new UnsupportedQueryError(`bulkWrite op ${kind}`);
    }
    return res;
  });
  Model.populate = async (docs, spec) => populateDocs(Model, docs, spec, !((Array.isArray(docs) ? docs[0] : docs) instanceof DocBase));
  Model.hydrate = (obj) => makeDoc(Model, rowToDoc(meta, { ...obj, id: obj._id ?? obj.id }));
  // Leading $match runs in SQL; remaining stages run in memory (see aggregate.js).
  Model.aggregate = (pipeline = []) => new Aggregate((p) => runPipeline(p, {
    toWhere: (filter) => toWhere(meta, filter),
    fetch: async (where, fields) => {
      // load only the columns the pipeline reads (null = whole documents)
      const select = fields ? Object.fromEntries([["id", true], ...[...fields].filter((f) => meta.fields[f]).map((f) => [meta.fields[f].col ?? f, true])]) : undefined;
      return (await Model.$call(() => db()[meta.delegate].findMany({ ...(where ? { where } : {}), ...(select ? { select } : {}) }))).map((r) => rowToDoc(meta, r));
    },
    lookup: async (from, filter) => {
      const target = modelNameForTable(from);
      if (!target) throw new UnsupportedQueryError(`$lookup from unknown collection "${from}"`);
      const T = getModel(target);
      return (await T.$call(() => db()[T.meta.delegate].findMany({ where: toWhere(T.meta, filter) }))).map((r) => rowToDoc(T.meta, r));
    },
  }), pipeline);
  Model.watch = () => { throw new UnsupportedQueryError(`${name}.watch() (change streams)`); };
  Model.init = async () => Model;
  Model.syncIndexes = async () => [];
  Model.createIndexes = async () => undefined;
  Model.ensureIndexes = async () => undefined;
  Model.startSession = startSession;

  extendModel(Model, opts);
  registry.set(name, Model);
  return Model;
}

function extendModel(Model, { hooks = {}, methods = {}, statics = {} } = {}) {
  for (const [k, fn] of Object.entries(methods)) Object.defineProperty(Model.prototype, k, { value: fn, enumerable: false, configurable: true, writable: true });
  for (const [k, fn] of Object.entries(statics)) Model[k] = fn.bind(Model);
  const map = { preSave: ["pre", "save"], postSave: ["post", "save"], preValidate: ["pre", "validate"], postValidate: ["post", "validate"], preDeleteOne: ["pre", "doc:deleteOne"], postDeleteOne: ["post", "doc:deleteOne"] };
  for (const [k, fns] of Object.entries(hooks)) {
    const [phase, event] = map[k] ?? k.split(":");
    for (const fn of [].concat(fns)) (Model.$hooks[`${phase}:${event}`] ??= []).push(fn);
  }
}

/** Registered model, or a plain one created from meta on first use (for populate targets). */
export const getModel = (name) => registry.get(name) ?? (hasMeta(name) ? pgModel(name) : (() => { throw new Error(`pg: unknown model ${name}`); })());
export const registeredModels = () => [...registry.keys()];
