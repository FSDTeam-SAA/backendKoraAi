import { NvOrganization, NvInvoice, NvUsageRecord } from "../model/novyaOrg.model.js";
import { NvEscalation } from "../model/novyaSupport.model.js";
import { monthKey } from "./novyaHelpers.js";

/**
 * Health score 0-100 from explainable signals (shown in Organization → Health & Risk).
 * level: healthy ≥80, watch ≥60, at_risk ≥40, else critical.
 */
export const computeOrgHealth = async (org) => {
  const signals = [];
  let score = 100;
  const add = (key, label, severity, detail, penalty) => {
    signals.push({ key, label, severity, detail });
    score -= penalty;
  };
  const now = Date.now();
  const ageDays = (now - new Date(org.createdAt).getTime()) / 86400000;

  const unverified = (org.members || []).filter((m) => !m.verified).length;
  if (unverified) add("unverified_members", "Unverified employees", "warning", `${unverified} of ${org.members.length} employees still unverified`, Math.min(15, unverified * 3));

  if (org.status === "onboarding" && ageDays > 14 && (org.onboarding?.progress || 0) < 70)
    add("onboarding_stalled", "Onboarding stalled", "warning", `Onboarding at ${org.onboarding?.progress || 0}% after ${Math.floor(ageDays)} days`, 15);

  const pendingAgents = (org.aiAgents || []).filter((a) => a.status === "setup_pending" || a.status === "error");
  pendingAgents.forEach((a) => add(`agent_${a.key}`, `${a.name || a.key} not live`, a.status === "error" ? "critical" : "warning", `Status: ${a.status}`, a.status === "error" ? 15 : 8));

  const overdue = await NvInvoice.countDocuments({ org_id: org._id, status: "overdue" });
  if (overdue) add("overdue_invoices", "Overdue invoices", "critical", `${overdue} overdue invoice(s)`, 20);

  const usage = await NvUsageRecord.findOne({ org_id: org._id, period: monthKey() });
  if (usage) {
    const hot = usage.metrics.filter((m) => m.included > 0 && m.used / m.included >= 1);
    if (hot.length) add("usage_over_limit", "Usage above included limits", "info", hot.map((m) => m.label || m.key).join(", "), 3);
  }

  const esc = await NvEscalation.countDocuments({ org_id: org._id, state: { $in: ["escalated", "in_review"] } });
  if (esc) add("open_escalations", "Open escalations", "critical", `${esc} open escalation(s)`, 15);

  if (org.lastActiveAt && (now - new Date(org.lastActiveAt).getTime()) / 86400000 > 14)
    add("inactive", "No activity for 14+ days", "warning", `Last active ${new Date(org.lastActiveAt).toISOString().slice(0, 10)}`, 15);

  if (org.status === "suspended") add("suspended", "Organization suspended", "critical", org.suspension?.reason || "", 30);

  score = Math.max(0, Math.min(100, score));
  const level = score >= 80 ? "healthy" : score >= 60 ? "watch" : score >= 40 ? "at_risk" : "critical";
  return { score, level, signals, computedAt: new Date() };
};

export const refreshOrgHealth = async (org) => {
  const health = await computeOrgHealth(org);
  org.health = health;
  await org.save();
  return health;
};
