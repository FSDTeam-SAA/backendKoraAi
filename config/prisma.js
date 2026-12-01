// Postgres (Supabase) access via Prisma 7 + node-postgres adapter.
// DATABASE_URL must be the Supabase *Transaction pooler* URL (port 6543).
import { PrismaPg } from "@prisma/adapter-pg";
import Prisma from "../generated/prisma/index.js";

const { PrismaClient } = Prisma;

const createClient = (connectionString = process.env.DATABASE_URL) => {
  if (!connectionString) throw new Error("DATABASE_URL is not set");
  const adapter = new PrismaPg({ connectionString });
  return new PrismaClient({ adapter }).$extends({
    // Mongo compatibility: every row also exposes `_id` (dashboards + Flutter read `_id`).
    result: { $allModels: { _id: { needs: { id: true }, compute: (row) => row.id } } },
  });
};

let client;
/** Lazily created singleton, so importing this file never opens a connection by itself. */
export const getPrisma = () => (client ??= createClient());
export const disconnectPrisma = async () => { if (client) await client.$disconnect(); client = undefined; };
export { createClient };
