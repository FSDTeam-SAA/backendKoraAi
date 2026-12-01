// Postgres compatibility kit: Mongoose-style models backed by Prisma (Supabase).
export { pgModel, getModel, registeredModels } from "./model.js";
export { db, setClient, baseClient, withTransaction, startSession, inTransaction } from "./client.js";
export { newId, toId, isValidId, sameId } from "./ids.js";
export { toWhere, toOrderBy, regexToString, matches } from "./filter.js";
export { ValidationError, CastError, DuplicateKeyError, UnsupportedQueryError, httpFromPrismaError } from "./errors.js";
export { getMeta, hasMeta } from "./meta.js";
