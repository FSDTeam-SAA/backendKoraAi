/**
 * Executor registry — the single place where "approved" admin actions turn into real changes.
 * Used by: Approvals (approve → execute), Workflows (confirm → execute), Kora Actions, Escalations, Payouts.
 *
 * Each executor: { label, risk, requiresApproval, preview(params) -> impact, execute(params, ctx) -> result }
 * ctx = { userId, req }
 */
import { assertPermission } from "./novyaPermissions.js";
import stripe,{isStripeConfigured} from './stripe.js';
import AppError from "../errors/AppError.js";
import User from "../model/user.model.js";
import Employee from "../model/employee.model.js";
import Lead from "../model/lead.model.js";
import Territory from "../model/territory.model.js";
import SubscriptionPlan from "../model/subscriptionPlan.model.js";
import { NvOrganization, NvInvoice, NvOrgActivity } from "../model/novyaOrg.model.js";
import { NvAutomation } from "../model/novyaWorkspace.model.js";
import { NvLiveSession } from "../model/novyaLive.model.js";
import { NvRefund, NvTransaction } from "../model/novyaFinance.model.js";
import { NvPayout, NvCommissionRule } from "../model/novyaSales.model.js";
import { genCode } from "./novyaHelpers.js";
import { refreshOrgHealth } from "./novyaHealth.js";
import { NvTask } from "../model/novyaOps.model.js";
import { NvTenantAccess } from "../model/novyaTenantAccess.model.js";
import { validateAccessRequest } from "./novyaTenantAccess.js";

const getOrg = async (id) => {
  const org = await NvOrganization.findById(id);
  if (!org) throw new AppError(404, "Organization not found");
  return org;
};

const orgUserIds = async (org) => {
  const ids = new Set();
  if (org.owner_id) ids.add(String(org.owner_id));
  (org.members || []).forEach((m) => m.user_id && ids.add(String(m.user_id)));
  if (org.owner_id) {
    const emps = await Employee.find({ owner_id: org.owner_id }).select("userId").lean();
    emps.forEach((e) => e.userId && ids.add(String(e.userId)));
  }
  return [...ids];
};

const note = (org, title, detail, ctx) =>
  NvOrgActivity.create({ org_id: org._id, type: "admin_action", title, detail, actor_id: ctx?.userId || null, actorName: ctx?.req?.user?.name || "System" });

export const executors = {
  grant_tenant_access:{
    label:"Grant purpose-bound tenant access",risk:"high",requiresApproval:true,
    async preview({grant_id}){
      const grant=await NvTenantAccess.findById(grant_id).lean();if(!grant||grant.status!=="pending")throw new AppError(400,"Access request is no longer pending");
      validateAccessRequest(grant);
      return {actorId:grant.actor_id,organizationId:grant.org_id,purpose:grant.purpose,scope:grant.scope,durationMinutes:grant.durationMinutes,starts:"After independent approval",readOnly:grant.scope.endsWith(".read")};
    },
    async execute({grant_id},ctx){
      await executors.grant_tenant_access.preview({grant_id});
      const grant=await NvTenantAccess.findById(grant_id);if(String(grant.actor_id)===String(ctx.userId))throw new AppError(403,"An independent approver must grant tenant access");
      if(!await User.exists({_id:grant.actor_id,role:"admin",isBlocked:{$ne:true}}))throw new AppError(400,"The requested staff account is inactive");
      await assertPermission({_id:grant.actor_id},grant.scope.startsWith("live.")?(grant.scope==="live.intervene"?"live.write":"live.read"):"management.read");
      if(grant.scope==="customer.write")await assertPermission({_id:grant.actor_id},"management.write");
      const updated=await NvTenantAccess.findOneAndUpdate({_id:grant_id,status:"pending"},{$set:{status:"active",approvedBy:ctx.userId,approvedAt:new Date(),expiresAt:new Date(Date.now()+grant.durationMinutes*60000)}},{returnDocument: 'after'});
      if(!updated)throw new AppError(409,"The access request has already changed");
      return {grantId:updated._id,scope:updated.scope,actorId:updated.actor_id,purpose:updated.purpose,expiresAt:updated.expiresAt};
    }
  },
  create_operational_request: {
    label: "Create an assigned operational request",
    risk: "medium",
    requiresApproval: true,
    async preview({ requestTitle, reason, assignee_id }) {
      const assignee = await User.findOne({ _id: assignee_id, role: "admin", isBlocked: { $ne: true } }).select("name");
      if (!assignee) throw new AppError(400, "Select an active internal staff account");
      if (!requestTitle?.trim() || !reason?.trim()) throw new AppError(400, "Request title and reason are required");
      return { request: requestTitle, assignedTo: assignee.name, purpose: reason, outcome: "Creates an assigned task after approval. External changes remain pending operator execution." };
    },
    async execute(params, ctx) {
      await executors.create_operational_request.preview(params);
      const task = await NvTask.create({ task_code: genCode("TSK"), title: params.requestTitle, description: params.reason, assignee_id: params.assignee_id, assignedBy: ctx.userId, dueDate: params.dueDate || undefined, source: "workflow", priority: "high" });
      return { taskId: task._id, taskCode: task.task_code, status: "Assigned for operator execution", externalChangeExecuted: false };
    },
  },
  suspend_organization: {
    label: "Suspend organization",
    risk: "high",
    requiresApproval: true, // Independent approval is required before changing access.
    async preview({ org_id, blockDashboard = true, pauseAutomations = true, keepInbound = false }) {
      const org = await getOrg(org_id);
      const users = await orgUserIds(org);
      const [automations, openConversations] = await Promise.all([
        NvAutomation.countDocuments({ org_id, status: "active" }),
        NvLiveSession.countDocuments({ org_id, status: { $in: ["active", "handoff"] } }),
      ]);
      return {
        organization: org.name,
        dashboardUsers: blockDashboard ? { label: "blocked", count: users.length } : { label: "unchanged", count: 0 },
        activeSessions: { label: "revoked", count: blockDashboard ? users.length : 0 },
        automations: { label: pauseAutomations ? "paused" : "unchanged", count: pauseAutomations ? automations : 0 },
        openConversations: { label: keepInbound ? "remain active" : "will be closed", count: openConversations },
        billing: "continues",
        dataRetention: "unchanged",
        reversible: true,
      };
    },
    async execute({ org_id, reason = "", until = null, blockDashboard = true, pauseAutomations = true, keepInbound = false }, ctx) {
      const org = await getOrg(org_id);
      if (org.status === "suspended") throw new AppError(400, "Organization is already suspended");
      let blocked = 0;
      if (blockDashboard) {
        const ids = await orgUserIds(org);
        const r = await User.updateMany({ _id: { $in: ids }, role: { $ne: "admin" } }, { isBlocked: true });
        blocked = r.modifiedCount ?? ids.length;
      }
      let paused = 0;
      if (pauseAutomations) {
        const r = await NvAutomation.updateMany({ org_id, status: "active" }, { status: "paused" });
        paused = r.modifiedCount || 0;
      }
      org.set({ status: "suspended", suspension: { active: true, reason, until, blockDashboard, pauseAutomations, keepInbound, by: ctx?.userId, at: new Date() } });
      await org.save();
      await note(org, "Organization suspended", reason, ctx);
      return { organization: org.name, usersBlocked: blocked, automationsPaused: paused };
    },
  },

  reactivate_organization: {
    label: "Reactivate organization",
    risk: "medium",
    async preview({ org_id }) {
      const org = await getOrg(org_id);
      return { organization: org.name, currentStatus: org.status, willRestore: ["dashboard access", "paused automations"] };
    },
    async execute({ org_id }, ctx) {
      const org = await getOrg(org_id);
      const ids = await orgUserIds(org);
      await User.updateMany({ _id: { $in: ids } }, { isBlocked: false });
      const r = await NvAutomation.updateMany({ org_id, status: "paused" }, { status: "active" });
      org.set({ status: "active", "suspension.active": false });
      await org.save();
      await note(org, "Organization reactivated", "", ctx);
      return { organization: org.name, usersRestored: ids.length, automationsResumed: r.modifiedCount || 0 };
    },
  },

  restrict_access: {
    label: "Temporarily restrict privileged access",
    risk: "medium",
    async preview({ org_id, reviewAfterHours = 24 }) {
      const org = await getOrg(org_id);
      return { organization: org.name, scope: "privileged access only", servicesRemainActive: true, reversible: true, automaticReviewAfterHours: reviewAfterHours };
    },
    async execute({ org_id, reason = "", reviewAfterHours = 24 }, ctx) {
      const org = await getOrg(org_id);
      const until = new Date(Date.now() + reviewAfterHours * 3600 * 1000);
      org.set({ suspension: { active: true, reason, until, blockDashboard: false, pauseAutomations: false, keepInbound: true, by: ctx?.userId, at: new Date() } });
      org.tags = [...new Set([...(org.tags || []), "access_restricted"])];
      await org.save();
      await note(org, "Privileged access restricted", `Review after ${reviewAfterHours}h`, ctx);
      return { organization: org.name, reviewAt: until };
    },
  },

  change_plan: {
    label: "Change plan",
    risk: "medium",
    async preview({ org_id, plan_slug, billing_cycle }) {
      const [org, plan] = await Promise.all([getOrg(org_id), SubscriptionPlan.findOne({ slug: plan_slug })]);
      if (!plan) throw new AppError(404, "Plan not found");
      const price = (billing_cycle || org.billingCycle) === "annual" ? plan.annualPrice / 12 : plan.monthlyPrice;
      return { organization: org.name, from: org.planSlug, to: plan.slug, newMrr: Math.round(price * 100) / 100, mrrDelta: Math.round((price - org.mrr) * 100) / 100 };
    },
    async execute({ org_id, plan_slug, billing_cycle }, ctx) {
      throw new AppError(409,'Plan changes require the provider-backed billing preview and confirmation APIs; metadata-only changes are prohibited');
    },
  },

  extend_trial: {
    label: "Extend trial",
    risk: "low",
    async preview({ org_id, days = 7 }) {
      const org = await getOrg(org_id);
      return { organization: org.name, currentTrialEnd: org.trialEndsAt, extendByDays: days };
    },
    async execute({ org_id, days = 7 }, ctx) {
      const org = await getOrg(org_id);
      const base = org.trialEndsAt && org.trialEndsAt > new Date() ? org.trialEndsAt : new Date();
      org.trialEndsAt = new Date(base.getTime() + days * 86400000);
      if (org.status === "onboarding") org.status = "trial";
      await org.save();
      await note(org, "Trial extended", `+${days} days`, ctx);
      return { organization: org.name, trialEndsAt: org.trialEndsAt };
    },
  },

  approve_refund: {
    label: "Release refund",
    risk: "high",
    async preview({ refund_id }) {
      const r = await NvRefund.findById(refund_id);
      if (!r) throw new AppError(404, "Refund not found");
      return { amount: r.amount, currency: r.currency, status: r.status, destination: "original payment method" };
    },
    async execute({ refund_id }, ctx) {
      const r = await NvRefund.findById(refund_id);
      if (!r) throw new AppError(404, "Refund not found");
      if (r.status === "released") throw new AppError(400, "Refund already released");
      const invoice=await NvInvoice.findById(r.invoice_id);
      if(!invoice?.stripePaymentIntentId||!isStripeConfigured())throw new AppError(503,"Verified payment provider reference required for a refund");
      const providerRefund=await stripe.refunds.create({payment_intent:invoice.stripePaymentIntentId,amount:Math.round(r.amount*100)},{idempotencyKey:`refund-${r._id}`});
      r.stripeRefundId=providerRefund.id;
      r.status=providerRefund.status==="succeeded"?"released":"processing";
      r.releasedAt = new Date();
      await r.save();
      if(r.status!=="released")return {refund:r.refund_code,status:r.status,providerReference:r.stripeRefundId};
      if (r.invoice_id && r.amount===invoice.total) await NvInvoice.findByIdAndUpdate(r.invoice_id, { status: "refunded" });
      const txn = await NvTransaction.create({ txn_code: genCode("TXN"), amount: -Math.abs(r.amount), direction: "out", currency: r.currency, category: "refund", description: `Refund ${r.refund_code}`, source: "refund", status: "categorized" });
      return { refund: r.refund_code, amount: r.amount, transaction: txn.txn_code };
    },
  },

  release_payout: {
    label: "Release partner payout",
    risk: "high",
    async preview({ payout_id }) {
      const p = await NvPayout.findById(payout_id);
      if (!p) throw new AppError(404, "Payout not found");
      return { payout: p.payout_code, net: p.net, gross: p.gross, clawbacks: p.clawbacks, status: p.status };
    },
    async execute({ payout_id }, ctx) {
      const p = await NvPayout.findById(payout_id);
      if (!p) throw new AppError(404, "Payout not found");
      if (p.status === "released") throw new AppError(400, "Payout already released");
      if (p.net <= 0) throw new AppError(400, "Nothing to release");
      if(!p.stripeDestinationAccount||!isStripeConfigured())throw new AppError(503,"Payout destination and provider configuration required");
      const transfer=await stripe.transfers.create({amount:Math.round(p.net*100),currency:p.currency.toLowerCase(),destination:p.stripeDestinationAccount},{idempotencyKey:`payout-${p._id}`});
      p.stripeTransferId=transfer.id;
      const txn = await NvTransaction.create({ txn_code: genCode("TXN"), amount: -p.net, direction: "out", currency: p.currency.toUpperCase(), category: "partner_payout", description: `Payout ${p.payout_code}`, source: "payout", payout_id: p._id, status: "categorized" });
      p.set({ status: "released", releasedAt: new Date(), transaction_id: txn._id, approvedBy: ctx?.userId });
      await p.save();
      return { payout: p.payout_code, net: p.net, transaction: txn.txn_code };
    },
  },

  reassign_leads: {
    label: "Reassign leads",
    risk: "medium",
    async preview({ from_partner_id, lead_ids }) {
      const filter = lead_ids?.length ? { _id: { $in: lead_ids } } : { owner_id: from_partner_id };
      return { leadsAffected: await Lead.countDocuments(filter) };
    },
    async execute({ from_partner_id, to_partner_id, lead_ids }) {
      const filter = lead_ids?.length ? { _id: { $in: lead_ids } } : { owner_id: from_partner_id };
      const r = await Lead.updateMany(filter, { owner_id: to_partner_id });
      return { reassigned: r.modifiedCount || 0 };
    },
  },

  assign_territory: {
    label: "Assign territory",
    risk: "low",
    async preview({ territory_id, partner_id }) {
      const t = await Territory.findById(territory_id);
      if (!t) throw new AppError(404, "Territory not found");
      return { territory: t.name, currentPartner: t.assigned_partner_id, newPartner: partner_id };
    },
    async execute({ territory_id, partner_id }) {
      const t = await Territory.findByIdAndUpdate(territory_id, { assigned_partner_id: partner_id, status: "active" }, { returnDocument: 'after' });
      if (!t) throw new AppError(404, "Territory not found");
      return { territory: t.name, partner: partner_id };
    },
  },

  change_commission: {
    label: "Change commission rule",
    risk: "medium",
    async preview({ partner_id, rule_id }) {
      const r = await NvCommissionRule.findById(rule_id);
      if (!r) throw new AppError(404, "Rule not found");
      return { rule: r.name, tiers: r.tiers, partner: partner_id };
    },
    async execute({ partner_id, rule_id }, ctx) {
      await NvCommissionRule.updateMany({ "assignments.partner_id": partner_id }, { $pull: { assignments: { partner_id } } });
      const r = await NvCommissionRule.findByIdAndUpdate(rule_id, { $push: { assignments: { partner_id, assignedBy: ctx?.userId } } }, { returnDocument: 'after' });
      if (!r) throw new AppError(404, "Rule not found");
      return { rule: r.name, partner: partner_id };
    },
  },

  unlock_account: {
    label: "Unlock account",
    risk: "low",
    async preview({ user_id }) {
      const u = await User.findById(user_id).select("name email");
      if (!u) throw new AppError(404, "User not found");
      return { user: u.name, email: u.email };
    },
    async execute({ user_id }) {
      const u = await User.findByIdAndUpdate(user_id, { isBlocked: false }, { returnDocument: 'after' });
      if (!u) throw new AppError(404, "User not found");
      return { user: u.name, unlocked: true };
    },
  },

  recalculate_health: {
    label: "Recalculate organization health",
    risk: "low",
    async preview() {
      return { organizations: await NvOrganization.countDocuments({ status: { $ne: "churned" } }) };
    },
    async execute() {
      const orgs = await NvOrganization.find({ status: { $ne: "churned" } });
      for (const o of orgs) await refreshOrgHealth(o);
      return { recalculated: orgs.length };
    },
  },

  noop: {
    label: "Manual / no automatic change",
    risk: "low",
    async preview() { return { note: "No automatic change. Decision is recorded only." }; },
    async execute() { return { note: "Recorded" }; },
  },
};

export const getExecutor = (kind) => {
  const ex = executors[kind || "noop"];
  if (!ex) throw new AppError(400, `Unknown executor: ${kind}`);
  return ex;
};

export const previewExecutor = (kind, params = {}) => getExecutor(kind).preview(params);
export const executorPermissions={change_plan:'billing.write',extend_trial:'billing.write',approve_refund:'finance.approve',release_payout:'finance.payouts.manage',suspend_organization:'management.administer',reactivate_organization:'management.administer',restrict_access:'management.administer',grant_tenant_access:'management.administer',assign_territory:'sales.team',change_commission:'finance.commission.manage',unlock_account:'management.write'};
export const executorPermissionFor = (kind) => executorPermissions[kind] || null;
export const runExecutor = async (kind, params = {}, ctx = {}) => {
  const permissions=executorPermissions;
  if(permissions[kind]){
    if(!ctx.req?.user)throw new AppError(403,'Authenticated execution context required');
    await assertPermission(ctx.req.user,permissions[kind]);
  }
  return getExecutor(kind).execute(params,ctx);
};
