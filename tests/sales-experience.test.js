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
import Lead from "../model/lead.model.js";
import Inbox from "../model/inbox.model.js";
import { NvRole, NvTeamMember } from "../model/novyaTeam.model.js";
import { NvTask } from "../model/novyaOps.model.js";
import { NvOrganization } from "../model/novyaOrg.model.js";
import {
  NvOfficeDoc,
  NvAsset,
  NvCollection,
} from "../model/novyaWorkspace.model.js";
import {
  NvPersonalMemory,
  NvAuthSession,
} from "../model/salesExperience.model.js";
import { validateStage, assertRevision } from "../utils/salesExperience.js";
let db,
  app,
  partner,
  other,
  leader,
  partnerToken,
  otherToken,
  leaderToken,
  lead;
const secret = "isolated-sales-test-secret-with-no-production-access";
before(async () => {
  process.env.JWT_ACCESS_SECRET = secret;
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  for (const model of Object.values(mongoose.models)) await model.init();
  app = express();
  app.use(express.json());
  app.use("/api/v1", router);
  app.use(globalErrorHandler);
  const role = await NvRole.create({
    name: "Test Sales Partner",
    slug: "sales_partner",
    permissions: ["sales.read", "sales.write", "learn.read"],
  });
  const leadRole = await NvRole.create({
    name: "Test Sales Team Lead",
    slug: "sales_lead",
    permissions: [
      "sales.read",
      "sales.write",
      "sales.team",
      "tasks.team.read",
      "tasks.team.write",
      "learn.read",
    ],
  });
  [partner, other, leader] = await User.create(
    ["partner", "other", "leader"].map((name) => ({
      name,
      email: `${name}@example.invalid`,
      password: "test-password-only-123",
      role: "sale_partner",
      verificationInfo: { verified: true },
    })),
  );
  const leadMember = await NvTeamMember.create({
    member_code: "TL-TEST",
    user_id: leader._id,
    name: leader.name,
    email: leader.email,
    role_id: leadRole._id,
    status: "active",
  });
  await NvTeamMember.create([
    {
      member_code: "SP-TEST",
      user_id: partner._id,
      name: partner.name,
      email: partner.email,
      role_id: role._id,
      manager_id: leadMember._id,
      status: "active",
    },
    {
      member_code: "OT-TEST",
      user_id: other._id,
      name: other.name,
      email: other.email,
      role_id: role._id,
      status: "active",
    },
  ]);
  const token = (u) =>
    jwt.sign(
      {
        _id: u._id,
        role: u.role,
        tokenVersion: 0,
        auth_time: Math.floor(Date.now() / 1000),
      },
      secret,
      { expiresIn: "1h" },
    );
  partnerToken = token(partner);
  otherToken = token(other);
  leaderToken = token(leader);
  lead = await Lead.create({
    name: "Assigned prospect",
    email: "prospect@example.invalid",
    company: "Prospect Company",
    owner_id: partner._id,
    status: "qualified",
    org_id: null,
  });
});
after(async () => {
  await mongoose.disconnect();
  if (db) await db.stop();
});
const get = (path, token = partnerToken) =>
  request(app)
    .get(`/api/v1/sales-experience${path}`)
    .set("Authorization", `Bearer ${token}`);
const post = (path, body, token = partnerToken) =>
  request(app)
    .post(`/api/v1/sales-experience${path}`)
    .set("Authorization", `Bearer ${token}`)
    .send(body);
test("Sales access derives from active staff role and cannot be widened by query parameters", async () => {
  const own = await get(`/leads?owner_id=${other._id}`);
  assert.equal(own.status, 200);
  assert.equal(own.body.data.length, 1);
  assert.equal(String(own.body.data[0].owner_id), String(partner._id));
  const denied = await get(`/leads/${lead._id}`, otherToken);
  assert.equal(denied.status, 404);
  const team = await get("/leads?team=true", leaderToken);
  assert.equal(team.status, 200);
  assert.ok(team.body.data.some((l) => l._id === String(lead._id)));
});
test("Team Leads cannot see private employee Tasks or unrelated teams", async () => {
  await NvTask.create([
    {
      task_code: "PRIV",
      title: "Private",
      assignee_id: partner._id,
      private: true,
    },
    { task_code: "TEAM", title: "Shared team work", assignee_id: partner._id },
    { task_code: "OUT", title: "Other team", assignee_id: other._id },
  ]);
  const r = await get("/tasks?team=true", leaderToken);
  assert.equal(r.status, 200);
  assert.deepEqual(
    r.body.data.map((x) => x.title),
    ["Shared team work"],
  );
  const normal = await get("/tasks?team=true");
  assert.equal(normal.status, 403);
});
test("Task assignment does not grant access to a different assignee Lead", async () => {
  const r = await post(
    "/tasks",
    {
      title: "Wrong assignee",
      lead_id: String(lead._id),
      assignee_id: String(leader._id),
    },
    leaderToken,
  );
  assert.equal(r.status, 403);
});
test("Personal Brain is private even from a direct manager", async () => {
  await NvPersonalMemory.create({
    owner_id: partner._id,
    title: "Private context",
    content: "Personal working style",
  });
  const own = await get("/memory");
  assert.equal(own.body.data.length, 1);
  const manager = await get("/memory", leaderToken);
  assert.equal(manager.body.data.length, 0);
});
test("Office saves are scoped and stale revisions cannot overwrite newer content", async () => {
  const d = await NvOfficeDoc.create({
    owner_id: partner._id,
    title: "Proposal notes",
    kind: "doc",
    content: { text: "Original" },
  });
  assert.equal((await get(`/office/${d._id}`, otherToken)).status, 404);
  const save = (body) =>
    request(app)
      .patch(`/api/v1/sales-experience/office/${d._id}`)
      .set("Authorization", `Bearer ${partnerToken}`)
      .send(body);
  assert.equal(
    (await save({ revision: 0, content: { text: "First change" } })).status,
    200,
  );
  assert.equal(
    (await save({ revision: 0, content: { text: "Stale overwrite" } })).status,
    409,
  );
  const saved = await NvOfficeDoc.findById(d._id);
  assert.equal(saved.content.text, "First change");
  assert.equal(saved.versions[0].content.text, "Original");
});
test("Conversion creates one Organization, no tenant End Customer, and safely replays", async () => {
  const body = { operationId: "conversion-test-1" },
    first = await post(`/leads/${lead._id}/convert`, body);
  assert.equal(first.status, 200, JSON.stringify(first.body));
  const replay = await post(`/leads/${lead._id}/convert`, body);
  assert.equal(replay.status, 200);
  assert.equal(replay.body.data.organizationId, first.body.data.organizationId);
  assert.equal(replay.body.data.replayed, true);
  assert.equal(
    await NvOrganization.countDocuments({ referredByPartner_id: partner._id }),
    1,
  );
  assert.equal(
    (
      await post(`/leads/${lead._id}/convert`, {
        operationId: "different-payload",
      })
    ).status,
    409,
  );
  const saved = await Lead.findById(lead._id);
  assert.equal(saved.status, "won");
  assert.equal(saved.converted_to_customer_id, null);
});
test("Workflow preview and confirmation are distinct and confirmation cannot run twice", async () => {
  const second = await Lead.create({
    name: "Next prospect",
    owner_id: partner._id,
    org_id: null,
    status: "qualified",
  });
  const before = await NvTask.countDocuments();
  const run = await post("/runs", {
    key: "follow_up",
    input: {
      lead_id: String(second._id),
      title: "Make next contact",
      dueDate: "2026-12-01T10:00:00Z",
    },
  });
  assert.equal(run.status, 200);
  assert.equal(await NvTask.countDocuments(), before);
  const confirmed = await post(`/runs/${run.body.data._id}/confirm`, {});
  assert.equal(confirmed.status, 200);
  assert.equal(await NvTask.countDocuments(), before + 1);
  assert.equal(
    (await post(`/runs/${run.body.data._id}/confirm`, {})).status,
    409,
  );
  assert.equal(await NvTask.countDocuments(), before + 1);
});
test("Financial and platform settings cannot be injected into personal preferences", async () => {
  const r = await request(app)
    .put("/api/v1/sales-experience/preferences")
    .set("Authorization", `Bearer ${partnerToken}`)
    .send({ density: "compact", commissionRate: 99, mfaRequired: false });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.density, "compact");
  assert.equal(r.body.data.commissionRate, undefined);
  assert.equal(r.body.data.mfaRequired, undefined);
});
test("Stage and revision checks reject implicit conversion and stale writes", () => {
  assert.throws(() => validateStage("qualified", "won"), /conversion/);
  assert.throws(() => validateStage("lost", "new"), /reason/);
  assert.throws(() => assertRevision(2, 1), /changed/);
  assert.equal(validateStage("qualified", "proposal"), "offer");
});

test("Sales Inbox excludes tenant conversations and rejects replies into them", async () => {
  const tenant = await User.create({
    name: "Tenant contact",
    email: "tenant@example.invalid",
    password: "isolated-only-123",
    role: "business_owner",
    verificationInfo: { verified: true },
  });
  const internal = await Inbox.create({
    participants: [partner._id, other._id],
    createdBy: partner._id,
  });
  const external = await Inbox.create({
    participants: [partner._id, tenant._id],
    createdBy: partner._id,
  });
  const list = await get("/threads");
  assert.equal(list.status, 200);
  assert.ok(list.body.data.some((t) => t._id === String(internal._id)));
  assert.ok(!list.body.data.some((t) => t._id === String(external._id)));
  assert.equal(
    (
      await post(`/threads/${external._id}/messages`, {
        content: "This must stay private",
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await post(`/threads/${internal._id}/messages`, {
        content: "Staff message",
      })
    ).status,
    200,
  );
});

test("Coaching records require a Team Lead and a direct report", async () => {
  const member = await NvTeamMember.findOne({ user_id: partner._id });
  const outsider = await NvTeamMember.findOne({ user_id: other._id });
  const body = {
    kind: "coaching",
    title: "Commercial follow-up",
    reference: String(member._id),
  };
  assert.equal((await post("/requests", body)).status, 403);
  assert.equal(
    (
      await post(
        "/requests",
        { ...body, reference: String(outsider._id) },
        leaderToken,
      )
    ).status,
    403,
  );
  assert.equal((await post("/requests", body, leaderToken)).status, 200);
});

test("Collection sharing grants read access only to the selected assets and revocation takes effect", async () => {
  const [shared, privateAsset] = await NvAsset.create([
    { name: "Shared sales brief", type: "document", uploadedBy: partner._id },
    { name: "Private brief", type: "document", uploadedBy: partner._id },
  ]);
  const collection = await NvCollection.create({
    name: "Commercial briefs",
    createdBy: partner._id,
    assets: [shared._id],
  });
  const patch = (path, body, token = partnerToken) =>
    request(app)
      .patch(`/api/v1/sales-experience${path}`)
      .set("Authorization", `Bearer ${token}`)
      .send(body);
  assert.ok(
    !(await get("/assets", otherToken)).body.data.some(
      (a) => a._id === String(shared._id),
    ),
  );
  assert.equal(
    (await patch(`/collections/${collection._id}`, { email: other.email }))
      .status,
    200,
  );
  const visible = (await get("/assets", otherToken)).body.data;
  assert.equal(
    visible.find((a) => a._id === String(shared._id)).canEdit,
    false,
  );
  assert.ok(!visible.some((a) => a._id === String(privateAsset._id)));
  assert.equal(
    (
      await patch(
        `/assets/${shared._id}`,
        { name: "Unauthorized overwrite" },
        otherToken,
      )
    ).status,
    404,
  );
  const own = await NvCollection.create({
    name: "Recipient collection",
    createdBy: other._id,
  });
  assert.equal(
    (
      await patch(
        `/collections/${own._id}`,
        { assets: [String(shared._id)] },
        otherToken,
      )
    ).status,
    403,
  );
  await NvCollection.updateOne(
    { _id: collection._id },
    { $set: { members: [] } },
  );
  assert.ok(
    !(await get("/assets", otherToken)).body.data.some(
      (a) => a._id === String(shared._id),
    ),
  );
});

test("Revoking one tracked login session immediately denies its token and leaves other sessions active", async () => {
  const sessions = await NvAuthSession.create(
    [1, 2].map(() => ({
      user_id: partner._id,
      tokenVersion: 0,
      expiresAt: new Date(Date.now() + 3600000),
    })),
  );
  const tracked = (s) =>
    jwt.sign(
      {
        _id: partner._id,
        role: partner.role,
        tokenVersion: 0,
        sid: String(s._id),
      },
      secret,
      { expiresIn: "1h" },
    );
  const first = tracked(sessions[0]),
    second = tracked(sessions[1]);
  assert.equal((await get("/context", first)).status, 200);
  assert.equal(
    (
      await request(app)
        .delete(`/api/v1/sales-experience/sessions/${sessions[0]._id}`)
        .set("Authorization", `Bearer ${first}`)
    ).status,
    200,
  );
  assert.equal((await get("/context", first)).status, 401);
  assert.equal((await get("/context", second)).status, 200);
});
test("Lead edits keep consent, reject bad or duplicate emails, and captured Leads keep their territory", async () => {
  const { default: Territory } = await import("../model/territory.model.js");
  const patch = (path, body) => request(app).patch(`/api/v1/sales-experience${path}`).set("Authorization", `Bearer ${partnerToken}`).send(body);
  const second = await post("/leads", { name: "Second prospect", email: "second@example.invalid" });
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal((await patch(`/leads/${second.body.data._id}`, { email: "not-an-email" })).status, 400);
  assert.equal((await patch(`/leads/${second.body.data._id}`, { email: "prospect@example.invalid" })).status, 409);
  const kept = await patch(`/leads/${second.body.data._id}`, { consentSource: "Met at trade fair, agreed to contact" });
  assert.equal(kept.status, 200, JSON.stringify(kept.body));
  assert.equal(kept.body.data.consentSource, "Met at trade fair, agreed to contact");
  const mine = await Territory.create({ name: "Partner area", assigned_partner_id: partner._id, status: "active" });
  const foreign = await Territory.create({ name: "Other area", assigned_partner_id: other._id, status: "active" });
  const captured = await post("/leads", { name: "Found prospect", source: "lead_generator", territory_id: String(mine._id) });
  assert.equal(captured.status, 200, JSON.stringify(captured.body));
  assert.equal(String(captured.body.data.territory_id), String(mine._id));
  assert.equal((await post("/leads", { name: "Foreign prospect", territory_id: String(foreign._id) })).status, 403);
});
