// The existing makeCrud factory + globalErrorHandler, unchanged, driven by a pg model over HTTP.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import request from "supertest";
import { startTestDb } from "./helpers/pgTestDb.js";
import { pgModel } from "../utils/pg/index.js";
import { makeCrud, mountCrud } from "../utils/novyaCrud.js";
import globalErrorHandler from "../middleware/globalErrorHandler.js";

let tdb, app, org;
const Supplier = pgModel("NvSupplier");

before(async () => {
  tdb = await startTestDb();
  const owner = await pgModel("User").create({ name: "Owner", email: "crud-owner@example.invalid", password: "secret1" });
  org = await pgModel("NvOrganization").create({ name: "Crud Org", owner_id: owner._id });
  const crud = makeCrud(Supplier, { label: "Supplier", searchFields: ["name", "email"], filterFields: ["org_id"], populate: [{ path: "org_id", select: "name" }], audit: false });
  const router = express.Router();
  mountCrud(router, "/suppliers", crud);
  app = express();
  app.use(express.json());
  app.use(router);
  app.use(globalErrorHandler);
}, { timeout: 120000 });
after(async () => { await tdb?.stop(); });

test("makeCrud list/get/create/update/delete work unchanged on Postgres", async () => {
  const c = await request(app).post("/suppliers").send({ org_id: org._id, name: "Acme", email: "acme@example.invalid", bogus: "dropped" });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  const id = c.body.data._id;
  assert.equal(c.body.data.bogus, undefined);
  await request(app).post("/suppliers").send({ org_id: org._id, name: "Globex" });

  const list = await request(app).get("/suppliers").query({ q: "acm", limit: 5 });
  assert.equal(list.status, 200);
  assert.equal(list.body.meta.total, 1);
  assert.equal(list.body.data[0].org_id.name, "Crud Org");

  const filtered = await request(app).get("/suppliers").query({ org_id: org._id });
  assert.equal(filtered.body.meta.total, 2);

  const g = await request(app).get(`/suppliers/${id}`);
  assert.equal(g.body.data.name, "Acme");

  const u = await request(app).patch(`/suppliers/${id}`).send({ phone: "123" });
  assert.equal(u.status, 200);
  assert.equal(u.body.data.phone, "123");

  const bad = await request(app).get("/suppliers/not-an-id");
  assert.equal(bad.status, 400);
  const missing = await request(app).post("/suppliers").send({ org_id: org._id });
  assert.equal(missing.status, 400);
  assert.match(missing.body.message, /name/);

  const d = await request(app).delete(`/suppliers/${id}`);
  assert.equal(d.status, 200);
  assert.equal((await request(app).get(`/suppliers/${id}`)).status, 404);
});
