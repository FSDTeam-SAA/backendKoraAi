import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import jwt from "jsonwebtoken";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import router from "../mainroute/index.js";
import errors from "../middleware/globalErrorHandler.js";
import User from "../model/user.model.js";
import {
  NvRole,
  NvTeamMember,
  NvCandidate,
  NvJobOpening,
  NvTimeOff,
} from "../model/novyaTeam.model.js";
import { NvPeopleAssignment } from "../model/hrExperience.model.js";
import { NvTask, NvApproval, NvWorkflowRun } from "../model/novyaOps.model.js";
import { NvConversation } from "../model/novyaKora.model.js";
let db,
  app,
  users = {},
  members = {},
  tokens = {},
  employee,
  job,
  candidate;
const secret = "hr-isolated-integration-test-secret";
before(async () => {
  process.env.JWT_ACCESS_SECRET = secret;
  process.env.JWT_REFRESH_SECRET = secret + "-refresh";
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  for (const model of Object.values(mongoose.models)) await model.init();
  app = express();
  app.use(express.json());
  app.use("/api/v1", router);
  app.use(errors);
  const perms = [
    "people.read",
    "people.write",
    "learn.read",
    "kora.read",
    "kora.write",
  ];
  const roles = await NvRole.create([
    { name: "HR Test", slug: "hr", permissions: perms },
    {
      name: "Head of People Test",
      slug: "head_of_people",
      permissions: [...perms, "people.team", "learn.oversight"],
    },
    {
      name: "Developer HR boundary Test",
      slug: "developer",
      permissions: ["devops.read", "devops.write"],
    },
  ]);
  for (const key of ["hr", "lead", "report", "outside", "dev"]) {
    users[key] = await User.create({
      name: key,
      email: key + "@hr.example.invalid",
      password: "test-only-123456",
      role: "admin",
      verificationInfo: { verified: true },
    });
    tokens[key] = jwt.sign(
      {
        _id: users[key]._id,
        role: "admin",
        tokenVersion: 0,
        auth_time: Math.floor(Date.now() / 1000),
      },
      secret,
      { expiresIn: "1h" },
    );
  }
  members.lead = await NvTeamMember.create({
    member_code: "HRL",
    user_id: users.lead._id,
    name: "lead",
    email: users.lead.email,
    role_id: roles[1]._id,
  });
  for (const key of ["hr", "report", "outside", "dev"])
    members[key] = await NvTeamMember.create({
      member_code: "HR" + key,
      user_id: users[key]._id,
      name: key,
      email: users[key].email,
      role_id: key === "dev" ? roles[2]._id : roles[0]._id,
      manager_id: ["hr", "report", "dev"].includes(key)
        ? members.lead._id
        : null,
    });
  employee = await NvTeamMember.create({
    member_code: "HRE",
    name: "Assigned Employee",
    email: "employee@hr.example.invalid",
    employment: {
      hrOwner: String(users.hr._id),
      location: "Dhaka",
      payrollId: "SECRET-PAYROLL",
      taxClass: "SECRET-TAX",
    },
    compensation: { salary: 100000 },
    access: { systems: ["SECRET-SYSTEM"] },
  });
  job = await NvJobOpening.create({ title: "Assigned requisition" });
  candidate = await NvCandidate.create({
    name: "Assigned Candidate",
    email: "candidate@example.invalid",
    job_id: job._id,
    score: 99,
    aiSummary: "SECRET-RANKING",
  });
  await NvPeopleAssignment.create({
    actor_id: users.hr._id,
    entityType: "candidate",
    entity_id: candidate._id,
    purposes: ["recruiting"],
    fields: ["recruiting"],
    expiresAt: new Date(Date.now() + 86400000),
  });
});
after(async () => {
  await mongoose.disconnect();
  await db?.stop();
});
const call = (method, path, body, who = "hr", purpose = "directory") =>
  request(app)
    [method]("/api/v1/hr-experience" + path)
    .set("Authorization", "Bearer " + tokens[who])
    .set("X-People-Purpose", purpose)
    .send(body);
const get = (p, who = "hr", purpose = "directory") =>
  call("get", p, undefined, who, purpose);
const post = (p, b, who = "hr", purpose = "directory") =>
  call("post", p, b, who, purpose);
test("requires active HR membership and authentication", async () => {
  assert.equal(
    (await request(app).get("/api/v1/hr-experience/context")).status,
    401,
  );
  assert.equal((await get("/context", "dev")).status, 403);
  assert.equal((await get("/context")).body.data.role, "hr");
});
test("directory omits confidential fields and unassigned staff", async () => {
  const r = await get("/people");
  assert.equal(r.status, 200);
  assert.equal(r.body.data.length, 1);
  assert.equal(r.body.data[0]._id, String(employee._id));
  for (const key of ["employment", "compensation", "access", "documents"])
    assert.equal(r.body.data[0][key], undefined);
  assert.equal((await get("/people", "outside")).body.data.length, 0);
  assert.equal((await get("/people/" + members.outside._id)).status, 404);
});
test("employment read minimises payroll and access data", async () => {
  const r = await get(
    "/people/" + employee._id + "?section=employment",
    "hr",
    "people_operations",
  );
  assert.equal(r.status, 200);
  assert.equal(r.body.data.employment.location, "Dhaka");
  assert.equal(r.body.data.employment.payrollId, undefined);
  assert.equal(r.body.data.compensation, undefined);
  assert.equal(r.body.data.access, undefined);
  assert.equal(
    (await get("/people/" + employee._id + "?section=compensation")).status,
    404,
  );
});
test("recruiting requires current purpose and strips AI ranking", async () => {
  assert.equal((await get("/candidates")).body.data.length, 0);
  const r = await get("/candidates/" + candidate._id, "hr", "recruiting");
  assert.equal(r.status, 200);
  assert.equal(r.body.data.score, undefined);
  assert.equal(r.body.data.aiSummary, undefined);
  assert.equal((await get("/candidates/" + candidate._id)).status, 404);
});
test("expired grants never reveal records", async () => {
  const d = await NvPeopleAssignment.create({
    actor_id: users.outside._id,
    entityType: "member",
    entity_id: employee._id,
    purposes: ["directory"],
    fields: ["directory"],
    expiresAt: new Date(Date.now() - 1000),
  });
  assert.equal((await get("/people/" + employee._id, "outside")).status, 404);
  await d.deleteOne();
});
test("HR exposes no Brain or engineering action routes", async () => {
  assert.equal((await get("/memory")).status, 404);
  assert.equal((await post("/actions", { title: "hire" })).status, 404);
});
test("normal HR cannot see team tasks or assign to another user", async () => {
  assert.equal((await get("/tasks?team=true")).status, 403);
  assert.equal(
    (
      await post("/tasks", {
        title: "Unauthorized",
        assignee_id: String(users.report._id),
      })
    ).status,
    403,
  );
  assert.equal((await get("/team")).status, 403);
});
test("Head of People sees direct HR reports only and no private tasks", async () => {
  const team = await get("/team", "lead");
  assert.equal(team.status, 200);
  assert.deepEqual(team.body.data.members.map((m) => m.name).sort(), [
    "hr",
    "report",
  ]);
  await NvTask.create({
    task_code: "HR-PRIVATE",
    title: "SECRET-PRIVATE",
    assignee_id: users.hr._id,
    private: true,
  });
  const r = await get("/tasks?team=true", "lead");
  assert.ok(!JSON.stringify(r.body).includes("SECRET-PRIVATE"));
  assert.equal(
    (
      await post(
        "/tasks",
        { title: "Outside", assignee_id: String(users.outside._id) },
        "lead",
      )
    ).status,
    403,
  );
});
test("tasks track history without changing people records", async () => {
  const r = await post("/tasks", {
    title: "Follow up",
    checklist: ["Read evidence"],
  });
  assert.equal(r.status, 200);
  const id = r.body.data._id;
  assert.equal(
    (await call("patch", "/tasks/" + id, { status: "done" })).status,
    200,
  );
  assert.equal((await NvTeamMember.findById(employee._id)).status, "active");
});
test("private conversations remain private from Head of People", async () => {
  const c = await NvConversation.create({
    conv_code: "HR-CONV",
    owner_id: users.hr._id,
    title: "Private HR conversation",
  });
  assert.equal((await get("/conversations/" + c._id, "lead")).status, 404);
});
test("request creates canonical pending approval without changing employment", async () => {
  const r = await post("/people-requests", {
    member_id: String(employee._id),
    title: "Review contract",
    kind: "employment_change",
    purpose: "people_operations",
    description: "Review effective terms",
  });
  assert.equal(r.status, 200);
  const a = await NvApproval.findById(r.body.data.approval_id);
  assert.equal(a.status, "pending");
  assert.equal(String(a.requestedBy_id), String(users.hr._id));
  assert.equal((await NvTeamMember.findById(employee._id)).status, "active");
});
test("workflow draft and submit revalidate assignment and prevent duplicate submission", async () => {
  const r = await post("/people-workflows", {
    member_id: String(employee._id),
    template_key: "hr_onboarding",
    purpose: "people_operations",
    description: "Review required documents",
  });
  assert.equal(r.status, 200);
  const p = "/people-workflows/" + r.body.data._id + "/submit";
  assert.equal((await post(p, {})).status, 200);
  assert.equal((await post(p, {})).status, 409);
  assert.equal(
    (await NvWorkflowRun.findById(r.body.data._id)).status,
    "awaiting_approval",
  );
});
test("absence submission requires explicit field grant and ordered dates", async () => {
  const b = {
    member_id: String(employee._id),
    type: "vacation",
    startDate: "2026-12-01",
    endDate: "2026-12-02",
  };
  assert.equal((await post("/absences", b)).status, 404);
  await NvPeopleAssignment.create({
    actor_id: users.hr._id,
    entityType: "member",
    entity_id: employee._id,
    purposes: ["absence_review"],
    fields: ["absence"],
    expiresAt: new Date(Date.now() + 86400000),
  });
  assert.equal(
    (
      await post(
        "/absences",
        { ...b, endDate: "2026-11-01" },
        "hr",
        "absence_review",
      )
    ).status,
    400,
  );
  const r = await post("/absences", b, "hr", "absence_review");
  assert.equal(r.status, 200);
  assert.equal(r.body.data.status, "pending");
  assert.equal((await NvTimeOff.findById(r.body.data._id)).status, "pending");
});
test("learning oversight is capability and population scoped", async () => {
  assert.equal((await get("/learning/team")).status, 403);
  assert.equal((await get("/learning/team", "lead")).status, 200);
  assert.equal((await get("/learning/team", "lead")).body.data.length, 0);
});

test("workforce record creation needs a delegated capability and never provisions identity", async () => {
  const body = {
    name: "Draft Workforce Member",
    email: "draft-member@hr.example.invalid",
    title: "Operations",
  };
  assert.equal((await post("/people", body)).status, 403);
  await NvTeamMember.updateOne(
    { _id: members.hr._id },
    { $set: { "access.permissionsOverride": ["people.create"] } },
  );
  const result = await post("/people", body);
  assert.equal(result.status, 200);
  const m = await NvTeamMember.findById(result.body.data._id);
  assert.equal(m.user_id, null);
  assert.equal(m.status, "invited");
  assert.equal(await User.exists({ email: body.email }), null);
  await NvTeamMember.updateOne(
    { _id: members.hr._id },
    { $set: { "access.permissionsOverride": [] } },
  );
});
test("coverage requires direct HR owners and detects overlapping allocations", async () => {
  const body = {
    name: "Recruiting",
    primary_id: String(users.hr._id),
    backup_id: String(users.report._id),
    startsAt: "2026-12-01T08:00:00Z",
    endsAt: "2026-12-02T18:00:00Z",
  };
  assert.equal((await post("/team/coverage", body)).status, 403);
  assert.equal(
    (
      await post(
        "/team/coverage",
        { ...body, primary_id: String(users.dev._id) },
        "lead",
      )
    ).status,
    400,
  );
  assert.equal((await post("/team/coverage", body, "lead")).status, 200);
  assert.equal((await post("/team/coverage", body, "lead")).status, 409);
});
test("coaching is evidence-linked and scoped to direct HR members", async () => {
  const b = {
    member_id: String(members.hr._id),
    goal: "Improve documented handovers",
    evidenceRef: "TASK-123",
  };
  assert.equal(
    (
      await post(
        "/team/coaching",
        { ...b, member_id: String(members.outside._id) },
        "lead",
      )
    ).status,
    404,
  );
  const r = await post("/team/coaching", b, "lead");
  assert.equal(r.status, 200);
  assert.equal(
    (
      await call(
        "patch",
        "/team/coaching/" + r.body.data._id,
        { status: "completed" },
        "lead",
      )
    ).status,
    200,
  );
});
test("recruiting stage writes require explicit human decision capability", async () => {
  const b = {
    expectedStage: "applied",
    stage: "screen",
    reason: "Recorded panel review",
  };
  assert.equal(
    (
      await post(
        "/candidates/" + candidate._id + "/stage",
        b,
        "hr",
        "recruiting",
      )
    ).status,
    403,
  );
  await NvTeamMember.updateOne(
    { _id: members.hr._id },
    { $set: { "access.permissionsOverride": ["people.recruiting.decide"] } },
  );
  assert.equal(
    (
      await post(
        "/candidates/" + candidate._id + "/stage",
        b,
        "hr",
        "recruiting",
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await post(
        "/candidates/" + candidate._id + "/stage",
        b,
        "hr",
        "recruiting",
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await post(
        "/candidates/" + candidate._id + "/stage",
        { ...b, expectedStage: "screen", stage: "hired" },
        "hr",
        "recruiting",
      )
    ).status,
    409,
  );
  await NvTeamMember.updateOne(
    { _id: members.hr._id },
    { $set: { "access.permissionsOverride": [] } },
  );
});
test("medical details never appear in general absence projections", async () => {
  await NvTimeOff.create({
    member_id: employee._id,
    type: "sick",
    reason: "SECRET MEDICAL EVIDENCE",
    startDate: new Date(),
    endDate: new Date(),
  });
  const r = await get("/absences", "hr", "absence_review");
  assert.equal(r.status, 200);
  assert.ok(!JSON.stringify(r.body).includes("SECRET MEDICAL"));
  assert.ok(!r.body.data.some((x) => x.type === "sick"));
});
test("Head of People cannot infer delegated decision authority from title", async () => {
  assert.equal((await get("/team/approvals", "lead")).status, 403);
});

test("product help stays separate from policies and rejects unpublished content", async () => {
  const { NvArticle } = await import("../model/novyaSupport.model.js");
  const a = await NvArticle.create({
    title: "Use the HR workspace",
    audience: "hr",
    tags: ["product-help"],
    status: "published",
    body: "Product navigation guidance",
  });
  const hidden = await NvArticle.create({
    title: "Unpublished help",
    audience: "hr",
    tags: ["product-help"],
    status: "draft",
  });
  const policy = await NvArticle.create({
    title: "Employment policy",
    audience: "internal",
    status: "published",
  });
  const r = await get("/help/articles");
  assert.equal(r.status, 200);
  assert.equal(r.body.data.length, 1);
  assert.equal(r.body.data[0]._id, String(a._id));
  assert.equal((await get("/help/articles/" + hidden._id)).status, 404);
  assert.equal((await get("/help/articles/" + policy._id)).status, 404);
  assert.equal(
    (await post("/help/articles/" + a._id + "/feedback", { helpful: true }))
      .status,
    200,
  );
});
