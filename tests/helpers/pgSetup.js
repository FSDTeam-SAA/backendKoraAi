// Test preload (node --import): run the existing Mongo-style tests on Postgres.
// - every mongoose.model() becomes a pg model (bridge)
// - mongoose.connect() starts an in-process PGlite database for this test file
// - mongodb-memory-server is stubbed (no mongod download/spawn)
import "../../utils/pg/register.js";
import mongoose from "mongoose";
import { MongoMemoryReplSet, MongoMemoryServer } from "mongodb-memory-server";
import { startTestDb } from "./pgTestDb.js";

const fakeServer = { getUri: () => "postgresql://pglite-test", stop: async () => true, cleanup: async () => true };
MongoMemoryServer.create = async () => fakeServer;
MongoMemoryReplSet.create = async () => fakeServer;

let dbPromise;
mongoose.connect = async () => { dbPromise ??= startTestDb(); await dbPromise; return mongoose; };
mongoose.disconnect = async () => {
  if (!dbPromise) return;
  const db = await dbPromise;
  dbPromise = undefined;
  await db.stop();
};
