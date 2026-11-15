import httpStatus from "http-status";
import AppError from "../errors/AppError.js";
import catchAsync from "./catchAsync.js";
import { assertId, created, ok, paginate, searchFilter, logAudit, snapshot, genCode } from "./novyaHelpers.js";

/**
 * CRUD controller factory used by most NOVYA modules.
 *
 * makeCrud(Model, {
 *   label, searchFields, filterFields, populate,
 *   codeField, codePrefix,           // auto-generate a unique code on create
 *   allowed,                         // whitelist body keys (omit = everything except _id/timestamps)
 *   beforeCreate(body, req), afterCreate(doc, req),
 *   beforeUpdate(body, doc, req), afterUpdate(doc, req), beforeDelete(doc, req),
 *   scope(req) -> extra mongo filter, defaultSort, audit
 * })
 */
export const makeCrud = (Model, cfg = {}) => {
  const {
    label = Model.modelName,
    searchFields = [],
    filterFields = [],
    populate = [],
    codeField,
    codePrefix,
    allowed,
    audit = true,
    scope,
    defaultSort = "createdAt",
    beforeCreate,
    afterCreate,
    beforeUpdate,
    afterUpdate,
    beforeDelete,
  } = cfg;

  const clean = (body = {}) => {
    if (!allowed) {
      const { _id, __v, createdAt, updatedAt, ...rest } = body;
      return rest;
    }
    return allowed.reduce((a, k) => (body[k] !== undefined ? { ...a, [k]: body[k] } : a), {});
  };

  const list = catchAsync(async (req, res) => {
    const requested = { ...searchFilter(req.query.q, searchFields) };
    filterFields.forEach((f) => {
      const v = req.query[f];
      if (v !== undefined && v !== "") requested[f] = typeof v === "string" && v.includes(",") ? { $in: v.split(",") } : v;
    });
    const filter = scope ? { $and: [scope(req), requested] } : requested;
    const { data, meta } = await paginate(Model, filter, req.query, { populate, sortBy: defaultSort });
    ok(res, data, `${label} list fetched`, { meta });
  });

  const get = catchAsync(async (req, res) => {
    assertId(req.params.id);
    let q = Model.findOne({ _id: req.params.id, ...(scope ? scope(req) : {}) });
    populate.forEach((p) => (q = q.populate(p)));
    const doc = await q;
    if (!doc) throw new AppError(httpStatus.NOT_FOUND, `${label} not found`);
    ok(res, doc, `${label} fetched`);
  });

  const create = catchAsync(async (req, res) => {
    let body = clean(req.body);
    if (codeField && !body[codeField]) body[codeField] = genCode(codePrefix || label.slice(0, 3).toUpperCase());
    if (beforeCreate) body = (await beforeCreate(body, req)) || body;
    const doc = await Model.create(body);
    if (afterCreate) await afterCreate(doc, req);
    if (audit) await logAudit(req, { action: `${label} created`, entityType: Model.modelName, entityId: doc._id, entityName: doc.name || doc.title || "", after: snapshot(doc) });
    created(res, doc, `${label} created`);
  });

  const update = catchAsync(async (req, res) => {
    assertId(req.params.id);
    const doc = await Model.findOne({ _id: req.params.id, ...(scope ? scope(req) : {}) });
    if (!doc) throw new AppError(httpStatus.NOT_FOUND, `${label} not found`);
    const before = snapshot(doc);
    let body = clean(req.body);
    if (beforeUpdate) body = (await beforeUpdate(body, doc, req)) || body;
    doc.set(body);
    await doc.save();
    if (afterUpdate) await afterUpdate(doc, req);
    if (audit) await logAudit(req, { action: `${label} updated`, entityType: Model.modelName, entityId: doc._id, entityName: doc.name || doc.title || "", before, after: snapshot(doc) });
    ok(res, doc, `${label} updated`);
  });

  const remove = catchAsync(async (req, res) => {
    assertId(req.params.id);
    const doc = await Model.findOne({ _id: req.params.id, ...(scope ? scope(req) : {}) });
    if (!doc) throw new AppError(httpStatus.NOT_FOUND, `${label} not found`);
    if (beforeDelete) await beforeDelete(doc, req);
    await doc.deleteOne();
    if (audit) await logAudit(req, { action: `${label} deleted`, entityType: Model.modelName, entityId: doc._id, entityName: doc.name || doc.title || "", before: snapshot(doc) });
    ok(res, { _id: doc._id }, `${label} deleted`);
  });

  return { list, get, create, update, remove };
};

/** Mount the 5 standard routes on a router */
export const mountCrud = (router, path, crud, { readOnly = false } = {}) => {
  router.get(path, crud.list);
  router.get(`${path}/:id`, crud.get);
  if (!readOnly) {
    router.post(path, crud.create);
    router.put(`${path}/:id`, crud.update);
    router.patch(`${path}/:id`, crud.update);
    router.delete(`${path}/:id`, crud.remove);
  }
};
