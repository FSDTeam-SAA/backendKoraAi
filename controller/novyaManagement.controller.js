import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import User from "../model/user.model.js";
import Customer from "../model/customer.model.js";
import Appointment from "../model/appointment.model.js";
import SubscriptionPlan from "../model/subscriptionPlan.model.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, monthKey, daysAgo, pct } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { NvOrganization, NvContract, NvInvoice, NvUsageRecord, NvCustomerNote, NvCustomerDoc, NvOrgActivity } from "../model/novyaOrg.model.js";
import { NvEscalation } from "../model/novyaSupport.model.js";
import { refreshOrgHealth, computeOrgHealth } from "../utils/novyaHealth.js";
import { previewExecutor, runExecutor } from "../utils/novyaExecutors.js";
import { createApproval } from "../utils/novyaApprovals.js";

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
});
export const orgList = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["name", "legalName", "org_code"]) };
  ["status", "planSlug", "region", "billingStatus"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  if (req.query.health) filter["health.level"] = req.query.health;
  const { data, meta } = await paginate(NvOrganization, filter, req.query, { select: "-members -integrations -aiAgents", populate: [{ path: "owner_id", select: "name email" }] });
  const counts = await NvOrganization.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  ok(res, data, "Organizations fetched", { meta: { ...meta, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) } });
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
  const { owner, plan_slug, ...rest } = req.body;
  if (!rest.name) throw new AppError(400, "name is required");
  let owner_id = rest.owner_id;
  let tempPassword;
  if (!owner_id && owner?.email) {
    const exists = await User.findOne({ email: owner.email.toLowerCase() });
    if (exists) throw new AppError(409, "A user with this email already exists");
    tempPassword = owner.password || genCode("Tmp").replace("-", "") + "!a";
    const u = await User.create({ name: owner.name || rest.name, email: owner.email.toLowerCase(), password: tempPassword, role: "business_owner", verificationInfo: { verified: true } });
    owner_id = u._id;
  }
  let plan = null;
  if (plan_slug) { plan = await SubscriptionPlan.findOne({ slug: plan_slug }); if (!plan) throw new AppError(404, "Plan not found"); }
  const billingCycle = rest.billingCycle || "monthly";
  const org = await NvOrganization.create({
    ...rest, owner_id, org_code: genCode("ORG"), status: plan ? "trial" : "onboarding",
    plan_id: plan?._id, planSlug: plan?.slug || "", billingCycle, mrr: plan ? (billingCycle === "annual" ? plan.annualPrice / 12 : plan.monthlyPrice) : 0, annualValue: plan ? (billingCycle === "annual" ? plan.annualPrice : plan.monthlyPrice * 12) : 0,
    trialEndsAt: plan ? new Date(Date.now() + 14 * 86400000) : undefined, onboarding: { tasks: DEFAULT_ONBOARDING, progress: 0, startedAt: new Date() },
  });
  await NvOrgActivity.create({ org_id: org._id, type: "system", title: "Organization created", actor_id: req.user._id, actorName: req.user.name });
  await logAudit(req, { action: "Organization created", category: "data", entityType: "NvOrganization", entityId: org._id, entityName: org.name });
  created(res, { organization: org, ownerTempPassword: tempPassword }, "Organization created"); // temp password shown once — deliver securely & force reset on first login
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
  ok(res, { byStatus, byPlan, health, newThisMonth, mrr: mrr[0]?.v || 0 }, "Organizations overview");
});

/** GET organizations/:id/overview — the Organization Record header + tabs summary */
export const orgRecord = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const org = await NvOrganization.findById(req.params.id).populate("owner_id", "name email").lean();
  if (!org) throw new AppError(404, "Organization not found");
  const [invoices, contract, activity, usage] = await Promise.all([
    NvInvoice.find({ org_id: org._id }).sort({ issuedAt: -1 }).limit(5).lean(),
    NvContract.findOne({ org_id: org._id, status: { $in: ["active", "signed"] } }).sort({ endDate: -1 }).lean(),
    NvOrgActivity.find({ org_id: org._id }).sort({ createdAt: -1 }).limit(8).lean(),
    NvUsageRecord.findOne({ org_id: org._id, period: monthKey() }).lean(),
  ]);
  ok(res, { organization: org, billing: { currentPlan: org.planSlug, mrr: org.mrr, status: org.billingStatus, renewalDate: org.renewalDate, autoRenew: org.autoRenew, recent: invoices }, contract, usage, activity }, "Organization record");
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
  const rec = await NvUsageRecord.findOneAndUpdate({ org_id: req.params.id, period }, { metrics, totalOverage: metrics.reduce((s, m) => s + m.overageCost, 0) }, { upsert: true, new: true });
  ok(res, rec, "Usage updated");
});

export const orgAgents = catchAsync(async (req, res) => { assertId(req.params.id); const o = await NvOrganization.findById(req.params.id).select("aiAgents name"); if (!o) throw new AppError(404, "Organization not found"); ok(res, o.aiAgents, "AI agents"); });
export const orgUpdateAgent = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const o = await NvOrganization.findById(req.params.id);
  if (!o) throw new AppError(404, "Organization not found");
  let a = o.aiAgents.find((x) => x.key === req.params.key);
  if (!a) { o.aiAgents.push({ key: req.params.key, ...req.body }); } else { Object.assign(a, req.body); if (req.body.status === "live" && !a.liveSince) a.liveSince = new Date(); }
  await o.save();
  await logAudit(req, { action: `AI agent ${req.params.key} updated`, category: "config", entityType: "NvOrganization", entityId: o._id, entityName: o.name, after: req.body });
  ok(res, o.aiAgents, "AI agent updated");
});

export const orgMembers = catchAsync(async (req, res) => { assertId(req.params.id); const o = await NvOrganization.findById(req.params.id).select("members owner_id").populate("owner_id", "name email"); if (!o) throw new AppError(404, "Organization not found"); ok(res, { owner: o.owner_id, members: o.members }, "Members"); });
export const orgSetMemberRole = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const o = await NvOrganization.findById(req.params.id);
  const m = o?.members.id(req.params.memberId);
  if (!m) throw new AppError(404, "Member not found");
  ["role", "verified"].forEach((k) => req.body[k] !== undefined && (m[k] = req.body[k]));
  await o.save();
  ok(res, m, "Member updated");
});

export const orgIntegrations = catchAsync(async (req, res) => { assertId(req.params.id); const o = await NvOrganization.findById(req.params.id).select("integrations"); if (!o) throw new AppError(404, "Organization not found"); ok(res, o.integrations, "Integrations"); });
export const orgUpsertIntegration = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const o = await NvOrganization.findById(req.params.id);
  if (!o) throw new AppError(404, "Organization not found");
  const i = o.integrations.find((x) => x.provider === req.params.provider);
  const patch = { ...req.body, connectedAt: req.body.status === "connected" ? new Date() : undefined };
  if (i) Object.assign(i, patch); else o.integrations.push({ provider: req.params.provider, ...patch });
  await o.save();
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

/** POST organizations/:id/suspend | reactivate | change-plan — go through the same executors as Workflows / Approvals */
export const orgSuspendPreview = catchAsync(async (req, res) => { ok(res, await previewExecutor("suspend_organization", { org_id: req.params.id, ...req.body }), "Impact preview"); });
export const orgSuspend = catchAsync(async (req, res) => {
  const r = await runExecutor("suspend_organization", { org_id: req.params.id, ...req.body }, { userId: req.user._id, req });
  await logAudit(req, { action: "Organization suspended", category: "access", entityType: "NvOrganization", entityId: req.params.id, entityName: r.organization, meta: req.body });
  ok(res, r, "Organization suspended");
});
export const orgReactivate = catchAsync(async (req, res) => {
  const r = await runExecutor("reactivate_organization", { org_id: req.params.id }, { userId: req.user._id, req });
  await logAudit(req, { action: "Organization reactivated", category: "access", entityType: "NvOrganization", entityId: req.params.id, entityName: r.organization });
  ok(res, r, "Organization reactivated");
});
export const orgChangePlan = catchAsync(async (req, res) => {
  const params = { org_id: req.params.id, plan_slug: req.body.plan_slug, billing_cycle: req.body.billing_cycle };
  if (req.body.requireApproval) {
    const a = await createApproval({ type: "plan_change", title: "Plan change", entityType: "NvOrganization", entity_id: req.params.id, org_id: req.params.id, user: req.user, executor: { kind: "change_plan", params } });
    return created(res, a, "Plan change submitted for approval");
  }
  const r = await runExecutor("change_plan", params, { userId: req.user._id, req });
  await logAudit(req, { action: "Plan changed", category: "finance", entityType: "NvOrganization", entityId: req.params.id, entityName: r.organization, meta: r });
  ok(res, r, "Plan changed");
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
export const contractCrud = makeCrud(NvContract, { label: "Contract", searchFields: ["title", "contract_code"], filterFields: ["org_id", "status", "type"], codeField: "contract_code", codePrefix: "CTR", populate: [{ path: "org_id", select: "name org_code" }] });

// ═════════ Plans & Billing ═════════
export const invoiceCrud = makeCrud(NvInvoice, { label: "Invoice", searchFields: ["invoice_no"], filterFields: ["org_id", "status", "period"], codeField: "invoice_no", codePrefix: "INV", populate: [{ path: "org_id", select: "name org_code" }], defaultSort: "issuedAt",
  beforeCreate: (b) => ({ ...b, invoice_no: b.invoice_no || `INV-${new Date().getFullYear()}-${genCode("N").slice(2)}`, dueAt: b.dueAt || new Date(Date.now() + 14 * 86400000) }) });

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
  if (req.query.status) filter.status = req.query.status;
  if (req.query.org_id) { const o = await NvOrganization.findById(req.query.org_id).select("owner_id"); filter.owner_id = o?.owner_id; }
  const { data, meta } = await paginate(Customer, filter, req.query, { populate: [{ path: "owner_id", select: "name" }] });
  const owners = [...new Set(data.map((c) => String(c.owner_id?._id)))];
  const orgs = await NvOrganization.find({ owner_id: { $in: owners } }).select("name owner_id org_code").lean();
  ok(res, data.map((c) => ({ ...c, organization: orgs.find((o) => String(o.owner_id) === String(c.owner_id?._id)) || null })), "Customers fetched", { meta });
});

export const customerRecord = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const c = await Customer.findById(req.params.id).lean();
  if (!c) throw new AppError(404, "Customer not found");
  const [org, upcoming, past, notes, docs] = await Promise.all([
    NvOrganization.findOne({ owner_id: c.owner_id }).select("name org_code").lean(),
    Appointment.findOne({ customer: c._id, startTime: { $gte: new Date() } }).sort({ startTime: 1 }).lean().catch(() => null),
    Appointment.countDocuments({ customer: c._id }).catch(() => 0),
    NvCustomerNote.find({ customer_id: c._id }).sort({ pinned: -1, createdAt: -1 }).limit(10).lean(),
    NvCustomerDoc.find({ customer_id: c._id }).sort({ createdAt: -1 }).lean(),
  ]);
  ok(res, { customer: c, organization: org, lifetimeValue: c.totalSpend, totalAppointments: c.totalAppointments || past, lastVisit: c.lastAppointment, upcomingAppointment: upcoming, notes, documents: docs }, "Customer record");
});

export const customerNotes = catchAsync(async (req, res) => { assertId(req.params.id); ok(res, await NvCustomerNote.find({ customer_id: req.params.id }).sort({ pinned: -1, createdAt: -1 }), "Notes"); });
export const customerAddNote = catchAsync(async (req, res) => { assertId(req.params.id); if (!req.body.text) throw new AppError(400, "text is required"); created(res, await NvCustomerNote.create({ customer_id: req.params.id, text: req.body.text, pinned: !!req.body.pinned, author_id: req.user._id, authorName: req.user.name }), "Note added"); });
export const customerDeleteNote = catchAsync(async (req, res) => { assertId(req.params.noteId); await NvCustomerNote.deleteOne({ _id: req.params.noteId, customer_id: req.params.id }); ok(res, { _id: req.params.noteId }, "Note deleted"); });
export const customerDocs = catchAsync(async (req, res) => { assertId(req.params.id); ok(res, await NvCustomerDoc.find({ customer_id: req.params.id }).sort({ createdAt: -1 }), "Documents"); });
export const customerAppointments = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { data, meta } = await paginate(Appointment, { customer: req.params.id }, req.query, { sortBy: "startTime" });
  ok(res, data, "Appointments", { meta });
});
export const customerUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const patch = {}; ["name", "email", "phone", "tags", "status", "notes"].forEach((k) => req.body[k] !== undefined && (patch[k] = req.body[k]));
  const c = await Customer.findByIdAndUpdate(req.params.id, patch, { new: true });
  if (!c) throw new AppError(404, "Customer not found");
  await logAudit(req, { action: "Customer updated", category: "data", entityType: "Customer", entityId: c._id, entityName: c.name });
  ok(res, c, "Customer updated");
});
