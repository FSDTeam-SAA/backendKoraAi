import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import router from "../mainroute/index.js";
import globalErrorHandler from "../middleware/globalErrorHandler.js";
import User from "../model/user.model.js";
import { NvRole, NvTeamMember } from "../model/novyaTeam.model.js";
import { NvConversation, NvFolder } from "../model/novyaKora.model.js";
import { isScopedStaff, staffSlugOf } from "../utils/staffIdentity.js";

const secret = "isolated-support-test-secret-with-no-production-access";
let db, app, supporter, other, lead, salesUser, platformAdmin, legacyAdmin;
const tokens = {};

before(async () => {
  process.env.JWT_ACCESS_SECRET = secret;
  process.env.JWT_REFRESH_SECRET = `${secret}-refresh`;
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  for (const model of Object.values(mongoose.models)) await model.init();
  app = express();
  app.use(express.json());
  app.use("/api/v1", router);
  app.use(globalErrorHandler);

  const [supRole, leadRole, salesRole, adminRole] = await NvRole.create([
    { name: "T Supporter", slug: "supporter", permissions: ["support.read", "support.write", "kora.read", "kora.write", "learn.read"] },
    { name: "T Support Lead", slug: "support_lead", permissions: ["support.read", "support.write", "support.team", "tasks.team.read", "tasks.team.write", "kora.read", "kora.write", "learn.read"] },
    { name: "T Sales", slug: "sales_partner", permissions: ["sales.read", "sales.write"] },
    { name: "T Platform", slug: "platform_admin", permissions: ["*"] },
  ]);
  [supporter, other, lead, salesUser, platformAdmin, legacyAdmin] = await User.create(
    ["supporter", "other", "lead", "sales", "platform", "legacy"].map((n) => ({
      name: n, email: `${n}@example.invalid`, password: "test-password-only-123", role: "admin", verificationInfo: { verified: true },
    })),
  );
  const leadMember = await NvTeamMember.create({ member_code: "SL", user_id: lead._id, name: "lead", email: "lead@example.invalid", role_id: leadRole._id, status: "active" });
  await NvTeamMember.create([
    { member_code: "S1", user_id: supporter._id, name: "supporter", email: "supporter@example.invalid", role_id: supRole._id, manager_id: leadMember._id, status: "active" },
    { member_code: "S2", user_id: other._id, name: "other", email: "other@example.invalid", role_id: supRole._id, status: "active" },
    { member_code: "SA", user_id: salesUser._id, name: "sales", email: "sales@example.invalid", role_id: salesRole._id, status: "active" },
    { member_code: "PA", user_id: platformAdmin._id, name: "platform", email: "platform@example.invalid", role_id: adminRole._id, status: "active" },
  ]);
  const sign = (u) => jwt.sign({ _id: u._id, role: u.role, tokenVersion: 0, auth_time: Math.floor(Date.now() / 1000) }, secret, { expiresIn: "1h" });
  for (const [k, u] of Object.entries({ supporter, other, lead, salesUser, platformAdmin })) tokens[k] = sign(u);
});
after(async () => {
  await mongoose.disconnect();
  if (db) await db.stop();
});

const get = (path, who = "supporter") => request(app).get(`/api/v1/support-experience${path}`).set("Authorization", `Bearer ${tokens[who]}`);
const post = (path, body, who = "supporter") => request(app).post(`/api/v1/support-experience${path}`).set("Authorization", `Bearer ${tokens[who]}`).send(body);

test("supporter gets context without team scope", async () => {
  const res = await get("/context");
  assert.equal(res.status, 200);
  assert.equal(res.body.data.role, "supporter");
  assert.equal(res.body.data.teamLead, false);
  assert.deepEqual(res.body.data.members, []);
});

test("support lead sees only direct reports", async () => {
  const res = await get("/context", "lead");
  assert.equal(res.status, 200);
  assert.equal(res.body.data.teamLead, true);
  assert.deepEqual(res.body.data.members.map((m) => m.email), ["supporter@example.invalid"]);
});

test("other staff roles and requests without token are rejected", async () => {
  assert.equal((await get("/context", "salesUser")).status, 403);
  assert.equal((await get("/context", "platformAdmin")).status, 403);
  assert.equal((await request(app).get("/api/v1/support-experience/context")).status, 401);
});

test("folders and conversations are private to their owner", async () => {
  const folder = await post("/folders", { name: "Billing cases" });
  assert.equal(folder.status, 200);
  const conv = await NvConversation.create({ conv_code: "CNV-TEST-1", owner_id: supporter._id, title: "Private chat" });
  assert.equal((await get(`/conversations/${conv._id}`, "other")).status, 404);
  const moved = await request(app).patch(`/api/v1/support-experience/conversations/${conv._id}`)
    .set("Authorization", `Bearer ${tokens.supporter}`).send({ folder_id: folder.body.data._id });
  assert.equal(moved.status, 200);
  const list = await get("/folders");
  assert.equal(list.body.data[0].conversationCount, 1);
  // Deleting a folder keeps the conversation
  await request(app).delete(`/api/v1/support-experience/folders/${folder.body.data._id}`).set("Authorization", `Bearer ${tokens.supporter}`);
  assert.equal(await NvFolder.countDocuments({ archivedAt: null }), 0);
  assert.ok(await NvConversation.exists({ _id: conv._id, folder_id: null }));
});

test("scoped staff detection separates platform admins from role staff", async () => {
  assert.equal(await isScopedStaff(supporter), true);
  assert.equal(await isScopedStaff(lead), true);
  assert.equal(await isScopedStaff(platformAdmin), false);
  assert.equal(await isScopedStaff(legacyAdmin), false); // legacy admin without staff record keeps behaviour
  assert.equal(await staffSlugOf(supporter), "supporter");
  assert.equal(await staffSlugOf(legacyAdmin), null);
});

test("login reports staff role so other dashboards can reject the account", async () => {
  const res = await request(app).post("/api/v1/auth/login").send({ email: "supporter@example.invalid", password: "test-password-only-123" });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.staffRole, "supporter");
  assert.equal(res.body.data.scopedStaff, true);
});
