// Postgres (Supabase) access via Prisma 7 + node-postgres adapter.
// DATABASE_URL must be the Supabase *Transaction pooler* URL (port 6543).
// Application code should normally go through utils/pg (Mongoose-compatible models), not this file.
import { PrismaPg } from "@prisma/adapter-pg";
import PrismaPkg from "../generated/prisma/index.js";

const { PrismaClient } = PrismaPkg;
export const { Prisma } = PrismaPkg;

/** @param {string} [connectionString] @param {import("pg").PoolConfig} [pool] e.g. { max: 1 } for single-connection test servers */
export const createClient = (connectionString = process.env.DATABASE_URL, pool = {}) => {
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const adapter = new PrismaPg({ connectionString, ...pool });
  return new PrismaClient({ adapter });
};

let client;
/** Lazily created singleton, so importing this file never opens a connection by itself. */
export const getPrisma = () => (client ??= createClient());
export const disconnectPrisma = async () => { if (client) await client.$disconnect(); client = undefined; };
