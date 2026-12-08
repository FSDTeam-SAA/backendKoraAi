import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import User from "../model/user.model.js";
import Customer from "../model/customer.model.js";
import Appointment from "../model/appointment.model.js";
import Accounting from "../model/accounting.model.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import SubscriptionPlan from "../model/subscriptionPlan.model.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, monthKey, daysAgo, pct } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { NvOrganization, NvContract, NvInvoice, NvUsageRecord, NvCustomerNote, NvCustomerDoc, NvOrgActivity } from "../model/novyaOrg.model.js";
import { NvEscalation } from "../model/novyaSupport.model.js";
import { refreshOrgHealth, computeOrgHealth } from "../utils/novyaHealth.js";
import { previewExecutor } from "../utils/novyaExecutors.js";
import { createApproval } from "../utils/novyaApprovals.js";
import { assertPermission } from "../utils/novyaPermissions.js";
import { findTenantAccess,requireTenantAccess } from "../utils/novyaTenantAccess.js";
import { customerMetrics, customerTimeline } from "../utils/novyaCustomer.js";
import { usagePercent, portfolioSummary } from "../utils/novyaManagementSummary.js";
import { NvMembership } from "../model/novyaMembership.model.js";
import { sendOwnerInvitation } from "../utils/ownerInvitation.js";
import crypto from "node:crypto";
import mongoose from "mongoose";

const DEFAULT_ONBOARDING = [
  { key: "profile", label: "Company profile completed" },
  { key: "employees", label: "Employees invited and verified" },
  { key: "services", label: "Services and prices configured" },
  { key: "whatsapp", label: "WhatsApp connected" },
  { key: "phone", label: "AI phone number set up" },
  { key: "go_live", label: "Go-live call completed" },
];
const recalcProgress = (org) => { const t = org.onboarding.tasks; org.onboarding.progress = t.length ? Math.round((t.filter((x) => x.done).length / t.length) * 100) : 0; };

// ═════════ Organizations ═════════
const orgCrud = makeCrud(NvOrganization, {
  label: "Organization", searchFields: ["name", "legalName", "org_code"], filterFields: ["status", "planSlug", "region", "country", "billingStatus", "health.level"],
  populate: [{ path: "owner_id", select: "name email" }], codeField: "org_code", codePrefix: "ORG",
  allowed: ["name", "legalName", "industry", "country", "region", "locations", "contacts", "legal", "tags", "notes", "status", "owner_id", "plan_id", "planSlug", "billingCycle", "renewalDate", "autoRenew", "trialEndsAt", "referredByPartner_id", "aiAgents", "integrations"],
  beforeCreate: (b) => ({ ...b, onboarding: { tasks: DEFAULT_ONBOARDING, progress: 0, startedAt: new Date() } }),
  beforeUpdate: (b, doc) => {
    if (["status", "plan_id", "planSlug", "billingCycle"].some(key => b[key] !== undefined && String(b[key]) !== String(doc[key]))) throw new AppError(400, "Use a reviewed workflow to change organization status or plan");
    if (b.owner_id !== undefined && String(b.owner_id) !== String(doc.owner_id)) throw new AppError(400, "Organization owner transfer requires a separate ownership migration");
    return b;
  },
});
export const orgList = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["name", "legalName", "org_code"]) };
  ["status", "planSlug", "region", "billingStatus"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  if (req.query.health) {filter["health.level"] = req.query.health;filter["health.computedAt"]={$ne:null};}
  if (req.query.riskDriver) filter["health.signals.key"] = req.query.riskDriver;
  const { data, meta } = await paginate(NvOrganization, filter, req.query, { select: "-members -integrations -aiAgents", populate: [{ path: "owner_id", select: "name email" }] });
  const [counts, usage, memberRecords, plans, riskDrivers] = await Promise.all([
    NvOrganization.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    NvUsageRecord.find({org_id:{$in:data.map(o=>o._id)},period:monthKey()}).select("org_id metrics").lean(),
    NvMembership.aggregate([
      { $match: { org_id: { $in: data.map(o => o._id) }, status: "active", $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] } },
      { $group: { _id: "$org_id", userIds: { $addToSet: "$user_id" } } },
    ]),
    NvOrganization.distinct("planSlug"),
    NvOrganization.distinct("health.signals.key"),
  ]);
  ok(res, data.map(o=>{
    const userIds = new Set((memberRecords.find(m=>String(m._id)===String(o._id))?.userIds || []).map(String));
    // Legacy owner records need not have a separate membership yet. Count the
    // owner once without relying on the obsolete embedded members snapshot.
    if (o.owner_id?._id) userIds.add(String(o.owner_id._id));
    return {...o,memberCount:userIds.size,usagePercent:usagePercent(usage.find(u=>String(u.org_id)===String(o._id))?.metrics)};
  }), "Organizations fetched", { meta: { ...meta, plans:plans.filter(Boolean), riskDrivers:riskDrivers.filter(Boolean), counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) } });
});
export const orgGet = orgCrud.get;
export const orgUpdate = orgCrud.update;
export const orgDelete = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const org = await NvOrganization.findById(req.params.id);
  if (!org) throw new AppError(404, "Organization not found");
  if (org.status === "active") throw new AppError(400, "Suspend or churn the organization before deleting");
  await org.deleteOne();
  await logAudit(req, { action: "Organization deleted", category: "data", entityType: "NvOrganization", entityId: org._id, entityName: org.name });
  ok(res, { _id: org._id }, "Organization deleted");
});

/** POST /novya/management/organizations — optionally creates the owner login (existing User, role business_owner) */
export const orgCreate = catchAsync(async (req, res) => {
  const { owner, plan_slug } = req.body;
  const allowed = ["name","legalName","industry","country","region","locations","contacts","legal","tags","notes","owner_id","billingCycle"];
  const rest = Object.fromEntries(allowed.filter(k=>req.body[k]!==undefined).map(k=>[k,req.body[k]]));
  if (!rest.name) throw new AppError(400, "name is required");
  if (rest.billingCycle && !["monthly","annual"].includes(rest.billingCycle)) throw new AppError(400,"Invalid billing cycle");
  let plan = null;
  if (plan_slug) { plan = await SubscriptionPlan.findOne({ slug: plan_slug, isActive:true }); if (!plan) throw new AppError(404, "Active plan not found"); }
  let owner_id = rest.owner_id;
  if (owner_id) {
    assertId(owner_id,"owner_id");
    if (!(await User.exists({ _id:owner_id,role:"business_owner" }))) throw new AppError(400,"Owner must be an existing business owner account");
    if (await NvOrganization.exists({ owner_id })) throw new AppError(409,"This owner already has an organization");
  }
  let newOwner;
  if (!owner_id && owner?.email) {
    const exists = await User.findOne({ email: owner.email.toLowerCase() });
    if (exists) throw new AppError(409, "A user with this email already exists");
    // An explicit password is kept for compatibility; otherwise the owner is invited by email.
    newOwner = await User.create({ name: owner.name || rest.name, email: owner.email.toLowerCase(), businessName: rest.name, password: owner.password || crypto.randomBytes(32).toString("base64url"), role: "business_owner", addedBy: req.user._id, verificationInfo: { verified: true } });
    owner_id = newOwner._id;
  }
  const billingCycle = rest.billingCycle || "monthly";
  const org = await NvOrganization.create({
    ...rest, owner_id, org_code: genCode("ORG"), status: plan ? "trial" : "onboarding",
    plan_id: plan?._id, planSlug: plan?.slug || "", billingCycle, mrr: plan ? (billingCycle === "annual" ? plan.annualPrice / 12 : plan.monthlyPrice) : 0, annualValue: plan ? (billingCycle === "annual" ? plan.annualPrice : plan.monthlyPrice * 12) : 0,
    trialEndsAt: plan ? new Date(Date.now() + 14 * 86400000) : undefined, onboarding: { tasks: DEFAULT_ONBOARDING, progress: 0, startedAt: new Date() },
  });
  await NvOrgActivity.create({ org_id: org._id, type: "system", title: "Organization created", actor_id: req.user._id, actorName: req.user.name });
  await logAudit(req, { action: "Organization created", category: "data", entityType: "NvOrganization", entityId: org._id, entityName: org.name });
  const ownerInvitation = newOwner && !owner.password
    ? await sendOwnerInvitation(newOwner, { businessName: org.name, invitedBy: req.user.name })
    : undefined;
  created(res, { organization: org, ownerInvitation }, "Organization created");
});

/** GET organizations/overview — Management → Overview KPIs */
export const orgOverview = catchAsync(async (req, res) => {
  const [byStatus, byPlan, health, newThisMonth, mrr] = await Promise.all([
    NvOrganization.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    NvOrganization.aggregate([{ $match: { status: { $in: ["active", "trial"] } } }, { $group: { _id: "$planSlug", n: { $sum: 1 }, mrr: { $sum: "$mrr" } } }]),
    NvOrganization.aggregate([{ $group: { _id: "$health.level", n: { $sum: 1 } } }]),
    NvOrganization.countDocuments({ createdAt: { $gte: daysAgo(30) } }),
    NvOrganization.aggregate([{ $match: { status: "active" } }, { $group: { _id: null, v: { $sum: "$mrr" } } }]),
  ]);
  const [organizations,customerCount,invoices,escalations,recentActivity] = await Promise.all([
    NvOrganization.find().select("status health mrr annualValue currency billingStatus renewalDate createdAt planSlug").lean(),
    Customer.countDocuments(),
    NvInvoice.find({status:{$in:["open","overdue"]}}).select("status total dueAt").lean(),
    NvEscalation.find({state:{$ne:"closed"}}).select("priority title state").lean(),
    NvOrgActivity.find().sort({createdAt:-1}).limit(8).populate("org_id","name").lean(),
  ]);
  const nextMonth = new Date(Date.now()+30*86400000);
  const riskDrivers=new Map();for(const org of organizations.filter(o=>o.health?.computedAt))for(const signal of org.health.signals||[]){const driver=riskDrivers.get(signal.key)||{key:signal.key,label:signal.label,n:0};driver.n++;riskDrivers.set(signal.key,driver);}
  ok(res, { byStatus, byPlan, health, newThisMonth, mrr: mrr[0]?.v || 0, portfolio:portfolioSummary(organizations),customerCount,
    renewals:organizations.filter(o=>o.renewalDate && o.renewalDate>=new Date() && o.renewalDate<=nextMonth).length,
    trials:organizations.filter(o=>o.status==="trial").length,riskDrivers:[...riskDrivers.values()].sort((a,b)=>b.n-a.n),annualContractValue:organizations.filter(o=>["active","trial"].includes(o.status)).reduce((s,o)=>s+Number(o.annualValue||0),0),
    billing:{open:invoices.length,overdue:invoices.filter(i=>i.status==="overdue").length,openAmount:invoices.reduce((s,i)=>s+i.total,0),overdueAmount:invoices.filter(i=>i.status==="overdue").reduce((s,i)=>s+i.total,0)},
    escalations:escalations.length,criticalEscalations:escalations.filter(e=>e.priority==="urgent").length,recentActivity,
  }, "Organizations overview");
});

/** GET organizations/:id/overview — the Organization Record header + tabs summary */
export const orgRecord = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const org = await NvOrganization.findById(req.params.id).populate("owner_id", "name email").lean();
  if (!org) throw new AppError(404, "Organization not found");
  const [invoices, contracts, activity, usage] = await Promise.all([
    NvInvoice.find({ org_id: org._id }).sort({ issuedAt: -1 }).limit(5).lean(),
    NvContract.find({ org_id: org._id }).sort({ createdAt: -1 }).lean(),
    NvOrgActivity.find({ org_id: org._id }).sort({ createdAt: -1 }).limit(8).lean(),
    NvUsageRecord.findOne({ org_id: org._id, period: monthKey() }).lean(),
  ]);
  ok(res, { organization: org, billing: { currentPlan: org.planSlug, mrr: org.mrr, status: org.billingStatus, renewalDate: org.renewalDate, autoRenew: org.autoRenew, recent: invoices }, contract:contracts.find(c=>["active","signed"].includes(c.status)) || null,contracts, usage,usagePercent:usagePercent(usage?.metrics), activity }, "Organization record");
});

export const orgUsage = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const periods = await NvUsageRecord.find({ org_id: req.params.id }).sort({ period: -1 }).limit(Number(req.query.months) || 6).lean();
  ok(res, { current: periods.find((p) => p.period === monthKey()) || periods[0] || null, history: periods }, "Usage fetched");
});

/** PUT organizations/:id/usage { period?, metrics:[{key,label,unit,used,included,overageRate}] } — metering ingestion */
export const orgUpsertUsage = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const period = req.body.period || monthKey();
  const metrics = (req.body.metrics || []).map((m) => {
    const overage = m.included >= 0 && m.used > m.included ? m.used - m.included : 0;
    return { ...m, overage, overageCost: Math.round(overage * (m.overageRate || 0) * 100) / 100 };
  });
  const rec = await NvUsageRecord.findOneAndUpdate({ org_id: req.params.id, period }, { metrics, totalOverage: metrics.reduce((s, m) => s + m.overageCost, 0) }, { upsert: true, returnDocument: 'after' });
  ok(res, rec, "Usage updated");
});

export const orgAgents = catchAsync(async (req, res) => { assertId(req.params.id); const o = await NvOrganization.findById(req.params.id).select("aiAgents name"); if (!o) throw new AppError(404, "Organization not found"); ok(res, o.aiAgents, "AI agents"); });
export const orgUpdateAgent = catchAsync(async (req, res) => {
  assertId(req.params.id);
  if(!/^[a-z0-9_-]{1,80}$/i.test(req.params.key))throw new AppError(400,"Invalid agent key");
  const body=Object.fromEntries(["name","channel","status","provider","phoneNumber"].filter(key=>req.body[key]!==undefined).map(key=>[key,req.body[key]]));
  const o = await NvOrganization.findById(req.params.id);
  if (!o) throw new AppError(404, "Organization not found");
  let a = o.aiAgents.find((x) => x.key === req.params.key);
  if (!a) { o.aiAgents.push({ key: req.params.key, ...body }); } else { Object.assign(a, body); if (body.status === "live" && !a.liveSince) a.liveSince = new Date(); }
  await o.save();
  await logAudit(req, { action: `AI agent ${req.params.key} updated`, category: "config", entityType: "NvOrganization", entityId: o._id, entityName: o.name, after: req.body });
  ok(res, o.aiAgents, "AI agent updated");
});

export const orgMembers = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const o = await NvOrganization.findById(req.params.id).select("owner_id").populate("owner_id", "name email");
  if (!o) throw new AppError(404, "Organization not found");
  const memberships = await NvMembership.find({ org_id: o._id, ...(o.owner_id ? { user_id: { $ne: o.owner_id._id } } : {}) })
    .populate("user_id", "name email verificationInfo.verified").lean();
  const members = memberships.filter(m => m.user_id).map(m => ({
    _id: m._id, user_id: m.user_id._id, name: m.user_id.name,
    email: m.user_id.email, role: m.role, status: m.status,
    verified: m.user_id.verificationInfo?.verified === true,
    expiresAt: m.expiresAt, locationIds: m.locationIds, revision: m.__v,
  }));
  ok(res, { owner: o.owner_id, members }, "Members");
});
export const orgSetMemberRole = catchAsync(async (req, res) => {
  assertId(req.params.id);
  assertId(req.params.memberId, "membership");
  await assertPermission(req.user,"management.administer");
  const o = await NvOrganization.findById(req.params.id).select("owner_id name");
  if (!o) throw new AppError(404, "Organization not found");
  const { role, revision } = req.body;
  if (Object.keys(req.body).some(key => !["role", "revision"].includes(key)) ||
      !["manager", "employee", "front_desk", "billing"].includes(role) || !Number.isInteger(revision))
    throw new AppError(400, "Choose an organization role and current revision; identity verification and capability grants cannot be edited here");
  let updated, previous;
  await mongoose.connection.transaction(async session => {
    const member = await NvMembership.findOne({ _id: req.params.memberId, org_id: o._id }).session(session);
    if (!member) throw new AppError(404, "Membership not found");
    if (String(member.user_id) === String(o.owner_id) || member.role === "owner")
      throw new AppError(403, "Ownership transfer requires a separate reviewed migration");
    if (String(member.user_id) === String(req.user._id)) throw new AppError(403, "Use an independent administrator for your own membership change");
    if (member.status !== "active" || (member.expiresAt && member.expiresAt <= new Date()))
      throw new AppError(409, "Only an active, unexpired membership can be changed");
    if (member.__v !== revision) throw new AppError(409, "Membership changed. Refresh before saving");
    previous = member.role;
    if (previous === role) { updated = member.toObject(); return; }
    // Roles and explicit capability grants are separate. Never manufacture
    // capabilities or change identity verification from this editor.
    member.role = role; member.increment(); await member.save({ session });
    await User.updateOne({ _id: member.user_id }, { $inc: { tokenVersion: 1 } }, { session });
    updated = member.toObject();
  });
  await logAudit(req,{action:previous === role ? "Organization membership reviewed" : "Organization membership role updated",category:"access",entityType:"NvMembership",entityId:updated._id,entityName:o.name,before:{role:previous},after:{role},meta:{orgId:o._id,userId:updated.user_id}});
  ok(res, { _id: updated._id, role: updated.role, status: updated.status, revision: updated.__v }, previous === role ? "Membership unchanged" : "Membership updated; existing sessions revoked");
});

export const orgIntegrations = catchAsync(async (req, res) => { assertId(req.params.id); const o = await NvOrganization.findById(req.params.id).select("integrations"); if (!o) throw new AppError(404, "Organization not found"); ok(res, o.integrations, "Integrations"); });
export const orgUpsertIntegration = catchAsync(async (req, res) => {
  assertId(req.params.id);
  if(!/^[a-z0-9_-]{1,80}$/i.test(req.params.provider))throw new AppError(400,"Invalid provider key");
  const o = await NvOrganization.findById(req.params.id);
  if (!o) throw new AppError(404, "Organization not found");
  const i = o.integrations.find((x) => x.provider === req.params.provider);
  const patch = Object.fromEntries(["status","detail"].filter(key=>req.body[key]!==undefined).map(key=>[key,req.body[key]]));
  if(patch.status==="connected"&&i?.status!=="connected")patch.connectedAt=new Date();
  if (i) Object.assign(i, patch); else o.integrations.push({ provider: req.params.provider, ...patch });
  await o.save();
  await logAudit(req,{action:"Organization integration configuration updated",category:"config",entityType:"NvOrganization",entityId:o._id,entityName:o.name,meta:{provider:req.params.provider,status:patch.status}});
  ok(res, o.integrations, "Integration updated");
});

export const orgHealth = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const o = await NvOrganization.findById(req.params.id);
  if (!o) throw new AppError(404, "Organization not found");
  const health = req.query.refresh === "false" ? o.health : await refreshOrgHealth(o);
  const esc = await NvEscalation.find({ org_id: o._id, state: { $ne: "closed" } }).select("esc_code title state priority").lean();
  ok(res, { health, openEscalations: esc }, "Health & risk");
});

export const healthBoard = catchAsync(async (req, res) => {
  const filter = req.query.level ? { "health.level": req.query.level } : { "health.level": { $in: ["watch", "at_risk", "critical"] } };
  const { data, meta } = await paginate(NvOrganization, filter, req.query, { sortBy: "health.score", sortDir: "asc", select: "name org_code planSlug mrr health status" });
  ok(res, data, "Health & risk board", { meta });
});

export const orgActivity = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { data, meta } = await paginate(NvOrgActivity, { org_id: req.params.id }, req.query);
  ok(res, data, "Activity fetched", { meta });
});

export const managementActivity = catchAsync(async(req,res) => {
  const filter = {...searchFilter(req.query.q,["title","detail","actorName"])};
  if (req.query.type) filter.type=req.query.type;
  if (req.query.actor) filter.actorName=req.query.actor;
  const todayStart=new Date();todayStart.setUTCHours(0,0,0,0);
  const [page,total,types,actors,recent,today] = await Promise.all([
    paginate(NvOrgActivity,filter,req.query,{populate:[{path:"org_id",select:"name org_code"}]}),
    NvOrgActivity.countDocuments(),NvOrgActivity.aggregate([{$group:{_id:"$type",n:{$sum:1}}}]),NvOrgActivity.distinct("actorName"),NvOrgActivity.countDocuments({createdAt:{$gte:daysAgo(7)}}),
    NvOrgActivity.countDocuments({createdAt:{$gte:todayStart}}),
  ]);
  ok(res,page.data,"Management activity",{meta:{...page.meta,totalEvents:total,byType:types,actors:actors.filter(Boolean),recent,today}});
});

/** POST organizations/:id/suspend | reactivate | change-plan — go through the same executors as Workflows / Approvals */
export const orgSuspendPreview = catchAsync(async (req, res) => { ok(res, await previewExecutor("suspend_organization", { org_id: req.params.id, ...req.body }), "Impact preview"); });
export const orgSuspend = catchAsync(async (req, res) => {
  const params = { ...req.body, org_id: req.params.id };
  const impact = await previewExecutor("suspend_organization", params);
  const approval = await createApproval({type:"account_action",title:"Suspend organization",entityType:"NvOrganization",entity_id:req.params.id,org_id:req.params.id,user:req.user,executor:{kind:"suspend_organization",params}});
  created(res, {approval,impact}, "Suspension submitted for independent approval");
});
export const orgReactivate = catchAsync(async (req, res) => {
  const params = { org_id: req.params.id };
  const impact = await previewExecutor("reactivate_organization", params);
  const approval = await createApproval({type:"account_action",title:"Reactivate organization",entityType:"NvOrganization",entity_id:req.params.id,org_id:req.params.id,user:req.user,executor:{kind:"reactivate_organization",params}});
  created(res, {approval,impact}, "Reactivation submitted for independent approval");
});
export const orgChangePlan = catchAsync(async (req, res) => {
  // Plan changes are not available here until they are wired to the Stripe billing flow (the executor always refuses).
  throw new AppError(409, "Plan changes are not available from the admin dashboard yet; use the subscription billing flow");
  const params = { org_id: req.params.id, plan_slug: req.body.plan_slug, billing_cycle: req.body.billing_cycle };
  const impact = await previewExecutor("change_plan", params);
  const approval = await createApproval({ type: "plan_change", title: "Plan change", entityType: "NvOrganization", entity_id: req.params.id, org_id: req.params.id, user: req.user, executor: { kind: "change_plan", params } });
  created(res, {approval,impact}, "Plan change submitted for independent approval");
});

export const orgOnboardingTask = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const o = await NvOrganization.findById(req.params.id);
  const t = o?.onboarding.tasks.find((x) => x.key === req.params.key);
  if (!t) throw new AppError(404, "Onboarding task not found");
  t.done = req.body.done !== false; t.doneAt = t.done ? new Date() : undefined;
  recalcProgress(o);
  if (o.onboarding.progress === 100) { o.onboarding.completedAt = new Date(); if (o.status === "onboarding") o.status = "active"; }
  await o.save();
  ok(res, o.onboarding, "Onboarding updated");
});

// ═════════ Contracts ═════════
const assertOrgExists = async (id) => { assertId(id, "org_id"); if (!(await NvOrganization.exists({ _id: id }))) throw new AppError(404, "Organization not found"); };
export const contractCrud = makeCrud(NvContract, { label: "Contract", searchFields: ["title", "contract_code"], filterFields: ["org_id", "status", "type"], codeField: "contract_code", codePrefix: "CTR", populate: [{ path: "org_id", select: "name org_code" }], beforeCreate: async (b) => { await assertOrgExists(b.org_id); return b; } });

// ═════════ Plans & Billing ═════════
export const invoiceCrud = makeCrud(NvInvoice, { label: "Invoice", searchFields: ["invoice_no"], filterFields: ["org_id", "status", "period"], codeField: "invoice_no", codePrefix: "INV", populate: [{ path: "org_id", select: "name org_code" }], defaultSort: "issuedAt",
  beforeCreate: async (b) => (await assertOrgExists(b.org_id), { ...b, invoice_no: b.invoice_no || `INV-${new Date().getFullYear()}-${genCode("N").slice(2)}`, dueAt: b.dueAt || new Date(Date.now() + 14 * 86400000) }) });

export const markInvoicePaid = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const inv = await NvInvoice.findById(req.params.id);
  if (!inv) throw new AppError(404, "Invoice not found");
  inv.set({ status: "paid", paidAt: new Date(), paymentMethod: req.body.paymentMethod || inv.paymentMethod });
  await inv.save();
  if (inv.org_id) { const stillOverdue = await NvInvoice.countDocuments({ org_id: inv.org_id, status: "overdue" }); await NvOrganization.findByIdAndUpdate(inv.org_id, { billingStatus: stillOverdue ? "overdue" : "healthy" }); }
  await logAudit(req, { action: "Invoice marked paid", category: "finance", entityType: "NvInvoice", entityId: inv._id, entityName: inv.invoice_no });
  ok(res, inv, "Invoice marked paid");
});

/** GET /management/plans-billing — Management → Plans & Billing overview across organizations */
export const plansBilling = catchAsync(async (req, res) => {
  const [plans, dist, overdue, renewals] = await Promise.all([
    SubscriptionPlan.find({ isActive: true }).sort({ sortOrder: 1 }).select("name slug monthlyPrice annualPrice currency limits features isCustom").lean(),
    NvOrganization.aggregate([{ $match: { status: { $in: ["active", "trial"] } } }, { $group: { _id: "$planSlug", orgs: { $sum: 1 }, mrr: { $sum: "$mrr" } } }]),
    NvInvoice.aggregate([{ $match: { status: "overdue" } }, { $group: { _id: null, n: { $sum: 1 }, total: { $sum: "$total" } } }]),
    NvOrganization.find({ renewalDate: { $gte: new Date(), $lte: new Date(Date.now() + 60 * 86400000) } }).select("name planSlug renewalDate mrr").sort({ renewalDate: 1 }).limit(10).lean(),
  ]);
  ok(res, { plans: plans.map((p) => ({ ...p, ...(dist.find((d) => d._id === p.slug) || { orgs: 0, mrr: 0 }) })), overdue: overdue[0] || { n: 0, total: 0 }, upcomingRenewals: renewals }, "Plans & billing");
});

// ═════════ Customers (end-customers of organizations — existing Customer model) ═════════
export const customerList = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["name", "email", "phone"]) };
  if (req.query.status === "vip") filter.tags = "VIP";
  else if (req.query.status) filter.status = req.query.status;
  if (req.query.group) filter.tags = req.query.group;
  if (req.query.org_id) { assertId(req.query.org_id, "org_id"); const o = await NvOrganization.findById(req.query.org_id).select("owner_id"); filter.$and = [{ $or: [{ org_id: req.query.org_id }, { org_id: null, owner_id: o?.owner_id || null }] }]; }
  const allowedSorts = ["createdAt", "name", "lastAppointment", "totalSpend"];
  const { data, meta } = await paginate(Customer, filter, { ...req.query, sortBy: allowedSorts.includes(req.query.sortBy) ? req.query.sortBy : "createdAt" }, { select:"name email phone owner_id org_id status tags createdAt lastAppointment totalSpend loyaltyPoints currency location",populate: [{ path: "owner_id", select: "name" }] });
  const owners = [...new Set(data.map((c) => c.owner_id?._id).filter(Boolean))];
  const orgs = await NvOrganization.find({ $or: [{ owner_id: { $in: owners } }, { _id: { $in: data.map(c => c.org_id).filter(Boolean) } }] }).select("name owner_id org_code currency").lean();
  const next = await Appointment.find({ customer: { $in: data.map(c => c._id) }, appointmentDate: { $gte: new Date(new Date().setHours(0,0,0,0)) }, status: { $in: ["upcoming", "rescheduled"] } }).select("customer appointmentDate startTime service").sort({ appointmentDate: 1, startTime: 1 }).lean();
  const groups = await Customer.distinct("tags");
  ok(res, data.map((c) => ({ ...c, organization: orgs.find((o) => c.org_id ? String(o._id) === String(c.org_id) : String(o.owner_id) === String(c.owner_id?._id)) || null, nextAppointment: next.find(a => String(a.customer) === String(c._id)) || null })), "Customers fetched", { meta: { ...meta, groups } });
});

export const customerCreate = catchAsync(async (req, res) => {
  assertId(req.body.org_id, "org_id");
  const org = await NvOrganization.findById(req.body.org_id).select("owner_id locations currency");
  if (!org?.owner_id) throw new AppError(400, "Select an organization with an owner account");
  const { firstName, lastName, name, email, phone, tags, notes, location, marketingConsent } = req.body;
  if (location && !org.locations.some(l => [l.name, `${l.city} · ${l.name}`].includes(location))) throw new AppError(400, "Select a location belonging to this organization");
  const customer = await Customer.create({ name: name || [firstName, lastName].filter(Boolean).join(" "), firstName, lastName, email, phone, tags, notes, location, marketingConsent, org_id: org._id, currency: org.currency?.toUpperCase() || "EUR", owner_id: org.owner_id });
  if (notes?.trim()) await NvCustomerNote.create({ customer_id: customer._id, text: notes.trim(), title: "Customer profile note", category: "preferences", author_id: req.user._id, authorName: req.user.name });
  await logAudit(req, { action: "Customer created", category: "data", entityType: "Customer", entityId: customer._id, entityName: customer.name });
  created(res, customer, "Customer created");
});

export const userDirectory = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["name", "email"]) };
  if (req.query.role) filter.role = req.query.role;
  // Organization setup picks only owners who do not already own an organization.
  if (req.query.withoutOrganization === "true") filter._id = { $nin: await NvOrganization.distinct("owner_id") };
  const { data, meta } = await paginate(User, filter, req.query, { select: "name email role isBlocked createdAt" });
  ok(res, data, "User directory", { meta });
});
export const userDirectoryRecord = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const user = await User.findById(req.params.id).select("name email role isBlocked createdAt").lean();
  if (!user) throw new AppError(404, "User not found");
  ok(res, user, "User record");
});

export const customerRecord = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const c = await Customer.findById(req.params.id).lean();
  if (!c) throw new AppError(404, "Customer not found");
  const org=await NvOrganization.findOne(c.org_id ? { _id:c.org_id } : {owner_id:c.owner_id}).select("name org_code locations currency").lean();
  const grant=await findTenantAccess(req.user,org?._id,"customer.read");
  const [appointments, payments, notes, docs] = await Promise.all([
    Appointment.find({ customer: c._id }).sort({ appointmentDate: -1, startTime: -1 }).select("appointmentDate startTime endTime status service title location customer employee").populate("employee", "name").lean(),
    Accounting.find({ customer_id: c._id, owner_id: c.owner_id, type: { $in: ["payment", "refund", "invoice"] } }).sort({ transaction_date: -1 }).lean(),
    grant?NvCustomerNote.find({ customer_id: c._id }).sort({ pinned: -1, createdAt: -1 }).lean():[],
    grant?NvCustomerDoc.find({ customer_id: c._id }).sort({ createdAt: -1 }).lean():[],
  ]);
  if(grant)await requireTenantAccess(req,org._id,"customer.read");
  else delete c.notes;
  const metrics = customerMetrics(c, appointments, payments, docs, notes);
  const upcoming = appointments.filter(a => new Date(a.appointmentDate) >= new Date(new Date().setHours(0,0,0,0)) && ["upcoming", "rescheduled"].includes(a.status)).sort((a,b) => new Date(a.appointmentDate)-new Date(b.appointmentDate) || a.startTime.localeCompare(b.startTime))[0];
  ok(res, { customer: c, organization: org, metrics, lifetimeValue: metrics.lifetimeValue, totalAppointments: metrics.totalAppointments, lastVisit: appointments.find(a=>a.status==="completed")?.appointmentDate || c.lastAppointment, upcomingAppointment: upcoming, appointments, payments, notes, documents: docs, activity: customerTimeline(appointments, payments, notes), tenantAccess:{allowed:!!grant,scope:grant?.scope,expiresAt:grant?.expiresAt,orgId:org?._id} }, "Customer record");
});

export const customerNotes = catchAsync(async (req, res) => { assertId(req.params.id); ok(res, await NvCustomerNote.find({ customer_id: req.params.id }).sort({ pinned: -1, createdAt: -1 }), "Notes"); });
export const customerAddNote = catchAsync(async (req, res) => { assertId(req.params.id); if (!req.body.text?.trim()) throw new AppError(400, "text is required"); created(res, await NvCustomerNote.create({ customer_id: req.params.id, text: req.body.text.trim(), title: req.body.title, category: req.body.category, tags: req.body.tags, pinned: !!req.body.pinned, author_id: req.user._id, authorName: req.user.name }), "Note added"); });
export const customerUpdateNote = catchAsync(async (req,res) => {
  assertId(req.params.noteId); const patch = {};
  ["title", "text", "category", "tags", "pinned"].forEach(key => { if (req.body[key] !== undefined) patch[key] = req.body[key]; });
  const note = await NvCustomerNote.findOneAndUpdate({ _id:req.params.noteId, customer_id:req.params.id }, patch, { returnDocument: 'after', runValidators:true });
  if (!note) throw new AppError(404, "Note not found");
  ok(res, note, "Note updated");
});
export const customerDeleteNote = catchAsync(async (req, res) => { assertId(req.params.noteId); await NvCustomerNote.deleteOne({ _id: req.params.noteId, customer_id: req.params.id }); ok(res, { _id: req.params.noteId }, "Note deleted"); });
export const customerDocs = catchAsync(async (req, res) => { assertId(req.params.id); ok(res, await NvCustomerDoc.find({ customer_id: req.params.id }).sort({ createdAt: -1 }), "Documents"); });
export const customerPrivateAccess = catchAsync(async(req,res,next)=>{
  assertId(req.params.id);const customer=await Customer.findById(req.params.id).select("owner_id org_id").lean();
  if(!customer)throw new AppError(404,"Customer not found");
  const org=await NvOrganization.findOne(customer.org_id ? {_id:customer.org_id} : {owner_id:customer.owner_id}).select("_id").lean();
  await requireTenantAccess(req,org?._id,req.method==="GET"?"customer.read":"customer.write");next();
});
export const customerPayments = catchAsync(async (req,res) => {
  assertId(req.params.id);
  const customer=await Customer.findById(req.params.id).select("owner_id");
  if (!customer) throw new AppError(404,"Customer not found");
  const { data,meta }=await paginate(Accounting,{ customer_id:customer._id,owner_id:customer.owner_id,type:{ $in:["payment","refund","invoice"] } },req.query,{ sortBy:"transaction_date",select:"transaction_id amount type status dueDate transaction_date customer_id currency" });
  ok(res,data,"Customer payment records",{meta});
});
export const customerUploadDoc = catchAsync(async (req,res) => {
  assertId(req.params.id);
  if (!(await Customer.exists({ _id:req.params.id }))) throw new AppError(404,"Customer not found");
  if (!req.file || req.file.size>25*1024*1024) throw new AppError(400,"Choose a file of at most 25 MB");
  const upload=await uploadOnCloudinary(req.file.buffer,{ resource_type:"raw",folder:"novya/customer-documents" });
  if (!upload?.secure_url) throw new AppError(502,"Document upload failed");
  const document=await NvCustomerDoc.create({ customer_id:req.params.id,name:req.body.name||req.file.originalname,type:req.body.type||"other",file:{url:upload.secure_url,public_id:upload.public_id,mime:req.file.mimetype,sizeBytes:req.file.size},uploadedBy:req.user._id });
  await logAudit(req,{ action:"Customer document uploaded",category:"data",entityType:"NvCustomerDoc",entityId:document._id,entityName:document.name });
  created(res,document,"Document uploaded");
});
export const customerAppointments = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { data, meta } = await paginate(Appointment, { customer: req.params.id }, req.query, { select:"appointmentDate startTime endTime status service customer",sortBy: "appointmentDate" });
  ok(res, data, "Appointments", { meta });
});
export const customerUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const current = await Customer.findById(req.params.id);
  if (!current) throw new AppError(404, "Customer not found");
  const patch = {}; ["name", "firstName", "lastName", "email", "phone", "tags", "status", "location", "marketingConsent", "preferences"].forEach((k) => req.body[k] !== undefined && (patch[k] = req.body[k]));
  if (patch.firstName !== undefined || patch.lastName !== undefined) patch.name = [patch.firstName ?? current.firstName, patch.lastName ?? current.lastName].filter(Boolean).join(" ");
  const orgId = req.body.org_id || current.org_id;
  if (req.body.org_id) assertId(req.body.org_id, "org_id");
  const org = orgId ? await NvOrganization.findById(orgId) : await NvOrganization.findOne({owner_id:current.owner_id});
  if (req.body.org_id) {
    if (!org?.owner_id) throw new AppError(400, "Select an organization with an owner account");
    const sourceOrg = await NvOrganization.findOne(current.org_id ? {_id:current.org_id} : {owner_id:current.owner_id});
    if (sourceOrg && String(sourceOrg._id) !== String(org._id)) {
      const history = await Promise.all([Appointment.exists({customer:current._id}), Accounting.exists({customer_id:current._id}), NvCustomerNote.exists({customer_id:current._id}), NvCustomerDoc.exists({customer_id:current._id})]);
      if (history.some(Boolean)) throw new AppError(400, "Customers with existing tenant records cannot be reassigned. Keep the current organization.");
    }
    patch.org_id = org._id; patch.owner_id = org.owner_id;
  }
  if (patch.location && !org?.locations.some(l => [l.name, `${l.city} · ${l.name}`].includes(patch.location))) throw new AppError(400, "Select a location belonging to this organization");
  if (req.body.notes !== undefined && req.body.notes !== current.notes) {
    const sourceOrg = await NvOrganization.findOne(current.org_id ? {_id:current.org_id} : {owner_id:current.owner_id});
    await requireTenantAccess(req, sourceOrg?._id, "customer.write");
    patch.notes = req.body.notes;
  }
  const c = await Customer.findByIdAndUpdate(req.params.id, patch, { returnDocument: 'after',runValidators:true }).select("-notes");
  if (!c) throw new AppError(404, "Customer not found");
  await logAudit(req, { action: "Customer updated", category: "data", entityType: "Customer", entityId: c._id, entityName: c.name });
  ok(res, c, "Customer updated");
});

export const customerDownloadDoc = catchAsync(async(req,res) => {
  assertId(req.params.docId);
  const doc = await NvCustomerDoc.findOne({_id:req.params.docId,customer_id:req.params.id}).select("+sampleContent");
  if (!doc) throw new AppError(404,"Document not found");
  if (doc.sampleContent) {
    res.setHeader("Content-Type","text/plain; charset=utf-8");
    res.setHeader("Content-Disposition",`attachment; filename="sample-document-${doc._id}.txt"`);
    return res.send(doc.sampleContent);
  }
  if (!/^https:\/\//i.test(doc.file?.url || "")) throw new AppError(404,"Document file is unavailable");
  res.redirect(doc.file.url);
});

export const customerReschedule = catchAsync(async(req,res) => {
  assertId(req.params.appointmentId);
  const appointment = await Appointment.findOne({_id:req.params.appointmentId,customer:req.params.id});
  if (!appointment) throw new AppError(404,"Appointment not found");
  if (!["upcoming","rescheduled"].includes(appointment.status)) throw new AppError(400,"Only upcoming appointments can be rescheduled");
  const {appointmentDate,startTime,endTime} = req.body;
  const validTime = value => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
  const day = new Date(appointmentDate);
  if (Number.isNaN(day.getTime()) || day < new Date(new Date().setHours(0,0,0,0)) || !validTime(startTime) || !validTime(endTime) || startTime >= endTime) throw new AppError(400,"Choose a future date and a valid time range");
  const clash = await Appointment.exists({_id:{$ne:appointment._id},employee:appointment.employee,appointmentDate:day,status:{$in:["upcoming","rescheduled","started","ongoing"]},startTime:{$lt:endTime},endTime:{$gt:startTime}});
  if (clash) throw new AppError(409,"This employee already has an appointment during that time");
  appointment.set({rescheduledFromDate:appointment.appointmentDate,rescheduledFromStartTime:appointment.startTime,rescheduledFromEndTime:appointment.endTime,appointmentDate:day,startTime,endTime,status:"rescheduled"});
  await appointment.save();
  await logAudit(req,{action:"Customer appointment rescheduled",category:"data",entityType:"Appointment",entityId:appointment._id,entityName:appointment.service});
  ok(res,appointment,"Appointment rescheduled");
});
