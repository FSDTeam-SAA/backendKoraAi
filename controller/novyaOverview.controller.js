import catchAsync from "../utils/catchAsync.js";
import { ok, monthKey, startOfMonth, daysAgo } from "../utils/novyaHelpers.js";
import { NvOrganization, NvInvoice, NvUsageRecord } from "../model/novyaOrg.model.js";
import { NvEscalation } from "../model/novyaSupport.model.js";
import { NvService, NvIncident, NvDeployment } from "../model/novyaDevops.model.js";
import { NvLiveEvent } from "../model/novyaLive.model.js";
import { NvApproval, NvTask } from "../model/novyaOps.model.js";
import Lead from "../model/lead.model.js";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** GET /novya/overview — NOVYA Command Center */
export const getOverview = catchAsync(async (req, res) => {
  const now = new Date();
  const monthsBack = Math.min(Math.max(parseInt(req.query.months, 10) || 7, 1), 12);
  const rangeStart = new Date(now.getFullYear(), now.getMonth() - (monthsBack - 1), 1);

  const [activeOrgs, onboardingOrgs, mrrAgg, services, openEsc, criticalEsc, invoices, criticalEvents, openIncidents, lastDeploy, pendingApprovals, myTasks, nearLimit, pipeline] = await Promise.all([
    NvOrganization.countDocuments({ status: "active" }),
    NvOrganization.countDocuments({ status: "onboarding" }),
    NvOrganization.aggregate([{ $match: { status: { $in: ["active", "trial"] } } }, { $group: { _id: null, mrr: { $sum: "$mrr" } } }]),
    NvService.find().select("name status uptime30d latencyMs provider lastCheckAt").lean(),
    NvEscalation.countDocuments({ state: { $in: ["escalated", "in_review"] } }),
    NvEscalation.countDocuments({ state: { $in: ["escalated", "in_review"] }, priority: "urgent" }),
    NvInvoice.aggregate([
      { $match: { status: "paid", paidAt: { $gte: rangeStart } } },
      { $unwind: "$lines" },
      { $group: { _id: { y: { $year: "$paidAt" }, m: { $month: "$paidAt" }, kind: "$lines.kind" }, amount: { $sum: { $multiply: ["$lines.qty", "$lines.unitPrice"] } } } },
    ]),
    NvLiveEvent.find({ kind: "alert" }).sort({ at: -1 }).limit(4).lean(),
    NvIncident.find({ status: { $nin: ["resolved", "postmortem", "closed"] } }).sort({ startedAt: -1 }).limit(3).lean(),
    NvDeployment.findOne({ status: "succeeded" }).sort({ finishedAt: -1 }).populate("environment_id", "name").lean(),
    NvApproval.countDocuments({ status: "pending" }),
    NvTask.countDocuments({ assignee_id: req.user._id, status: { $nin: ["done", "cancelled"] } }),
    NvUsageRecord.find({ period: monthKey() }).lean(),
    Lead.aggregate([{ $match: { status: { $in: ["qualified", "proposal"] } } }, { $group: { _id: null, value: { $sum: "$estimatedValue" }, count: { $sum: 1 } } }]),
  ]);

  // revenue & growth per month, split by line kind
  const series = [];
  for (let i = monthsBack - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const rows = invoices.filter((r) => r._id.y === d.getFullYear() && r._id.m === d.getMonth() + 1);
    const by = (k) => rows.filter((r) => r._id.kind === k).reduce((s, r) => s + r.amount, 0);
    series.push({ month: MONTHS[d.getMonth()], key: `${d.getFullYear()}-${d.getMonth() + 1}`, total: rows.reduce((s, r) => s + r.amount, 0), subscription: by("subscription"), usage: by("usage"), services: by("setup") + by("service") });
  }
  const cur = series[series.length - 1]?.total || 0;
  const prev = series[series.length - 2]?.total || 0;
  const mrr = mrrAgg[0]?.mrr || 0;

  // Schema defaults are not telemetry. A registered service without a check
  // must not report 100% uptime or be presented as a verified provider outage.
  const reportedServices = services.filter((s) => s.lastCheckAt && Number.isFinite(+new Date(s.lastCheckAt)) && s.status !== "unknown");
  const degraded = reportedServices.filter((s) => s.status !== "operational");
  const measuredServices = reportedServices.filter((s) => Number.isFinite(s.uptime30d) && s.uptime30d >= 0 && s.uptime30d <= 100);
  const avgUptime = measuredServices.length ? measuredServices.reduce((s, x) => s + x.uptime30d, 0) / measuredServices.length : null;
  const healthStatus = !services.length ? "no telemetry" : degraded.length ? "degraded" : reportedServices.length < services.length ? "unknown" : "operational";

  // usage ≥ 90% of included → expansion candidates
  const expansion = nearLimit.filter((u) => u.metrics.some((m) => m.included > 0 && m.used / m.included >= 0.9)).length;

  const insights = [];
  if (expansion) insights.push({ type: "expansion", title: "Expansion opportunity", subtitle: `${expansion} accounts near limits`, action: "Review accounts", route: "/management/organizations?usage=high" });
  if (degraded.length) insights.push({ type: "provider_risk", title: "Provider risk", subtitle: degraded[0].name, detail: `${degraded.length} service(s) not fully operational`, action: "Open system health", route: "/system-health" });
  if (pipeline[0]) insights.push({ type: "sales", title: "Sales momentum", subtitle: `${pipeline[0].count} deals in late stage`, detail: `Pipeline value €${Math.round(pipeline[0].value)}`, action: "Review forecast", route: "/sales/forecast" });

  ok(res, {
    kpis: {
      monthlyRevenue: { value: mrr, currency: "EUR", changePct: prev ? Math.round(((cur - prev) / prev) * 1000) / 10 : 0 },
      activeOrganizations: { value: activeOrgs, onboarding: onboardingOrgs },
      platformHealth: { uptimePct: avgUptime === null ? null : Math.round(avgUptime * 100) / 100, status: healthStatus, degradedServices: degraded.map((s) => s.name) },
      openEscalations: { value: openEsc, critical: criticalEsc },
    },
    revenueGrowth: { series, current: series[series.length - 1] || null },
    criticalActivity: [
      ...openIncidents.map((i) => ({ type: "incident", title: i.title, subtitle: i.inc_code, at: i.startedAt, severity: i.severity })),
      ...criticalEvents.map((e) => ({ type: "alert", title: e.text, subtitle: e.orgName || "", at: e.at })),
      ...(lastDeploy ? [{ type: "deployment", title: "Deployment completed", subtitle: `${lastDeploy.environment_id?.name || ""} · ${lastDeploy.version || ""}`, at: lastDeploy.finishedAt }] : []),
    ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 6),
    insights,
    counters: { pendingApprovals, myOpenTasks: myTasks },
  }, "Overview fetched");
});
