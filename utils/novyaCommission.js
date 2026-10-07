import Deal from "../model/deal.model.js";
import User from "../model/user.model.js";
import { NvCommissionRule, NvPayout } from "../model/novyaSales.model.js";
import { genCode, monthKey } from "./novyaHelpers.js";
import AppError from "../errors/AppError.js";

/** Pick the tier for a number of wins inside the rolling window */
export const tierFor = (rule, wins) => {
  if (rule.model === "flat") return { name: "Flat", rate: rule.flatRate };
  const tiers = [...(rule.tiers || [])].sort((a, b) => a.minWins - b.minWins);
  let chosen = tiers[0] || { name: "Base", rate: 0 };
  for (const t of tiers) if (wins >= t.minWins && (t.maxWins == null || wins <= t.maxWins)) chosen = t;
  return chosen;
};

export const winsInWindow = (partnerId, days) =>
  Deal.countDocuments({ partner_id: partnerId, status: "won", closedAt: { $gte: new Date(Date.now() - days * 86400000) } });

/** Apply active, unexpired exceptions (minimum floor / override) to a tier rate */
export const applyExceptions = (rule, partnerId, rate) => {
  let r = rate;
  const now = new Date();
  for (const ex of rule.exceptions || []) {
    if (String(ex.partner_id) !== String(partnerId)) continue;
    if (ex.validUntil && ex.validUntil < now) continue;
    if (ex.type === "minimum_floor") r = Math.max(r, ex.rate || 0);
    if (ex.type === "override_rate") r = ex.rate ?? r;
  }
  return r;
};

/** Worked example used by the "Calculation" tab */
export const calculateExample = async (rule, partnerId, eligibleRevenue) => {
  const wins = partnerId ? await winsInWindow(partnerId, rule.rollingWindowDays) : 0;
  const tier = tierFor(rule, wins);
  const rate = partnerId ? applyExceptions(rule, partnerId, tier.rate) : tier.rate;
  return { wins, tier: tier.name, rate, eligibleRevenue, commission: Math.round(eligibleRevenue * rate) / 100 };
};

/** Find rule assigned to a partner (falls back to first active rule) */
export const ruleForPartner = async (partnerId) => {
  const assigned = await NvCommissionRule.findOne({ status: "active", "assignments.partner_id": partnerId });
  return assigned || (await NvCommissionRule.findOne({ status: "active" }).sort({ createdAt: 1 }));
};

/**
 * Build (or rebuild draft) payout for a partner/period.
 * Only deals whose clawback window has passed ("vested") count toward net.
 */
export const buildPayout = async (partnerId, period = monthKey(), { clawbacks = 0 } = {}) => {
  const rule = await ruleForPartner(partnerId);
  if (!rule) throw new AppError(400, "No active commission rule found");
  const partner = await User.findById(partnerId).select("name");
  if (!partner) throw new AppError(404, "Partner not found");

  const wins = await winsInWindow(partnerId, rule.rollingWindowDays);
  const tier = tierFor(rule, wins);
  const rate = applyExceptions(rule, partnerId, tier.rate);

  const deals = await Deal.find({ partner_id: partnerId, status: "won", payoutStatus: "pending" }).populate("customer_id", "name");
  const now = Date.now();
  const lines = deals.map((d) => {
    const vestsAt = new Date(new Date(d.closedAt || d.updatedAt).getTime() + rule.clawbackDays * 86400000);
    return { deal_id: d._id, customerName: d.customer_id?.name || "", eligibleRevenue: d.amount, rate, commission: Math.round(d.amount * rate) / 100, vestsAt, vested: vestsAt.getTime() <= now };
  });
  const gross = lines.filter((l) => l.vested).reduce((s, l) => s + l.commission, 0);
  const net = Math.max(0, Math.round((gross - clawbacks) * 100) / 100);

  const existing = await NvPayout.findOne({ partner_id: partnerId, period, status: { $in: ["draft", "scheduled"] } });
  const data = { partner_id: partnerId, rule_id: rule._id, period, lines, gross, clawbacks, net, status: "draft" };
  if (existing) {
    existing.set(data);
    return existing.save();
  }
  return NvPayout.create({ payout_code: genCode("PAY"), ...data });
};
