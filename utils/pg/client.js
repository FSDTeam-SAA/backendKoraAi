// Transaction-aware Prisma client accessor.
// Inside withTransaction(fn) every pg model call automatically uses the transaction client
// (AsyncLocalStorage), so ported code does not need to pass sessions around.
import { AsyncLocalStorage } from "node:async_hooks";
import { getPrisma } from "../../config/prisma.js";

const als = new AsyncLocalStorage();
let override;

/** Tests: point every model at a specific client (e.g. PGlite-backed). Pass undefined to reset. */
export const setClient = (c) => { override = c; };
export const baseClient = () => override ?? getPrisma();
export const db = () => als.getStore() ?? baseClient();
export const inTransaction = () => als.getStore() !== undefined;

/** Mongoose `session.withTransaction` replacement. Nested calls join the outer transaction. */
export const withTransaction = async (fn, options = {}) => {
  const current = als.getStore();
  if (current) return fn(current);
  return baseClient().$transaction((tx) => als.run(tx, () => fn(tx)), { maxWait: 10_000, timeout: 30_000, ...options });
};

/** Minimal stand-in for `mongoose.startSession()` so ported code can keep its shape. */
export const startSession = async () => ({
  withTransaction: (fn, options) => withTransaction(() => fn(), options),
  startTransaction() {}, async commitTransaction() {}, async abortTransaction() {}, endSession() {}, async endSessionAsync() {},
});
