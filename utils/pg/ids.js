import crypto from "node:crypto";

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i;

/** Same format as the SQL generate_object_id(): 8 hex seconds + 16 random hex (Mongo ObjectId compatible). */
export const newId = () => Math.floor(Date.now() / 1000).toString(16).padStart(8, "0") + crypto.randomBytes(8).toString("hex");

/** Accepts strings, Mongo ObjectIds and populated docs ({_id}). */
export const toId = (v) => {
  if (v === null || v === undefined) return v;
  if (typeof v === "string") return v;
  if (typeof v === "object" && !v._bsontype && (v._id !== undefined || v.id !== undefined)) return toId(v._id ?? v.id);
  return String(v);
};

export const isValidId = (v) => {
  if (v === null || v === undefined) return false;
  const s = toId(v);
  return typeof s === "string" && OBJECT_ID_RE.test(s);
};

export const sameId = (a, b) => a != null && b != null && String(toId(a)).toLowerCase() === String(toId(b)).toLowerCase();
