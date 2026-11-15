import test from "node:test";
import assert from "node:assert/strict";
import { validateEvent } from "../route/novyaCalendar.route.js";
import { decideApproval } from "../utils/novyaApprovals.js";
import { workflowCatalog, builtInWorkflow } from "../utils/novyaWorkflowCatalog.js";
import { getExecutor } from "../utils/novyaExecutors.js";
import { requirePermission } from "../utils/novyaPermissions.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";
import { NvApproval } from "../model/novyaOps.model.js";
import { validateTask } from "../utils/novyaTasks.js";
import { validateAccessRequest,isActiveTenantAccess } from "../utils/novyaTenantAccess.js";

test("calendar rejects malformed dates, reverse ranges and unsafe links", () => {
  const valid = { title: "Weekly review", startsAt: "2026-10-07T09:00:00Z", endsAt: "2026-10-07T10:00:00Z" };
  assert.doesNotThrow(() => validateEvent(valid));
  assert.throws(() => validateEvent({ ...valid, endsAt: valid.startsAt }), /after/);
  assert.throws(() => validateEvent({ ...valid, startsAt: "invalid" }), /after/);
  assert.throws(() => validateEvent({ ...valid, title: " " }), /title/);
  assert.throws(() => validateEvent({ ...valid, meetingUrl: "javascript:alert(1)" }), /http/);
});
test("tasks reject empty checklist items, invalid dates and unsafe attachment links",()=>{
  assert.doesNotThrow(()=>validateTask({title:"Review",dueDate:"2026-10-08",subtasks:[{title:"Check scope",done:false}],links:[{ref:"https://example.com/report"}]}));
  assert.throws(()=>validateTask({title:" "}),/title/);
  assert.throws(()=>validateTask({dueDate:"invalid"}),/due date/);
  assert.throws(()=>validateTask({subtasks:[{title:" "}]}),/Checklist/);
  assert.throws(()=>validateTask({links:[{ref:"javascript:alert(1)"}]}),/http/);
});
test("tenant access is bound to actor, organization, expiry and read-only scope",()=>{
  const now=new Date("2026-10-07T06:00:00Z"),grant={status:"active",actor_id:"staff",org_id:"tenant",scope:"live.read",expiresAt:"2026-10-07T07:00:00Z"};
  const request={actorId:"staff",orgId:"tenant",scope:"live.read",now};
  assert.equal(isActiveTenantAccess(grant,request),true);
  assert.equal(isActiveTenantAccess(grant,{...request,actorId:"someone-else"}),false);
  assert.equal(isActiveTenantAccess(grant,{...request,orgId:"other-tenant"}),false);
  assert.equal(isActiveTenantAccess(grant,{...request,scope:"live.intervene"}),false);
  assert.equal(isActiveTenantAccess(grant,{...request,now:new Date(grant.expiresAt)}),false);
  assert.throws(()=>validateAccessRequest({purpose:"short",scope:"live.read",durationMinutes:30}),/purpose/);
  assert.throws(()=>validateAccessRequest({purpose:"Investigate support ticket",scope:"live.read",durationMinutes:1000}),/duration/);
});
test("requesters cannot approve their own requests, including populated requester IDs", async () => {
  for (const requestedBy_id of ["requester", { _id: "requester" }]) {
    const approval = { status: "pending", requestedBy_id, save: () => { throw new Error("Must not save"); } };
    await assert.rejects(decideApproval(approval, { decision: "approve", user: { _id: "requester" } }), /independent approver/);
    assert.equal(approval.status, "pending");
  }
});
test("invalid approval decisions never default to approval", async () => {
  await assert.rejects(decideApproval({ status: "pending" }, { decision: undefined }), /approve or reject/);
  await assert.rejects(decideApproval({ status: "executed" }, { decision: "approve" }), /already executed/);
});
test("a rejection records the real actor without running the executor", async () => {
  let saves = 0;
  const approval = { status: "pending", requestedBy_id: "requester", executor: { kind: "unknown_executor" }, save: async () => { saves++; } };
  const out = await decideApproval(approval, { decision: "reject", note: "Incorrect target", user: { _id: "reviewer" } });
  assert.equal(out.status, "rejected"); assert.equal(out.decision.by, "reviewer"); assert.equal(out.decision.note, "Incorrect target"); assert.equal(saves, 1);
});
test("all built-in workflows have unique keys, valid executors and independent approval", () => {
  assert.equal(new Set(workflowCatalog.map(t=>t.key)).size, workflowCatalog.length);
  for (const template of workflowCatalog) { assert.ok(getExecutor(template.executor)); assert.equal(template.requiresApproval, true); assert.equal(template.steps.length, 3); }
  assert.equal(builtInWorkflow("suspend_organization").fields.find(f=>f.name==="blockDashboard").default, true);
  assert.equal(builtInWorkflow("missing"), undefined);
});
test("view permission does not grant operate or approve permission", async () => {
  const original = NvTeamMember.findOne;
  NvTeamMember.findOne = () => ({ populate: () => ({ lean: async () => ({ status: "active", role_id: { permissions: ["approvals.read"] } }) }) });
  const invoke = permission => new Promise(resolve => requirePermission(permission)({ user: { _id: "staff" } }, {}, error=>resolve(error)));
  try { assert.equal(await invoke("approvals.read"), undefined); assert.equal((await invoke("approvals.approve")).statusCode, 403); assert.equal((await invoke("approvals.write")).statusCode, 403); }
  finally { NvTeamMember.findOne = original; }
});
test("inactive staff cannot fall back to bootstrap administrator permissions", async () => {
  const original = NvTeamMember.findOne;
  NvTeamMember.findOne = () => ({ populate: () => ({ lean: async () => ({ status: "offboarded", role_id: { permissions: ["*"] } }) }) });
  try {
    const error = await new Promise(resolve => requirePermission("team.read")({ user: { _id: "staff" } }, {}, resolve));
    assert.equal(error.statusCode, 403);
    assert.match(error.message, /inactive/);
  } finally { NvTeamMember.findOne = original; }
});
test("a competing approval decision cannot execute or save the stale request", async () => {
  const original = NvApproval.updateOne;
  let claims = 0;
  NvApproval.updateOne = async (filter) => { claims++; assert.equal(filter.status, "pending"); return { matchedCount: 0 }; };
  const approval = { _id: "approval", status: "pending", requestedBy_id: "requester", executor: { kind: "unknown_executor" }, save: () => { throw new Error("Must not save a stale decision"); } };
  try { await assert.rejects(decideApproval(approval, { decision: "approve", user: { _id: "reviewer" } }), /already decided/); assert.equal(claims, 1); assert.equal(approval.status, "pending"); }
  finally { NvApproval.updateOne = original; }
});
