// Field metadata generated from the Mongoose schemas (scripts/prisma/generate-meta.js).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const MODELS = require("../../prisma/meta.json").models;

export const hasMeta = (name) => Object.hasOwn(MODELS, name);

/** Model name for a Mongo collection / Postgres table name (used by $lookup `from`). */
export const modelNameForTable = (table) => Object.keys(MODELS).find((n) => MODELS[n].table === table) ?? (hasMeta(table) ? table : undefined);

export const getMeta = (name) => {
  const m = MODELS[name];
  if (!m) throw new Error(`pg: unknown model "${name}" (re-run npm run prisma:schema?)`);
  return m;
};

const ID_FIELD = { k: "scalar", t: "OID" };

/**
 * Resolve a Mongo-style dotted path against a model.
 * @returns {{ top: string, f: object|null, rest: string[], leaf: object|null }}
 *   top  = Prisma field name ("id" for _id), f = top-level field meta,
 *   rest = remaining path segments inside a Json field, leaf = meta of the addressed value (if known).
 */
export const resolvePath = (meta, path) => {
  if (path === "_id" || path === "id") return { top: "id", f: ID_FIELD, rest: [], leaf: ID_FIELD };
  const [key, ...rest] = String(path).split(".");
  const f = meta.fields[key] ?? null;
  const top = f?.col ?? key; // Prisma field name (e.g. __v -> vkey)
  if (!f || !rest.length) return { top, f, rest, leaf: f };
  const sub = rest.filter((s) => !/^\d+$/.test(s) && !s.startsWith("$")).join(".");
  let leaf = null;
  if (f.k === "group") leaf = f.paths[sub] ?? null;
  else if (f.k === "docArray" || f.k === "doc") leaf = sub === "_id" ? ID_FIELD : f.sub.fields[sub] ?? null;
  return { top, f, rest, leaf };
};
