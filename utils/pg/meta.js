// Field metadata generated from the Mongoose schemas (scripts/prisma/generate-meta.js).
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const MODELS = require("../../prisma/meta.json").models;

export const hasMeta = (name) => Object.hasOwn(MODELS, name);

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
  const [top, ...rest] = String(path).split(".");
  const f = meta.fields[top] ?? null;
  if (!f || !rest.length) return { top, f, rest, leaf: f };
  const clean = rest.filter((s) => !/^\d+$/.test(s) && !s.startsWith("$"));
  const key = clean.join(".");
  let leaf = null;
  if (f.k === "group") leaf = f.paths[key] ?? null;
  else if (f.k === "docArray" || f.k === "doc") leaf = key === "_id" ? ID_FIELD : f.sub.fields[key] ?? null;
  return { top, f, rest, leaf };
};
