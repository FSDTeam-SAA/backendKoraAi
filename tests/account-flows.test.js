// End-to-end account creation flows: who creates whose login, and that each
// created account can actually sign in to the dashboard it is meant for.
//   Admin          -> Business Owner, HR/Developer/Support staff, Sales Partner
//   Sales Partner  -> Business Owner (for a referred Organization)
//   Business Owner -> Employee, and Front Desk access for an Employee
//   Self-registration through the public API
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import mongoose from "mongoose";
import request from "supertest";
import nodemailer from "nodemailer";
import { MongoMemoryReplSet } from "mongodb-memory-server";
import router from "../mainroute/index.js";
import globalErrorHandler from "../middleware/globalErrorHandler.js";
import User from "../model/user.model.js";
import Lead from "../model/lead.model.js";
import { NvRole } from "../model/novyaTeam.model.js";
import { NvOrganization } from "../model/novyaOrg.model.js";
import { NvMembership } from "../model/novyaMembership.model.js";
import { roleCatalog } from "../utils/novyaRoleCatalog.js";
import { provisionPlatformAdmin } from "../utils/novyaAdminProvisioning.js";

const saved = {};
const ENV = {
  JWT_ACCESS_SECRET: "isolated-account-flow-access-secret",
  JWT_REFRESH_SECRET: "isolated-account-flow-refresh-secret",
  SMTP_USER: "test-smtp-adapter",
  SMTP_PASS: "test-smtp-adapter",
};
const PASSWORD = "Strong-Password-123!";
let db, app, transport, adminToken, salesPartnerToken, hrRole, salesRole;
const mail = [];

const api = (method, path, token, body) => {
  const req = request(app)[method](`/api/v1${path}`);
  if (token) req.set("Authorization", `Bearer ${token}`);
  return body === undefined ? req : req.send(body);
};
const expectOk = (res, status = 200) =>
  assert.equal(res.status, status, `${res.req?.method} ${res.req?.path}: ${JSON.stringify(res.body)}`);
const login = async (email, password = PASSWORD) => {
  const res = await api("post", "/auth/login", null, { email, password });
  expectOk(res);
  return res.body.data;
};
const codeFor = (email) => {
  const message = [...mail].reverse().find((m) => m.to === email);
  assert.ok(message, `no email was sent to ${email}`);
  // The HTML template also contains 6 digit colour codes (#111827); read the code itself.
  const html = String(message.html);
  const code = html.match(/>\s*(\d{6})\s*</)?.[1] ?? html.match(/OTP is (\d{6})/)?.[1];
  assert.ok(code, "email has no 6 digit code");
  return code;
};
const setPassword = async (email) => {
  const res = await api("post", "/auth/reset-password", null, {
    email,
    otp: codeFor(email),
    password: PASSWORD,
    confirmPassword: PASSWORD,
  });
  expectOk(res);
};
// Business owners get a one-time setup link instead of a code.
const inviteTokenFor = (email) => {
  const message = [...mail].reverse().find((m) => m.to === email);
  assert.ok(message, `no email was sent to ${email}`);
  const link = String(message.html).match(/href="([^"]*\/accept-invite\?token=[^"]+)"/)?.[1];
  assert.ok(link, "email has no setup link");
  return new URL(link.replace(/&amp;/g, "&")).searchParams.get("token");
};
const acceptInvite = async (email, token = inviteTokenFor(email)) => {
  const preview = await api("post", "/auth/invitation/preview", null, { token });
  expectOk(preview);
  assert.equal(preview.body.data.email, email);
  const res = await api("post", "/auth/invitation/accept", null, {
    token,
    password: PASSWORD,
    confirmPassword: PASSWORD,
  });
  expectOk(res);
  return token;
};

before(async () => {
  for (const [k, v] of Object.entries(ENV)) {
    saved[k] = process.env[k];
    process.env[k] = v;
  }
  transport = nodemailer.createTransport;
  nodemailer.createTransport = () => ({
    sendMail: async (m) => {
      mail.push(m);
      return { accepted: [m.to] };
    },
  });
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  for (const model of Object.values(mongoose.models)) await model.init();
  app = express();
  app.use(express.json());
  app.use("/api/v1", router);
  app.use(globalErrorHandler);
  // Staff roles exactly as the baseline migration seeds them.
  for (const [slug, role] of Object.entries(roleCatalog))
    await NvRole.create({ ...role, slug, isSystem: true });
  hrRole = await NvRole.findOne({ slug: "hr" });
  salesRole = await NvRole.findOne({ slug: "sales_partner" });
  await provisionPlatformAdmin(
    { name: "Platform Admin", email: "admin@flows.example.invalid", password: PASSWORD },
    { apply: true },
  );
  adminToken = (await login("admin@flows.example.invalid")).accessToken;
});

after(async () => {
  nodemailer.createTransport = transport;
  await mongoose.disconnect();
  await db?.stop();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

test("Admin creates a Business Owner with an Organization; the owner signs in and lands in that business", async () => {
  const created = await api("post", "/novya/management/organizations", adminToken, {
    name: "Admin Created Salon",
    country: "DE",
    owner: { name: "Admin Owner", email: "admin-owner@flows.example.invalid" },
  });
  expectOk(created, 201);
  assert.equal(created.body.data.ownerTempPassword, undefined, "no password is shown to the admin");
  assert.equal(created.body.data.ownerInvitation.status, "sent");
  await acceptInvite("admin-owner@flows.example.invalid");
  const session = await login("admin-owner@flows.example.invalid");
  assert.equal(session.role, "business_owner");
  const setup = await api("post", "/business/setup/initialize", session.accessToken, {});
  expectOk(setup);
  assert.equal(String(setup.body.data.orgId), String(created.body.data.organization._id));
});

test("Admin quick-create of a Business Owner never returns the password hash", async () => {
  const res = await api("post", "/admin/users", adminToken, {
    name: "Direct Owner",
    email: "direct-owner@flows.example.invalid",
    password: PASSWORD,
    phoneNumber: "+490000000",
  });
  expectOk(res, 201);
  assert.equal(res.body.data.password, undefined);
  assert.equal(res.body.data.otp, undefined);
  assert.equal((await login("direct-owner@flows.example.invalid")).role, "business_owner");
});

test("Legacy /admin/users actions cannot promote, edit or delete staff accounts", async () => {
  const owner = await api("post", "/admin/users", adminToken, { name: "Legacy Target", email: "legacy-target@flows.example.invalid", password: PASSWORD, phoneNumber: "+490000001" });
  expectOk(owner, 201);
  const ownerId = String(owner.body.data._id);
  const admin = await mongoose.model("User").findOne({ email: "admin@flows.example.invalid" }).lean();
  // Raw role switches are retired, so nobody can be promoted to admin this way.
  assert.equal((await api("patch", `/admin/users/${ownerId}/role`, adminToken, { role: "admin" })).status, 410);
  assert.equal((await mongoose.model("User").findById(ownerId).lean()).role, "business_owner");
  // Staff (and your own) accounts are not editable, suspendable or deletable here.
  assert.equal((await api("put", `/admin/users/${admin._id}`, adminToken, { email: "taken-over@flows.example.invalid" })).status, 403);
  assert.equal((await api("patch", `/admin/users/${admin._id}/suspend`, adminToken)).status, 403);
  assert.equal((await api("delete", `/admin/users/${admin._id}`, adminToken)).status, 403);
  // Customer-facing accounts can still be managed by a full administrator.
  expectOk(await api("put", `/admin/users/${ownerId}`, adminToken, { name: "Legacy Target Renamed" }));
  expectOk(await api("delete", `/admin/users/${ownerId}`, adminToken));
});

test("Organization setup lists only business owners without an organization", async () => {
  const list = await api("get", "/novya/management/users?role=business_owner&withoutOrganization=true&limit=200", adminToken);
  expectOk(list);
  const emails = list.body.data.map((u) => u.email);
  assert.ok(emails.includes("direct-owner@flows.example.invalid"));
  assert.ok(!emails.includes("admin-owner@flows.example.invalid"));
});

test("Roles in use and system roles cannot be deleted; an unused custom role can", async () => {
  const blocked = await api("delete", `/novya/team/roles/${hrRole._id}`, adminToken); assert.equal(blocked.status, 409, JSON.stringify(blocked.body));
  const custom = await api("post", "/novya/team/roles", adminToken, { name: "Temporary reviewers", permissions: ["team.read"] });
  expectOk(custom, 201);
  expectOk(await api("delete", `/novya/team/roles/${custom.body.data._id}`, adminToken));
});

test("Partner requests reach the admin, who can move them through review to resolved", async () => {
  const { NvSalesRequest } = await import("../model/salesExperience.model.js");
  const partner = await mongoose.model("User").create({ name: "Request Partner", email: "request-partner@flows.example.invalid", password: PASSWORD, role: "sale_partner" });
  const row = await NvSalesRequest.create({ owner_id: partner._id, kind: "commission", title: "Commission for March looks low" });
  const list = await api("get", "/novya/sales/partner-requests?status=open", adminToken);
  expectOk(list);
  assert.ok(list.body.data.some((r) => String(r._id) === String(row._id) && r.owner_id.name === "Request Partner"));
  assert.equal((await api("patch", `/novya/sales/partner-requests/${row._id}`, adminToken, { status: "open" })).status, 400);
  const resolved = await api("patch", `/novya/sales/partner-requests/${row._id}`, adminToken, { status: "resolved" });
  expectOk(resolved);
  assert.equal((await NvSalesRequest.findById(row._id).lean()).status, "resolved");
});

test("Admin invites HR staff; the member activates and signs in with staffRole hr", async () => {
  const invite = await api("post", "/novya/team/members/invite", adminToken, {
    name: "Hannah HR",
    email: "hr@flows.example.invalid",
    role_id: String(hrRole._id),
  });
  expectOk(invite, 201);
  const activated = await api("post", "/auth/activate-staff", null, {
    scope: "hr",
    email: "hr@flows.example.invalid",
    temporaryPassword: invite.body.data.tempPassword,
    password: PASSWORD,
    confirmPassword: PASSWORD,
  });
  expectOk(activated);
  const session = await login("hr@flows.example.invalid");
  assert.equal(session.staffRole, "hr");
  assert.equal(session.mustChangePassword, false);
});

test("Admin invites a Sales Partner; the partner activates and the Sales dashboard accepts the login", async () => {
  const invite = await api("post", "/novya/team/members/invite", adminToken, {
    name: "Sam Sales",
    email: "sales@flows.example.invalid",
    role_id: String(salesRole._id),
  });
  expectOk(invite, 201);
  const activated = await api("post", "/auth/activate-sales", null, {
    email: "sales@flows.example.invalid",
    temporaryPassword: invite.body.data.tempPassword,
    password: PASSWORD,
    confirmPassword: PASSWORD,
  });
  expectOk(activated);
  salesPartnerToken = (await login("sales@flows.example.invalid")).accessToken;
  const context = await api("get", "/sales-experience/context", salesPartnerToken);
  expectOk(context);
  assert.equal(context.body.data.role, "sales_partner");
});

test("An invited Sales Partner who uses Forgot password before activating is activated by the reset", async () => {
  const invite = await api("post", "/novya/team/members/invite", adminToken, { name: "Forgetful Partner", email: "forgetful@flows.example.invalid", role_id: String(salesRole._id) });
  expectOk(invite, 201);
  expectOk(await api("post", "/auth/forget-password", null, { email: "forgetful@flows.example.invalid" }));
  await setPassword("forgetful@flows.example.invalid");
  const token = (await login("forgetful@flows.example.invalid")).accessToken;
  const context = await api("get", "/sales-experience/context", token);
  expectOk(context);
  assert.equal(context.body.data.role, "sales_partner");
});

test("A partner added through the old add-sales-partner endpoint can sign in to the Sales dashboard", async () => {
  const added = await api("post", "/auth/add-sales-partner", adminToken, { name: "Legacy Partner", email: "legacy-partner@flows.example.invalid", password: PASSWORD, confirmPassword: PASSWORD, phoneNumber: "+490000002" });
  expectOk(added, 201);
  const token = (await login("legacy-partner@flows.example.invalid")).accessToken;
  const context = await api("get", "/sales-experience/context", token);
  expectOk(context);
  assert.equal(context.body.data.role, "sales_partner");
});

test("Sales Partner converts a Lead and creates the Business Owner login; the owner sets a password and signs in", async () => {
  const partner = await User.findOne({ email: "sales@flows.example.invalid" });
  const lead = await Lead.create({
    owner_id: partner._id,
    name: "Olivia Owner",
    company: "Partner Referred Spa",
    email: "olivia@spa.example.invalid",
    status: "qualified",
  });
  const converted = await api("post", `/sales-experience/leads/${lead._id}/convert`, salesPartnerToken, {
    operationId: "convert-flow-test",
  });
  expectOk(converted);
  const orgId = converted.body.data.organizationId;

  const missing = await api("post", `/sales-experience/organizations/${orgId}/owner`, salesPartnerToken, { name: "No Email" });
  assert.equal(missing.status, 400);

  const created = await api("post", `/sales-experience/organizations/${orgId}/owner`, salesPartnerToken, {
    name: "Olivia Owner",
    email: "olivia@spa.example.invalid",
    phoneNumber: "+491111111",
  });
  expectOk(created);
  assert.equal(created.body.data.invitation.status, "sent");
  assert.equal(created.body.data.owner.password, undefined);

  const again = await api("post", `/sales-experience/organizations/${orgId}/owner`, salesPartnerToken, {
    name: "Second",
    email: "second@spa.example.invalid",
  });
  assert.equal(again.status, 409, "an Organization gets exactly one owner");

  const detail = await api("get", `/sales-experience/organizations/${orgId}`, salesPartnerToken);
  expectOk(detail);
  assert.equal(detail.body.data.owner.email, "olivia@spa.example.invalid");

  assert.equal(detail.body.data.owner.invitation.state, "pending");
  assert.equal(JSON.stringify(detail.body.data).includes("tokenHash"), false, "token hash never leaves the server");

  const firstToken = inviteTokenFor("olivia@spa.example.invalid");
  const resend = await api("post", `/sales-experience/organizations/${orgId}/owner/invite`, salesPartnerToken, {});
  expectOk(resend);
  assert.equal(resend.body.data.invitation.status, "sent");
  const stale = await api("post", "/auth/invitation/preview", null, { token: firstToken });
  assert.equal(stale.status, 410, "resending invalidates the earlier link");

  const used = await acceptInvite("olivia@spa.example.invalid");
  const reuse = await api("post", "/auth/invitation/accept", null, { token: used, password: "another-pass-1", confirmPassword: "another-pass-1" });
  assert.equal(reuse.status, 410, "a setup link works only once");
  const accepted = await api("get", `/sales-experience/organizations/${orgId}`, salesPartnerToken);
  assert.equal(accepted.body.data.owner.invitation.state, "accepted");
  const resendAfter = await api("post", `/sales-experience/organizations/${orgId}/owner/invite`, salesPartnerToken, {});
  assert.equal(resendAfter.status, 409, "no invitation once the owner has set a password");

  const session = await login("olivia@spa.example.invalid");
  assert.equal(session.role, "business_owner");
  const setup = await api("post", "/business/setup/initialize", session.accessToken, {});
  expectOk(setup);
  assert.equal(String(setup.body.data.orgId), String(orgId), "owner lands in the referred Organization");
  assert.equal(setup.body.data.requiresIdentity, false);
});

test("Sales Partner cannot create an owner for an Organization outside their referrals", async () => {
  const foreign = await NvOrganization.create({ org_code: "ORG-FOREIGN", name: "Not Referred", status: "onboarding" });
  const res = await api("post", `/sales-experience/organizations/${foreign._id}/owner`, salesPartnerToken, {
    name: "Intruder",
    email: "intruder@flows.example.invalid",
  });
  assert.equal(res.status, 404);
  assert.equal(await User.countDocuments({ email: "intruder@flows.example.invalid" }), 0);
});

test("Business Owner adds an Employee, grants Front Desk, and both dashboards accept the right logins", async () => {
  const owner = await login("olivia@spa.example.invalid");
  const created = await api("post", "/business/team", owner.accessToken, {
    firstName: "Emma",
    lastName: "Employee",
    email: "emma@spa.example.invalid",
    phoneNumber: "+492222222",
    position: "Receptionist",
    workingHours: { start: "09:00", end: "18:00" },
    daysOff: ["sunday"],
    appAccess: true,
    sendInvitation: true,
  });
  expectOk(created);
  assert.equal(created.body.data.invitation.status, "sent");
  const employeeId = created.body.data.employee._id;

  await setPassword("emma@spa.example.invalid");
  let employee = await login("emma@spa.example.invalid");
  assert.equal(employee.role, "employee");

  // Plain employee: no Front Desk dashboard access yet.
  let desk = await api("get", "/front-desk/memberships", employee.accessToken);
  expectOk(desk);
  assert.equal(desk.body.data.length, 0);

  const grant = await api("patch", `/business/team/${employeeId}/front-desk`, owner.accessToken, { enabled: true });
  expectOk(grant);
  assert.equal(grant.body.data.role, "front_desk");
  desk = await api("get", "/front-desk/memberships", employee.accessToken);
  expectOk(desk);
  assert.equal(desk.body.data.length, 1);
  assert.equal(desk.body.data[0].name, "Partner Referred Spa");

  // Editing ordinary permissions keeps Front Desk access.
  const perms = await api("patch", `/business/team/${employeeId}/permissions`, owner.accessToken, {
    permissions: ["business.read", "tasks.read"],
  });
  expectOk(perms);
  assert.equal(perms.body.data.role, "front_desk");
  assert.ok(perms.body.data.permissions.includes("desk.operate"));
  assert.ok(perms.body.data.permissions.includes("calendar.write"));

  const revoke = await api("patch", `/business/team/${employeeId}/front-desk`, owner.accessToken, { enabled: false });
  expectOk(revoke);
  assert.equal(revoke.body.data.role, "employee");
  assert.ok(!revoke.body.data.permissions.includes("desk.operate"));
  // The employee keeps exactly the grants the owner gave them, not the desk set or a reset default.
  assert.deepEqual([...revoke.body.data.permissions].sort(), ["business.read", "tasks.read"]);
  // Removing access ends existing sessions; a fresh login no longer sees the desk.
  employee = await login("emma@spa.example.invalid");
  desk = await api("get", "/front-desk/memberships", employee.accessToken);
  expectOk(desk);
  assert.equal(desk.body.data.length, 0);
  const membership = await NvMembership.findOne({ user_id: created.body.data.employee.userId._id });
  assert.equal(membership.role, "employee");
});

test("A Business Owner can self-register through the API, verify by email OTP and sign in", async () => {
  const reg = await api("post", "/auth/register-business-owner", null, {
    name: "Self Owner",
    businessName: "Self Registered Studio",
    email: "self@flows.example.invalid",
    password: PASSWORD,
    confirmPassword: PASSWORD,
    phoneNumber: "+493333333",
  });
  expectOk(reg, 201);
  const blocked = await api("post", "/auth/login", null, { email: "self@flows.example.invalid", password: PASSWORD });
  assert.equal(blocked.status, 403, "login waits for email verification");
  const verify = await api("post", "/auth/verify-email", null, {
    email: "self@flows.example.invalid",
    otp: codeFor("self@flows.example.invalid"),
  });
  expectOk(verify);
  const session = await login("self@flows.example.invalid");
  const setup = await api("post", "/business/setup/initialize", session.accessToken, {});
  expectOk(setup);
  assert.equal(setup.body.data.requiresIdentity, false);
});
