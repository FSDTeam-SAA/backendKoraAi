// Emits prisma/meta.json: per-model field metadata the Postgres compatibility kit (utils/pg) needs
// to behave like Mongoose (casting, setters, validation, hidden fields, populate targets, subdoc _id).
// Run together with generate-schema.js (npm run prisma:schema).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mongoose from "mongoose";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
for (const f of fs.readdirSync(path.join(root, "model")).filter((f) => f.endsWith(".js")).sort()) {
  await import(pathToFileURL(path.join(root, "model", f)).href);
}
await import(pathToFileURL(path.join(root, "utils/businessTaskWorkflow.js")).href);

const TYPE = { String: "String", Number: "Float", Date: "DateTime", Boolean: "Boolean", ObjectId: "OID", ObjectID: "OID", Buffer: "Bytes", Decimal128: "Decimal", BigInt: "BigInt", UUID: "String" };
const typeOf = (st) => TYPE[st?.instance] ?? "Json";

const literal = (d) => {
  if (d === undefined || d === null) return undefined;
  if (d === Date.now) return { now: true };
  if (typeof d === "function") { try { const v = d(); return v === undefined || typeof v === "function" ? undefined : { v: JSON.parse(JSON.stringify(v)) }; } catch { return undefined; } }
  return { v: JSON.parse(JSON.stringify(d)) };
};

// Validators with their (template) messages, Mongoose-style.
const rules = (st) => {
  const o = st.options || {};
  const r = {};
  for (const v of st.validators || []) {
    const msg = typeof v.message === "string" ? v.message : undefined;
    if (v.type === "required") {
      if (typeof o.required === "function" || (Array.isArray(o.required) && typeof o.required[0] === "function")) r.reqFn = true;
      else r.req = msg ?? "Path `{PATH}` is required.";
    } else if (v.type === "enum") r.enum = { values: (v.enumValues || o.enum || []).filter((e) => e !== null && e !== undefined), msg };
    else if (v.type === "min") r.min = { v: v.min ?? (Array.isArray(o.min) ? o.min[0] : o.min), msg };
    else if (v.type === "max") r.max = { v: v.max ?? (Array.isArray(o.max) ? o.max[0] : o.max), msg };
    else if (v.type === "minlength") r.minlength = { v: v.minlength ?? (Array.isArray(o.minlength) ? o.minlength[0] : o.minlength), msg };
    else if (v.type === "maxlength") r.maxlength = { v: v.maxlength ?? (Array.isArray(o.maxlength) ? o.maxlength[0] : o.maxlength), msg };
    else if (v.type === "regexp") r.match = { src: v.regexp?.source, flags: v.regexp?.flags, msg };
    else if (v.type === "user defined") r.custom = true;
  }
  if (o.lowercase) r.lc = true;
  if (o.uppercase) r.uc = true;
  if (o.trim) r.trim = true;
  if (o.select === false) r.hidden = true;
  if (o.unique) r.unique = true;
  return r;
};

const subMeta = (schema) => {
  const fields = {};
  for (const [p, st] of Object.entries(schema.paths)) {
    if (p === "_id" || p === "__v") continue;
    const f = { t: st.instance === "Array" ? "List" : typeOf(st) };
    const d = literal(st.options?.default);
    if (d) f.def = d;
    if (st.options?.ref) f.ref = st.options.ref;
    fields[p] = f;
  }
  return { id: schema.options._id !== false && !!schema.paths._id, fields };
};

const models = {};
for (const name of mongoose.modelNames().sort()) {
  const m = mongoose.model(name);
  const schema = m.schema;
  const fields = {};
  const groups = {};
  for (const [p, st] of Object.entries(schema.paths)) {
    if (p === "_id" || p === "__v") continue;
    if (p.includes(".")) {
      const g = p.split(".")[0];
      (groups[g] ??= { k: "group", t: "Json", paths: {} }).paths[p.slice(g.length + 1)] = { t: typeOf(st), ...rules(st), ...(literal(st.options?.default) ? { def: literal(st.options.default) } : {}), ...(st.options?.ref ? { ref: st.options.ref } : {}) };
      continue;
    }
    const base = rules(st);
    const topDef = literal(st.options?.default);
    if (topDef) base.def = topDef;
    if (st.instance === "Array") {
      const isDocArray = !!(st.$isMongooseDocumentArray || st.schema);
      const caster = st.embeddedSchemaType || st.caster;
      if (isDocArray) fields[p] = { k: "docArray", t: "Json", sub: subMeta(st.schema), ...base };
      else {
        const t = typeOf(caster);
        fields[p] = t === "Json" ? { k: "json", t: "Json", ...base } : { k: "list", t, ...(caster?.options?.ref ? { ref: caster.options.ref } : {}), ...base };
      }
      continue;
    }
    if (st.instance === "Embedded" || st.instance === "Subdocument") { fields[p] = { k: "doc", t: "Json", sub: subMeta(st.schema), ...base }; continue; }
    const t = typeOf(st);
    fields[p] = { k: t === "Json" ? "json" : "scalar", t, ...(st.options?.ref && typeof st.options.ref === "string" ? { ref: st.options.ref } : {}), ...base };
  }
  for (const [g, v] of Object.entries(groups)) if (!fields[g]) fields[g] = v;
  fields.__v = { k: "scalar", t: "Int", col: "vkey", def: { v: 0 } }; // Mongoose version key
  const textFields = schema.indexes().flatMap(([keys]) => Object.entries(keys).filter(([, v]) => v === "text").map(([k]) => k));
  models[name] = {
    ...(textFields.length ? { textFields } : {}),
    delegate: name[0].toLowerCase() + name.slice(1),
    table: m.collection.collectionName,
    timestamps: !!schema.options.timestamps,
    strict: schema.options.strict !== false,
    fields,
  };
}

fs.writeFileSync(path.join(root, "prisma/meta.json"), JSON.stringify({ generatedFrom: "mongoose", models }, null, 1));
const hidden = Object.entries(models).flatMap(([n, m]) => Object.entries(m.fields).filter(([, f]) => f.hidden).map(([f]) => `${n}.${f}`));
const nonStrict = Object.entries(models).filter(([, m]) => !m.strict).map(([n]) => n);
console.log(`meta: models=${Object.keys(models).length} hidden=[${hidden.join(", ")}] nonStrict=[${nonStrict.join(", ")}]`);
process.exit(0);
