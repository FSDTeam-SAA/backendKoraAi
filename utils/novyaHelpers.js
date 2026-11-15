import mongoose from "mongoose";
import { customAlphabet } from "nanoid";
import AppError from "../errors/AppError.js";
import sendResponse from "./sendResponse.js";
import { NvAudit } from "../model/novyaSettings.model.js";

const digits = customAlphabet("0123456789", 6);

/** Human-friendly unique code, e.g. genCode("ORG") -> ORG-482913 */
export const genCode = (prefix) => `${prefix}-${digits()}`;

export const isValidId = (id) => mongoose.Types.ObjectId.isValid(id);

export const assertId = (id, label = "id") => {
  if (!isValidId(id)) throw new AppError(400, `Invalid ${label}`);
};

export const parsePaging = (query = {}) => {
  const page = Math.max(parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(query.limit, 10) || 10, 1), 200);
  return { page, limit, skip: (page - 1) * limit };
};

/** Case-insensitive $or filter for a search string */
export const searchFilter = (q, fields = []) => {
  if (!q || !fields.length) return {};
  const rx = new RegExp(String(q).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  return { $or: fields.map((f) => ({ [f]: rx })) };
};

/** Copy only whitelisted keys from an object */
export const pick = (obj = {}, keys = []) =>
  keys.reduce((acc, k) => {
    if (obj[k] !== undefined) acc[k] = obj[k];
    return acc;
  }, {});

/** from / to query -> mongo range filter (or undefined) */
export const dateRange = (from, to) => {
  const r = {};
  if (from) r.$gte = new Date(from);
  if (to) r.$lte = new Date(to);
  return Object.keys(r).length ? r : undefined;
};

export const startOfMonth = (d = new Date()) => new Date(d.getFullYear(), d.getMonth(), 1);
export const monthKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
export const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
export const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);

export const ok = (res, data, message = "OK", extra = {}) =>
  sendResponse(res, { statusCode: 200, success: true, message, data, ...extra });

export const created = (res, data, message = "Created") =>
  sendResponse(res, { statusCode: 201, success: true, message, data });

/** Generic paginated finder */
export const paginate = async (Model, filter, query, opts = {}) => {
  const { page, limit, skip } = parsePaging(query);
  const sortBy = query.sortBy || opts.sortBy || "createdAt";
  const sortDir = (query.sortDir || opts.sortDir || "desc") === "asc" ? 1 : -1;
  let q = Model.find(filter).sort({ [sortBy]: sortDir }).skip(skip).limit(limit);
  if (opts.select) q = q.select(opts.select);
  (opts.populate || []).forEach((p) => (q = q.populate(p)));
  if (opts.lean !== false) q = q.lean();
  const [data, total] = await Promise.all([q, Model.countDocuments(filter)]);
  return { data, meta: { total, page, limit, pages: Math.ceil(total / limit) || 1 } };
};

/** Write an audit-log entry. Never throws. */
export function auditRedact(value){
  if(value===null||value===undefined||typeof value!=='object')return value;
  if(value instanceof Date)return value;
  if(value._bsontype||Buffer.isBuffer(value))return value;
  if(Array.isArray(value))return value.map(auditRedact);
  return Object.fromEntries(Object.entries(value).filter(([k])=>!/(password|token|otp|secret|compensation|medical|salary|recovery)/i.test(k)).map(([k,v])=>[k,auditRedact(v)]));
}
export const logAudit = async (req, { action, category = "config", entityType = "", entityId = null, entityName = "", before, after, meta } = {}) => {
  try {
    await NvAudit.create({
      actor_id: req?.user?._id || null,
      actorName: req?.user?.name || "System",
      action,
      category,
      entityType,
      entityId,
      entityName,
      before:auditRedact(before),
      after:auditRedact(after),
      meta:auditRedact(meta),
      ip: req?.ip,
      userAgent: req?.headers?.["user-agent"],
    });
  } catch (e) {
    throw new AppError(503,'Audit evidence could not be persisted; reconcile the authoritative operation before retry');
  }
};

export const snapshot = (doc) => (doc?.toObject ? doc.toObject() : doc);
