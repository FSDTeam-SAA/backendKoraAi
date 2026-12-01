// Mongoose/Mongo-shaped errors, so middleware/globalErrorHandler.js and controller `err.code === 11000`
// checks keep working after the switch to Postgres.

export class ValidationError extends Error {
  /** @param {string} modelName @param {Record<string,string>} errors path -> message */
  constructor(modelName, errors) {
    const entries = Object.entries(errors);
    super(`${modelName} validation failed: ${entries.map(([p, m]) => `${p}: ${m}`).join(", ")}`);
    this.name = "ValidationError";
    this.errors = Object.fromEntries(entries.map(([p, m]) => [p, { path: p, message: m, kind: "user defined" }]));
  }
}

export class CastError extends Error {
  constructor(kind, value, path) {
    const shown = typeof value === "object" ? JSON.stringify(value) : value;
    super(`Cast to ${kind} failed for value "${shown}" (type ${typeof value}) at path "${path}"`);
    this.name = "CastError";
    this.kind = kind;
    this.value = value;
    this.path = path;
  }
}

export class DuplicateKeyError extends Error {
  constructor(table, keyValue) {
    const kv = Object.entries(keyValue).map(([k, v]) => `${k}: ${JSON.stringify(v ?? null)}`).join(", ");
    super(`E11000 duplicate key error collection: ${table} index: ${Object.keys(keyValue).join("_1_")}_1 dup key: { ${kv} }`);
    this.name = "MongoServerError";
    this.code = 11000;
    this.keyPattern = Object.fromEntries(Object.keys(keyValue).map((k) => [k, 1]));
    this.keyValue = keyValue;
  }
}

export class UnsupportedQueryError extends Error {
  constructor(message) {
    super(`pg: ${message}`);
    this.name = "UnsupportedQueryError";
  }
}

/** Fields involved in a Prisma unique violation (classic engine or driver adapter shape). */
export const uniqueFields = (err) => {
  const m = err?.meta ?? {};
  if (Array.isArray(m.target)) return m.target;
  const c = m.driverAdapterError?.cause?.constraint;
  if (Array.isArray(c?.fields)) return c.fields.map((f) => String(f).replace(/^"|"$/g, ""));
  if (typeof m.target === "string") return [m.target];
  if (c?.index) return [c.index];
  return [];
};

/** Convert Prisma errors into the Mongo-like errors the app already handles. */
export const translateError = (err, { table = "", data = {} } = {}) => {
  if (err?.code === "P2002") {
    const fields = uniqueFields(err).map((f) => (f === "_id" ? "_id" : f));
    const kv = Object.fromEntries((fields.length ? fields : ["unknown"]).map((f) => [f, f === "_id" ? data.id : data[f]]));
    const e = new DuplicateKeyError(table, kv);
    e.cause = err;
    return e;
  }
  return err;
};

/** For globalErrorHandler: map leftover Prisma errors to { statusCode, message }. */
export const httpFromPrismaError = (err) => {
  switch (err?.code) {
    case "P2025": return { statusCode: 404, message: "Record not found" };
    case "P2003": return { statusCode: 400, message: "Invalid reference: the related record does not exist" };
    case "P2000": return { statusCode: 400, message: "Value too long for field" };
    case "P2011": return { statusCode: 400, message: "Required field is missing" };
    default:
      if (err?.name === "PrismaClientValidationError") return { statusCode: 400, message: "Invalid query or data" };
      return null;
  }
};
