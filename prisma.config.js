import "dotenv/config";
import { defineConfig } from "prisma/config";
import { createRequire } from 'module';

var require = createRequire(import.meta.url);
var module = { exports: {} };

// CLI (migrate/studio) uses DIRECT_URL: Supabase *Session pooler* (port 5432).
// The running app uses DATABASE_URL (Transaction pooler, port 6543) via config/prisma.js.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DIRECT_URL ?? process.env.DATABASE_URL ?? "" },
});
