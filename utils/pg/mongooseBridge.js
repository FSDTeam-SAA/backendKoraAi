// Routes every `mongoose.model(name, schema)` call to a Postgres-backed pgModel, so the existing
// model files and controllers run on Supabase without being rewritten. The Mongoose Schema object is
// still built (it is only metadata); its hooks, methods, statics and toJSON/toObject options are
// copied onto the pg model. Import ./register.js BEFORE any model file is imported.
import mongoose from "mongoose";
import { startSession, withTransaction } from "./client.js";
import { getModel, pgModel } from "./model.js";

const DOC_EVENTS = new Set(["save", "validate", "init"]);
// Mongoose's own middleware (timestamps, subdocs, sharding, sessions, validation): the pg kit does this itself.
const INTERNAL = /^(validateBeforeSave|saveSubdocs|timestamps|_setTimestamps|sharding|trackTransaction|removeSubdocs|_applyCustomWhere)/;

/** Copy Mongoose schema middleware (Kareem hooks) into pgModel hook keys. */
const hooksFromSchema = (schema) => {
  const out = {};
  const add = (phase, name, entry) => {
    const { fn } = entry;
    if (typeof fn !== "function" || INTERNAL.test(fn.name)) return;
    let key;
    if (DOC_EVENTS.has(name)) key = `${phase}:${name}`;
    else if (name === "deleteOne" || name === "updateOne") key = entry.document === true && entry.query !== true ? `${phase}:doc:${name}` : `${phase}:${name}`;
    else key = `${phase}:${name}`;
    (out[key] ??= []).push(fn);
  };
  const hooks = schema.s?.hooks;
  for (const [name, list] of hooks?._pres ?? []) for (const e of list) add("pre", name, e);
  for (const [name, list] of hooks?._posts ?? []) for (const e of list) add("post", name, e);
  return out;
};

export const pgFromSchema = (name, schema) => {
  const M = pgModel(name);
  const hooks = hooksFromSchema(schema);
  for (const [key, fns] of Object.entries(hooks)) (M.$hooks[key] ??= []).push(...fns);
  for (const [k, fn] of Object.entries(schema.methods ?? {})) if (typeof fn === "function") Object.defineProperty(M.prototype, k, { value: fn, enumerable: false, configurable: true, writable: true });
  for (const [k, fn] of Object.entries(schema.statics ?? {})) if (typeof fn === "function") M[k] = fn.bind(M);
  for (const [k, v] of Object.entries(schema.virtuals ?? {})) {
    if (k === "id" || !v.getters?.length) continue;
    Object.defineProperty(M.prototype, k, { get() { return v.getters.reduce((val, g) => g.call(this, val, v, this), undefined); }, configurable: true, enumerable: false });
  }
  M.schema = schema;
  M.$schemaOptions = { toJSON: schema.options?.toJSON, toObject: schema.options?.toObject };
  return M;
};

let installed = false;
export const installMongooseBridge = () => {
  if (installed) return;
  installed = true;
  mongoose.model = function model(name, schema) {
    if (typeof name === "function") name = name.modelName;
    if (!schema) return mongoose.models[name] ?? getModel(name);
    if (mongoose.models[name]) return mongoose.models[name];
    const M = pgFromSchema(name, schema instanceof mongoose.Schema ? schema : new mongoose.Schema(schema));
    mongoose.models[name] = M;
    return M;
  };
  mongoose.startSession = startSession;
  mongoose.connection.transaction = (fn, options) => withTransaction(async () => fn(await startSession()), options);
  mongoose.connection.startSession = startSession;
  mongoose.__pgBridge = true;
};
