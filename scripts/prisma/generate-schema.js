// Generates prisma/schema.prisma from the registered Mongoose models.
// Run: node scripts/prisma/generate-schema.js
// Mongoose stays the source of truth until every module is ported; re-run after model changes.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import mongoose from "mongoose";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const modelDir = path.join(root, "model");
const extraModules = ["utils/businessTaskWorkflow.js"];

for (const f of fs.readdirSync(modelDir).filter((f) => f.endsWith(".js")).sort()) {
  await import(pathToFileURL(path.join(modelDir, f)).href);
}
for (const f of extraModules) await import(pathToFileURL(path.join(root, f)).href);

const names = mongoose.modelNames().sort();
const exists = new Set(names);
const report = { models: names.length, renamedFields: [], unknownRefs: [], skippedIndexes: [], partialIndexes: [], functionDefaults: [], unknownTypes: [] };

const ID = "String @id @default(dbgenerated(\"generate_object_id()\")) @db.VarChar(24)";
const FK = "@db.VarChar(24)";
const VALID = /^[A-Za-z][A-Za-z0-9_]*$/;

const safeName = (model, name) => {
  if (VALID.test(name) && name !== "id") return { name, map: null };
  let n = name.replace(/[^A-Za-z0-9_]/g, "_").replace(/^_+/, "");
  if (!n || !/^[A-Za-z]/.test(n)) n = `f_${n}`;
  if (n === "id") n = "id_";
  report.renamedFields.push(`${model}.${name} -> ${n}`);
  return { name: n, map: name };
};

const lit = (v) => (typeof v === "string" ? JSON.stringify(v) : String(v));

const scalarOf = (st) => {
  switch (st?.instance) {
    case "String": return "String";
    case "Number": return "Float";
    case "Date": return "DateTime";
    case "Boolean": return "Boolean";
    case "ObjectId": case "ObjectID": return "OID";
    case "Buffer": return "Bytes";
    case "Decimal128": return "Decimal";
    case "BigInt": return "BigInt";
    case "UUID": return "String";
    case "Mixed": case "Map": case "Embedded": case "Subdocument": return "Json";
    default: return null;
  }
};

// Mongo partial filter -> SQL WHERE (simple shapes only)
const sqlVal = (v) => (typeof v === "string" ? `'${v.replace(/'/g, "''")}'` : typeof v === "boolean" ? (v ? "TRUE" : "FALSE") : String(v));
const partialToSql = (pfe, col) => {
  const parts = [];
  for (const [k, cond] of Object.entries(pfe)) {
    const c = `"${col(k)}"`;
    if (cond && typeof cond === "object" && !Array.isArray(cond)) {
      for (const [op, v] of Object.entries(cond)) {
        if (op === "$type" || (op === "$exists" && v === true)) parts.push(`${c} IS NOT NULL`);
        else if (op === "$in") parts.push(`${c} IN (${v.map(sqlVal).join(", ")})`);
        else if (op === "$gt") parts.push(`${c} > ${sqlVal(v)}`);
        else if (op === "$gte") parts.push(`${c} >= ${sqlVal(v)}`);
        else if (op === "$eq") parts.push(`${c} = ${sqlVal(v)}`);
        else return null;
      }
    } else parts.push(cond === null ? `${c} IS NULL` : `${c} = ${sqlVal(cond)}`);
  }
  return parts.join(" AND ");
};

const backRelations = new Map(names.map((n) => [n, []]));
const out = new Map();
const partialSql = [];

for (const name of names) {
  const m = mongoose.model(name);
  const schema = m.schema;
  const table = m.collection.collectionName;
  const lines = [];
  const scalarCols = new Map(); // mongo path -> prisma field name (top-level scalars only)
  const fieldNames = new Set(["id"]);
  const jsonGroups = new Set();
  const fkFields = [];
  const relLines = [];

  lines.push(`  id ${ID} @map("_id")`);

  for (const [p, st] of Object.entries(schema.paths)) {
    if (p === "_id" || p === "__v") continue;
    if (p.includes(".")) { jsonGroups.add(p.split(".")[0]); continue; }
    const { name: fname, map } = safeName(name, p);
    fieldNames.add(fname);
    const o = st.options || {};
    const mapAttr = map ? ` @map(${JSON.stringify(map)})` : "";
    let type, attrs = [];
    const required = o.required === true || (Array.isArray(o.required) && o.required[0] === true);

    if (p === "createdAt" && st.instance === "Date") { lines.push(`  createdAt DateTime @default(now()) @db.Timestamptz(3)`); scalarCols.set(p, "createdAt"); continue; }
    if (p === "updatedAt" && st.instance === "Date") { lines.push(`  updatedAt DateTime @default(now()) @updatedAt @db.Timestamptz(3)`); scalarCols.set(p, "updatedAt"); continue; }

    if (st.instance === "Array") {
      const isDocArray = st.$isMongooseDocumentArray || st.schema;
      const caster = st.embeddedSchemaType || st.caster;
      const inner = isDocArray ? "Json" : scalarOf(caster) ?? "Json";
      if (inner === "Json") {
        lines.push(`  ${fname} Json? @default("[]")${mapAttr}`);
      } else {
        const t = inner === "OID" ? "String" : inner;
        const db = inner === "OID" ? ` ${FK}` : inner === "DateTime" ? " @db.Timestamptz(3)" : "";
        lines.push(`  ${fname} ${t}[] @default([])${db}${mapAttr}`);
        if (inner === "OID" && caster?.options?.ref && !exists.has(caster.options.ref)) report.unknownRefs.push(`${name}.${p}[] -> ${caster.options.ref}`);
      }
      scalarCols.set(p, fname);
      continue;
    }

    const s = scalarOf(st);
    if (!s) { report.unknownTypes.push(`${name}.${p}: ${st.instance}`); type = "Json"; }
    else type = s;

    if (type === "OID") {
      const ref = typeof o.ref === "string" ? o.ref : null;
      lines.push(`  ${fname} String${required ? "" : "?"} ${FK}${o.unique ? " @unique" : ""}${mapAttr}`);
      scalarCols.set(p, fname);
      if (ref && exists.has(ref)) fkFields.push({ fname, ref, required });
      else if (ref) report.unknownRefs.push(`${name}.${p} -> ${ref}`);
      continue;
    }

    if (Array.isArray(o.enum) && o.enum.length) attrs.push(`/// enum: ${o.enum.filter((e) => e !== null).join(" | ")}`);
    const d = o.default;
    let def = "";
    if (typeof d === "function") {
      if (d === Date.now) def = " @default(now())";
      else {
        let v; try { v = d(); } catch { v = undefined; }
        if (type === "Json" && v !== undefined && typeof v === "object") def = ` @default(${JSON.stringify(JSON.stringify(v))})`;
        else report.functionDefaults.push(`${name}.${p}`);
      }
    } else if (d !== undefined && d !== null) {
      if (type === "Json") def = ` @default(${JSON.stringify(JSON.stringify(d))})`;
      else if (type === "DateTime") def = "";
      else if (["String", "Float", "Boolean", "BigInt", "Decimal"].includes(type)) def = ` @default(${lit(d)})`;
    }
    const db = type === "DateTime" ? " @db.Timestamptz(3)" : "";
    const comment = attrs.length ? `  ${attrs.join(" ")}\n` : "";
    lines.push(`${comment}  ${fname} ${type}${required ? "" : "?"}${def}${db}${o.unique ? " @unique" : ""}${mapAttr}`);
    scalarCols.set(p, fname);
  }

  for (const g of jsonGroups) {
    if (scalarCols.has(g)) continue;
    const { name: fname, map } = safeName(name, g);
    fieldNames.add(fname);
    lines.push(`  ${fname} Json?${map ? ` @map(${JSON.stringify(map)})` : ""}`);
  }

  // relations (real FKs)
  for (const { fname, ref, required } of fkFields) {
    let rel = `${fname}Ref`;
    while (fieldNames.has(rel)) rel += "_";
    fieldNames.add(rel);
    const relName = `${name}_${fname}`;
    relLines.push(`  ${rel} ${ref}${required ? "" : "?"} @relation(${JSON.stringify(relName)}, fields: [${fname}], references: [id], onDelete: ${required ? "Restrict" : "SetNull"})`);
    backRelations.get(ref).push({ field: `${name}_${fname}`, model: name, relName });
  }

  // indexes
  const blockAttrs = [];
  const seen = new Set();
  const col = (k) => scalarCols.get(k);
  const fieldsWithMap = (k) => { const f = col(k); return f; };
  for (const [keys, opts = {}] of schema.indexes()) {
    const ks = Object.entries(keys);
    const bad = ks.find(([k, v]) => !col(k) || typeof v === "string");
    if (bad) { report.skippedIndexes.push(`${name} ${JSON.stringify(keys)} ${JSON.stringify(opts)}`); continue; }
    if (opts.partialFilterExpression) {
      const cname = (k) => { const prismaName = col(k); const r = report.renamedFields.find((x) => x.startsWith(`${name}.${k} ->`)); return r ? k : prismaName; };
      const where = partialToSql(opts.partialFilterExpression, cname);
      const idx = `${table}_${ks.map(([k]) => k).join("_")}_partial`.replace(/[^A-Za-z0-9_]/g, "_").slice(0, 63);
      if (where === null) { report.skippedIndexes.push(`${name} partial ${JSON.stringify(opts.partialFilterExpression)}`); continue; }
      partialSql.push(`CREATE ${opts.unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS "${idx}" ON "${table}" (${ks.map(([k, v]) => `"${cname(k)}"${v === -1 ? " DESC" : ""}`).join(", ")}) WHERE ${where};`);
      report.partialIndexes.push(`${name} ${JSON.stringify(keys)}`);
      continue;
    }
    const fields = ks.map(([k, v]) => (v === -1 ? `${fieldsWithMap(k)}(sort: Desc)` : fieldsWithMap(k)));
    const isUnique = !!opts.unique;
    if (isUnique && fields.length === 1 && !ks[0][1] !== -1) {
      // single-field unique already handled via @unique when declared on the path; still add block form (dedup below)
    }
    const key = `${isUnique ? "u" : "i"}:${fields.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    blockAttrs.push(`  @@${isUnique ? "unique" : "index"}([${fields.join(", ")}])`);
  }
  // FK indexes (Postgres does not index FK columns automatically)
  for (const { fname } of fkFields) {
    const covered = [...seen].some((k) => k.split(":")[1].replace(/\(sort: Desc\)/g, "").split(",")[0] === fname);
    if (!covered && !lines.some((l) => l.includes(`  ${fname} `) && l.includes("@unique"))) { blockAttrs.push(`  @@index([${fname}])`); seen.add(`i:${fname}`); }
  }
  // drop @@unique([x]) when the field already has @unique
  const filtered = blockAttrs.filter((a) => { const m1 = a.match(/@@unique\(\[(\w+)\]\)/); return !(m1 && lines.some((l) => l.startsWith(`  ${m1[1]} `) && l.includes("@unique"))); });

  out.set(name, { table, lines, relLines, blockAttrs: filtered });
}

let schemaTxt = `// GENERATED by scripts/prisma/generate-schema.js from the Mongoose models.
// Conventions: id = 24-hex ObjectId-style string (column "_id"); relation for scalar \`x\` is \`xRef\`;
// back-relation lists are named \`<Model>_<field>\`. Nested objects/sub-document arrays are Json.
// Real FKs: optional refs SET NULL on parent delete, required refs RESTRICT (no silent data loss).

generator client {
  provider     = "prisma-client-js"
  output       = "../generated/prisma"
}

datasource db {
  provider = "postgresql"
}
`;

for (const name of names) {
  const { table, lines, relLines, blockAttrs } = out.get(name);
  const back = backRelations.get(name).map((b) => `  ${b.field} ${b.model}[] @relation(${JSON.stringify(b.relName)})`);
  schemaTxt += `\nmodel ${name} {\n${[...lines, ...relLines, ...back].join("\n")}\n${blockAttrs.length ? "\n" + blockAttrs.join("\n") + "\n" : ""}\n  @@map(${JSON.stringify(table)})\n}\n`;
}

fs.mkdirSync(path.join(root, "prisma/sql"), { recursive: true });
fs.writeFileSync(path.join(root, "prisma/schema.prisma"), schemaTxt);
fs.writeFileSync(path.join(root, "prisma/sql/partial_indexes.sql"), `-- GENERATED: partial indexes Prisma cannot express. Appended to the init migration.\n${partialSql.join("\n")}\n`);
fs.writeFileSync(path.join(root, "prisma/generator-report.json"), JSON.stringify(report, null, 2));
console.log(`models=${names.length} partial=${partialSql.length} skippedIdx=${report.skippedIndexes.length} unknownRefs=${report.unknownRefs.length} renamed=${report.renamedFields.length} fnDefaults=${report.functionDefaults.length} unknownTypes=${report.unknownTypes.length}`);
process.exit(0);
