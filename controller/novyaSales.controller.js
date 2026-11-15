import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import User from "../model/user.model.js";
import Lead from "../model/lead.model.js";
import Deal from "../model/deal.model.js";
import Territory from "../model/territory.model.js";
import Customer from "../model/customer.model.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, daysAgo, pct, snapshot } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { askKora } from "../utils/novyaKoraAI.js";
import { NvCommissionRule, NvLeadActivity, NvLeadOffer, NvPayout } from "../model/novyaSales.model.js";
import { calculateExample, tierFor, winsInWindow, buildPayout, ruleForPartner } from "../utils/novyaCommission.js";
import { createApproval } from "../utils/novyaApprovals.js";

const STAGES = ["new", "contacted", "qualified", "proposal", "won", "lost"];
const PROB = { new: 0.05, contacted: 0.15, qualified: 0.35, proposal: 0.6, won: 1, lost: 0 };

// ═════════ Leads (all partners) ═════════
export const leadList = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["name", "email", "company"]) };
  ["status", "source", "owner_id", "territory_id"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const { data, meta } = await paginate(Lead, filter, req.query, { populate: [{ path: "owner_id", select: "name" }, { path: "territory_id", select: "name" }] });
  const counts = await Lead.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  ok(res, data, "Leads fetched", { meta: { ...meta, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) } });
});

export const leadRecord = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const lead = await Lead.findById(req.params.id).populate("owner_id", "name email").populate("territory_id", "name").lean();
  if (!lead) throw new AppError(404, "Lead not found");
  const [activity, offers] = await Promise.all([NvLeadActivity.find({ lead_id: lead._id }).sort({ createdAt: -1 }).limit(30).lean(), NvLeadOffer.find({ lead_id: lead._id }).sort({ createdAt: -1 }).lean()]);
  ok(res, { lead, activity, offers }, "Lead record");
});

export const leadUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const lead = await Lead.findById(req.params.id);
  if (!lead) throw new AppError(404, "Lead not found");
  const prevStatus = lead.status;
  ["name", "email", "phone", "company", "status", "score", "owner_id", "territory_id", "notes", "estimatedValue", "source"].forEach((k) => req.body[k] !== undefined && (lead[k] = req.body[k]));
  await lead.save();
  if (req.body.status && req.body.status !== prevStatus) await NvLeadActivity.create({ lead_id: lead._id, type: "status_change", text: `${prevStatus} → ${lead.status}`, actor_id: req.user._id, actorName: req.user.name });
  ok(res, lead, "Lead updated");
});

export const leadAddActivity = catchAsync(async (req, res) => {
  assertId(req.params.id);
  created(res, await NvLeadActivity.create({ lead_id: req.params.id, type: req.body.type || "note", text: req.body.text, actor_id: req.user._id, actorName: req.user.name }), "Activity added");
});

export const leadKoraSummary = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const lead = await Lead.findById(req.params.id).lean();
  if (!lead) throw new AppError(404, "Lead not found");
  const activity = await NvLeadActivity.find({ lead_id: lead._id }).sort({ createdAt: -1 }).limit(15).select("type text createdAt").lean();
  const r = await askKora({ prompt: "Summarize this lead, estimate how likely it is to close and suggest the single best next step.", context: JSON.stringify({ lead: { name: lead.name, company: lead.company, status: lead.status, score: lead.score, source: lead.source, estimatedValue: lead.estimatedValue, notes: lead.notes, businessType: lead.businessType }, activity }) });
  await NvLeadActivity.create({ lead_id: lead._id, type: "kora", text: r.text, actorName: "Kora" });
  ok(res, { summary: r.text }, "Kora summary");
});

export const offerCrud = makeCrud(NvLeadOffer, { label: "Offer", filterFields: ["lead_id", "status"], beforeCreate: (b, req) => ({ ...b, createdBy: req.user._id }), beforeUpdate: (b, d) => (b.status === "sent" && d.status !== "sent" ? { ...b, sentAt: new Date() } : b) });

// ═════════ Pipeline ═════════
export const pipeline = catchAsync(async (req, res) => {
  const filter = {}; ["owner_id", "territory_id"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const rows = await Lead.find(filter).sort({ updatedAt: -1 }).select("name company status score estimatedValue owner_id source updatedAt").populate("owner_id", "name").limit(500).lean();
  const board = Object.fromEntries(STAGES.map((s) => { const items = rows.filter((r) => r.status === s); return [s, { count: items.length, value: items.reduce((x, i) => x + (i.estimatedValue || 0), 0), items: items.slice(0, 25) }]; }));
  ok(res, board, "Pipeline");
});
export const moveLead = catchAsync(async (req, res) => { req.body = { status: req.body.stage || req.body.status }; if (!STAGES.includes(req.body.status)) throw new AppError(400, "Invalid stage"); return leadUpdate(req, res); });

// ═════════ Sales partners ═════════
const partnerStats = async (ids) => {
  const [deals, leads, customers] = await Promise.all([
    Deal.aggregate([{ $match: { partner_id: { $in: ids } } }, { $group: { _id: "$partner_id", deals: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ["$status", "won"] }, 1, 0] } }, revenue: { $sum: { $cond: [{ $eq: ["$status", "won"] }, "$amount", 0] } }, commission: { $sum: "$commission" } } }]),
    Lead.aggregate([{ $match: { owner_id: { $in: ids } } }, { $group: { _id: "$owner_id", n: { $sum: 1 } } }]),
    Customer.aggregate([{ $match: { partner_id: { $in: ids } } }, { $group: { _id: "$partner_id", n: { $sum: 1 } } }]),
  ]);
  const by = (arr, id) => arr.find((x) => String(x._id) === String(id));
  return (id) => { const d = by(deals, id); const l = by(leads, id); const c = by(customers, id); return { leads: l?.n || 0, customers: c?.n || 0, deals: d?.deals || 0, won: d?.won || 0, revenue: d?.revenue || 0, commission: d?.commission || 0, conversionPct: pct(d?.won || 0, l?.n || 0) }; };
};

export const partnerList = catchAsync(async (req, res) => {
  const filter = { role: "sale_partner", ...searchFilter(req.query.q, ["name", "email"]) };
  if (req.query.status === "blocked") filter.isBlocked = true;
  const { data, meta } = await paginate(User, filter, req.query, { select: "name email createdAt isBlocked" });
  const stat = await partnerStats(data.map((p) => p._id));
  const terr = await Territory.find({ assigned_partner_id: { $in: data.map((p) => p._id) } }).select("name assigned_partner_id").lean();
  ok(res, data.map((p) => ({ ...p, ...stat(p._id), territories: terr.filter((t) => String(t.assigned_partner_id) === String(p._id)).map((t) => t.name) })), "Sales partners", { meta });
});

export const partnerRecord = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const p = await User.findOne({ _id: req.params.id, role: "sale_partner" }).select("name email createdAt isBlocked").lean();
  if (!p) throw new AppError(404, "Partner not found");
  const stat = await partnerStats([p._id]);
  const [territories, rule, wins, recentDeals, payouts] = await Promise.all([Territory.find({ assigned_partner_id: p._id }).lean(), ruleForPartner(p._id), winsInWindow(p._id, 90), Deal.find({ partner_id: p._id }).sort({ createdAt: -1 }).limit(10).populate("customer_id", "name").lean(), NvPayout.find({ partner_id: p._id }).sort({ createdAt: -1 }).limit(6).lean()]);
  ok(res, { partner: p, performance: stat(p._id), territories, commission: rule ? { rule: { _id: rule._id, name: rule.name, code: rule.rule_code }, currentTier: tierFor(rule, wins), winsInWindow: wins } : null, recentDeals, payouts }, "Partner record");
});

export const partnerAssignedLeads = catchAsync(async (req, res) => { assertId(req.params.id); const { data, meta } = await paginate(Lead, { owner_id: req.params.id }, req.query); ok(res, data, "Assigned leads", { meta }); });

// ═════════ Territories ═════════
export const territoryCrud = makeCrud(Territory, { label: "Territory", searchFields: ["name", "region"], filterFields: ["status", "assigned_partner_id"], populate: [{ path: "assigned_partner_id", select: "name email" }], audit: true });
export const territoryDetail = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const t = await Territory.findById(req.params.id).populate("assigned_partner_id", "name email").lean();
  if (!t) throw new AppError(404, "Territory not found");
  const [leads, won] = await Promise.all([Lead.countDocuments({ territory_id: t._id }), Lead.countDocuments({ territory_id: t._id, status: "won" })]);
  ok(res, { ...t, leads, won, conversionPct: pct(won, leads) }, "Territory detail");
});
export const territoryOverlaps = catchAsync(async (req, res) => {
  const ts = await Territory.find({ status: { $ne: "inactive" }, zipCodes: { $exists: true, $ne: [] } }).select("name zipCodes").lean();
  const seen = {}; const overlaps = [];
  ts.forEach((t) => t.zipCodes.forEach((z) => { if (seen[z] && String(seen[z]._id) !== String(t._id)) overlaps.push({ zip: z, a: seen[z].name, b: t.name }); else seen[z] = t; }));
  ok(res, overlaps, "Territory overlaps");
});

// ═════════ Commission rules ═════════
const ruleBase = makeCrud(NvCommissionRule, { label: "Commission rule", searchFields: ["name", "rule_code"], filterFields: ["status", "model"], codeField: "rule_code", codePrefix: "CR", beforeCreate: (b, req) => ({ ...b, createdBy: req.user._id, version: 1 }) });
export const ruleList = ruleBase.list; export const ruleCreate = ruleBase.create; export const ruleDelete = catchAsync(async (req, res) => { assertId(req.params.id); const r = await NvCommissionRule.findById(req.params.id); if (!r) throw new AppError(404, "Rule not found"); if (r.status === "active" && r.assignments.length) throw new AppError(400, "Rule is active with assigned partners — archive it instead"); await r.deleteOne(); ok(res, { _id: r._id }, "Rule deleted"); });
export const ruleGet = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const r = await NvCommissionRule.findById(req.params.id).populate("assignments.partner_id", "name email").populate("exceptions.partner_id", "name").lean();
  if (!r) throw new AppError(404, "Rule not found");
  ok(res, { ...r, example: await calculateExample(r, null, 15480) }, "Commission rule");
});

/** PUT — every change to an active rule creates a new immutable version (v1, v2, v3 ...) */
export const ruleUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const r = await NvCommissionRule.findById(req.params.id);
  if (!r) throw new AppError(404, "Rule not found");
  const fields = ["name", "description", "model", "basis", "flatRate", "tiers", "rollingWindowDays", "clawbackDays", "excludes", "eligibility", "settlement", "effectiveFrom", "status"];
  const material = ["model", "basis", "flatRate", "tiers", "rollingWindowDays", "clawbackDays", "excludes", "eligibility", "settlement"];
  const changed = material.some((k) => req.body[k] !== undefined && JSON.stringify(req.body[k]) !== JSON.stringify(r[k]));
  if (r.status === "active" && changed) r.versions.push({ version: r.version, effectiveFrom: r.effectiveFrom, snapshot: snapshot({ model: r.model, basis: r.basis, flatRate: r.flatRate, tiers: r.tiers, rollingWindowDays: r.rollingWindowDays, clawbackDays: r.clawbackDays, settlement: r.settlement }), createdBy: r.createdBy, approvedBy: req.user._id, note: req.body.versionNote });
  fields.forEach((k) => req.body[k] !== undefined && (r[k] = req.body[k]));
  if (r.status === "active" && changed) r.version += 1;
  await r.save();
  await logAudit(req, { action: `Commission rule updated (v${r.version})`, category: "finance", entityType: "NvCommissionRule", entityId: r._id, entityName: r.name });
  ok(res, r, "Commission rule updated");
});
export const ruleDuplicate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const r = await NvCommissionRule.findById(req.params.id).lean();
  if (!r) throw new AppError(404, "Rule not found");
  const { _id, createdAt, updatedAt, versions, assignments, exceptions, ...rest } = r;
  created(res, await NvCommissionRule.create({ ...rest, rule_code: genCode("CR"), name: `${r.name} (copy)`, status: "draft", version: 1, createdBy: req.user._id }), "Rule duplicated");
});
export const ruleCalculate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const r = await NvCommissionRule.findById(req.params.id);
  if (!r) throw new AppError(404, "Rule not found");
  ok(res, await calculateExample(r, req.body.partner_id, Number(req.body.eligibleRevenue) || 0), "Calculation");
});
export const ruleAssign = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { partner_ids = [] } = req.body;
  await NvCommissionRule.updateMany({ _id: { $ne: req.params.id } }, { $pull: { assignments: { partner_id: { $in: partner_ids } } } });
  const r = await NvCommissionRule.findById(req.params.id);
  partner_ids.forEach((pid) => { if (!r.assignments.some((a) => String(a.partner_id) === String(pid))) r.assignments.push({ partner_id: pid, assignedBy: req.user._id }); });
  await r.save();
  await logAudit(req, { action: "Commission rule assigned", category: "finance", entityType: "NvCommissionRule", entityId: r._id, entityName: r.name, meta: { partner_ids } });
  ok(res, r.assignments, "Partners assigned");
});
export const ruleUnassign = catchAsync(async (req, res) => { assertId(req.params.id); const r = await NvCommissionRule.findByIdAndUpdate(req.params.id, { $pull: { assignments: { partner_id: req.params.partnerId } } }, { returnDocument: 'after' }); if (!r) throw new AppError(404, "Rule not found"); ok(res, r.assignments, "Partner unassigned"); });
export const ruleAddException = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const r = await NvCommissionRule.findByIdAndUpdate(req.params.id, { $push: { exceptions: { ...req.body, approvedBy: req.user._id } } }, { returnDocument: 'after' });
  if (!r) throw new AppError(404, "Rule not found");
  await logAudit(req, { action: "Commission exception added", category: "finance", entityType: "NvCommissionRule", entityId: r._id, entityName: r.name, meta: req.body });
  ok(res, r.exceptions, "Exception added");
});
export const ruleRemoveException = catchAsync(async (req, res) => { assertId(req.params.id); const r = await NvCommissionRule.findByIdAndUpdate(req.params.id, { $pull: { exceptions: { _id: req.params.exceptionId } } }, { returnDocument: 'after' }); if (!r) throw new AppError(404, "Rule not found"); ok(res, r.exceptions, "Exception removed"); });
export const ruleVersions = catchAsync(async (req, res) => { assertId(req.params.id); const r = await NvCommissionRule.findById(req.params.id).select("version versions name").lean(); if (!r) throw new AppError(404, "Rule not found"); ok(res, { current: r.version, versions: r.versions }, "Versions"); });

/** POST /sales/partners/:id/payout-draft { period } — builds the payout using the partner's rule; release goes through Finance + Approval */
export const draftPayout = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const p = await buildPayout(req.params.id, req.body.period, { clawbacks: Number(req.body.clawbacks) || 0 });
  created(res, p, "Payout drafted");
});
export const submitPayoutForApproval = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const p = await NvPayout.findById(req.params.id);
  if (!p) throw new AppError(404, "Payout not found");
  if (!["draft", "scheduled"].includes(p.status)) throw new AppError(400, `Payout is ${p.status}`);
  if (p.net <= 0) throw new AppError(400, "Nothing vested to pay out yet");
  const a = await createApproval({ type: "payout", title: `Partner payout ${p.payout_code}`, description: `€${p.net} net for ${p.period}`, entityType: "NvPayout", entity_id: p._id, entityName: p.payout_code, user: req.user, priority: "medium", executor: { kind: "release_payout", params: { payout_id: p._id } } });
  p.status = "pending_approval"; p.approval_id = a._id; await p.save();
  created(res, { payout: p, approval: a }, "Submitted for approval");
});

// ═════════ Forecast & analytics ═════════
export const forecast = catchAsync(async (req, res) => {
  const [open, wonByMonth, bySource, byPartner] = await Promise.all([
    Lead.aggregate([{ $match: { status: { $nin: ["won", "lost"] } } }, { $group: { _id: "$status", n: { $sum: 1 }, value: { $sum: "$estimatedValue" } } }]),
    Deal.aggregate([{ $match: { status: "won", closedAt: { $gte: daysAgo(365) } } }, { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$closedAt" } }, revenue: { $sum: "$amount" }, deals: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    Lead.aggregate([{ $group: { _id: "$source", leads: { $sum: 1 }, won: { $sum: { $cond: [{ $eq: ["$status", "won"] }, 1, 0] } } } }]),
    Deal.aggregate([{ $match: { status: "won" } }, { $group: { _id: "$partner_id", revenue: { $sum: "$amount" }, deals: { $sum: 1 } } }, { $sort: { revenue: -1 } }, { $limit: 5 }, { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "u" } }]),
  ]);
  const weighted = open.reduce((s, r) => s + r.value * (PROB[r._id] || 0), 0);
  const last3 = wonByMonth.slice(-3); const trend = last3.length ? last3.reduce((s, m) => s + m.revenue, 0) / last3.length : 0;
  ok(res, { pipelineOpen: open, weightedForecast: Math.round(weighted), nextMonthTrendEstimate: Math.round(trend), revenueByMonth: wonByMonth, sources: bySource.map((s) => ({ source: s._id, leads: s.leads, won: s.won, conversionPct: pct(s.won, s.leads) })), topPartners: byPartner.map((p) => ({ partner_id: p._id, name: p.u[0]?.name, revenue: p.revenue, deals: p.deals })) }, "Forecast & analytics");
});

export const salesOverview = catchAsync(async (req, res) => {
  const [leads, won, pipelineValue, partners, activeTerr, payoutsPending] = await Promise.all([Lead.countDocuments(), Lead.countDocuments({ status: "won" }), Lead.aggregate([{ $match: { status: { $nin: ["won", "lost"] } } }, { $group: { _id: null, v: { $sum: "$estimatedValue" } } }]), User.countDocuments({ role: "sale_partner", isBlocked: { $ne: true } }), Territory.countDocuments({ status: "active" }), NvPayout.countDocuments({ status: { $in: ["scheduled", "pending_approval"] } })]);
  ok(res, { leads, won, conversionPct: pct(won, leads), pipelineValue: pipelineValue[0]?.v || 0, activePartners: partners, activeTerritories: activeTerr, payoutsPending }, "Sales overview");
});
