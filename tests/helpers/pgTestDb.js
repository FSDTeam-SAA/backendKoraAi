// Test Postgres for the pg kit / ported modules.
// Default: in-process PGlite (real Postgres compiled to WASM) served over a local socket, migrated from
// prisma/migrations. Set TEST_DATABASE_URL to use a real (already migrated, disposable!) Postgres instead.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "../../config/prisma.js";
import { setClient } from "../../utils/pg/client.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// Ask the OS for a free port (random picks can land in Windows' reserved port ranges -> EACCES).
const freePort = async () => {
  const net = await import("node:net");
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.once("error", reject);
    s.listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
  });
};

const migrationSql = () => {
  const dir = path.join(root, "prisma/migrations");
  return fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory()).sort()
    .map((d) => fs.readFileSync(path.join(dir, d, "migration.sql"), "utf8")).join("\n");
};

export async function startTestDb() {
  let server, pglite, url = process.env.TEST_DATABASE_URL;
  if (!url) {
    const { PGlite } = await import("@electric-sql/pglite");
    const { PGLiteSocketServer } = await import("@electric-sql/pglite-socket");
    pglite = new PGlite();
    await pglite.exec(migrationSql());
    const port = await freePort();
    server = new PGLiteSocketServer({ db: pglite, port, host: "127.0.0.1" });
    await server.start();
    url = `postgresql://postgres:postgres@127.0.0.1:${port}/postgres?sslmode=disable`;
  }
  // PGlite serves a single connection; a real server can use a small pool.
  const prisma = createClient(url, { max: server ? 1 : 5 });
  setClient(prisma);
  const tables = (await prisma.$queryRawUnsafe(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`,
  )).map((r) => `"${r.tablename}"`);

  return {
    prisma,
    url,
    /** Empty every table (fast reset between tests). */
    async reset() { if (tables.length) await prisma.$executeRawUnsafe(`TRUNCATE ${tables.join(", ")} CASCADE`); },
    async stop() {
      setClient(undefined);
      await prisma.$disconnect();
      if (server) await server.stop();
      if (pglite) await pglite.close();
    },
  };
}
