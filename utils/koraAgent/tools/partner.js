// Port of KoraAI/tools/partner.py — partner dashboard, performance, earnings, territories, payouts.
// Backend notes: /analytics/* and /territories/* are admin-only (isAdmin), /partners/dashboard is
// sale_partner-only, /earnings/* is scoped to req.user._id (the partner).
import { defineTool, fmtDate, asList, asObj, show, upper } from "../toolkit.js";

const titleCase = (s) =>
  String(s)
    .replace(/[_-]/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .trim();

/** Python _flat(): render scalars, recurse into objects, count non-empty lists. */
const flat = (data, lines, indent = "  ") => {
  for (const [key, val] of Object.entries(data || {})) {
    const label = titleCase(key);
    if (["number", "string", "boolean"].includes(typeof val)) lines.push(`${indent}• ${label}: ${val}`);
    else if (Array.isArray(val)) {
      if (val.length) lines.push(`${indent}${label}: ${val.length} item(s)`);
    } else if (val && typeof val === "object") {
      lines.push(`${indent}${label}:`);
      flat(val, lines, indent + "  ");
    }
  }
};

const flatText = (title, res, max = 600) => {
  const data = res?.data ?? res;
  const lines = [];
  if (data && typeof data === "object" && !Array.isArray(data)) flat(data, lines);
  return `${title}:\n` + (lines.length ? lines.join("\n") : JSON.stringify(data).slice(0, max));
};

const isPartner = (role) => ["partner", "sale_partner"].includes(role);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const makePartnerTools = ({ api, role }) => [
  defineTool(
    "get_partner_dashboard",
    `Get your partner dashboard — total business owners managed, active leads,
revenue, commission summary, and recent activity.
No input needed. Use for 'show my dashboard', 'partner overview',
'summarize my day', 'how am I performing'.`,
    {},
    async () => {
      const res = await api.get("/partners/dashboard");
      if (res.error) return `Could not fetch partner dashboard: ${res.error}`;
      const data = { ...asObj(res) };
      delete data.trends; // 14-day sparkline arrays — noise for the model
      return flatText("Partner Dashboard", { data });
    }
  ),

  defineTool(
    "get_my_performance",
    `Get your own performance stats — leads converted, deals closed,
revenue generated, commission earned, and monthly trends.
No input needed. Use for 'my performance', 'how am I doing',
'show key insights', 'performance report'.`,
    {},
    async () => {
      if (isPartner(role)) {
        // fixed: python used /analytics/dashboard, which is admin-only; partners get their own
        // metrics + month-over-month growth from /partners/dashboard.
        const res = await api.get("/partners/dashboard");
        if (res.error) return `Could not fetch performance data: ${res.error}`;
        const d = asObj(res);
        return flatText("Your Performance", { data: { metrics: d.metrics || {}, growthPercent: d.growth || {} } });
      }
      const res = await api.get("/analytics/dashboard");
      if (res.error) return `Could not fetch performance data: ${res.error}`;
      return flatText("Your Performance", res);
    }
  ),

  defineTool(
    "get_top_performers",
    `Get top performing partners ranked by revenue and conversions.
No input needed. Use for 'top performers', 'who is leading',
'best partners this month', 'show month top performing partners'.`,
    {},
    async () => {
      // Admin-only endpoint; returns SalePartner docs sorted by totalEarnings / dealsClosedCount.
      const res = await api.get("/analytics/top-performers", { type: "partners", limit: 10 });
      if (res.error) return `Could not fetch top performers: ${res.error}`;
      const performers = asList(res, "performers");
      if (!performers.length) return "No top performer data available.";
      const lines = performers.map(
        (p, i) =>
          `  ${i + 1}. ${show(p.userId?.name || p.businessName || p.name)}` +
          ` | Revenue: ${p.totalEarnings ?? p.revenue ?? p.totalRevenue ?? "N/A"}` +
          ` | Conversions: ${p.dealsClosedCount ?? p.conversions ?? p.totalConversions ?? "N/A"}` +
          ` | ID: ${p._id || "N/A"}`
      );
      return `Top Performers (${lines.length}):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_conversion_trends",
    `Get lead-to-customer conversion trend data over time.
Input: period — 'weekly', 'monthly', 'yearly' (default: monthly).
Use for 'conversion trends', 'how are conversions trending'.`,
    { period: { enum: ["weekly", "monthly", "yearly"], default: "monthly" } },
    async ({ period }) => {
      // Backend ignores `period`: it always returns the last 6 months grouped by {year, month, status}.
      const res = await api.get("/analytics/trends", { period });
      if (res.error) return `Could not fetch trends: ${res.error}`;
      const rows = asList(res);
      const byMonth = new Map();
      for (const r of rows) {
        const id = r._id || {};
        const key = id.year && id.month ? `${MONTHS[id.month - 1]} ${id.year}` : show(r.period || r.month || r.week);
        const m = byMonth.get(key) || { total: 0, won: 0 };
        m.total += r.count || 0;
        if (id.status === "won") m.won += r.count || 0;
        byMonth.set(key, m);
      }
      const lines = [...byMonth.entries()]
        .slice(-10)
        .map(([k, m]) => `  • ${k}: ${m.won} converted of ${m.total} lead(s)`);
      return `Conversion Trends (${period}):\n` + (lines.length ? lines.join("\n") : JSON.stringify(res.data ?? res).slice(0, 500));
    }
  ),

  defineTool(
    "get_sales_funnel",
    `Get the sales funnel breakdown — how many leads are at each stage.
No input needed. Use for 'sales funnel', 'pipeline overview'.`,
    {},
    async () => {
      const res = await api.get("/analytics/funnel");
      if (res.error) return `Could not fetch sales funnel: ${res.error}`;
      const data = res.data ?? res;
      let lines = [];
      if (Array.isArray(data)) {
        lines = data.map((item) => `  • ${titleCase(item.stage || item.status || "N/A")}: ${item.count ?? item.value ?? "N/A"}`);
      } else if (data && typeof data === "object") {
        lines = Object.entries(data).map(([stage, count]) => `  • ${titleCase(stage)}: ${show(count)}`);
      }
      return "Sales Funnel:\n" + (lines.length ? lines.join("\n") : JSON.stringify(data).slice(0, 400));
    }
  ),

  defineTool(
    "get_earnings_overview",
    `Get your earnings dashboard — total earned, this month, pending payout,
average commission. Use for 'my earnings', 'commission summary',
'show earnings', 'help with reports', 'commission earnings up 28%'.`,
    {},
    async () => {
      const res = await api.get("/earnings/dashboard");
      if (res.error) return `Could not fetch earnings: ${res.error}`;
      const data = { ...asObj(res) };
      const insights = (data.insights || []).map((x) => x.message).filter(Boolean);
      delete data.insights;
      let out = flatText("Earnings Overview", { data }, 500);
      if (insights.length) out += "\n  Insights:\n" + insights.map((m) => `    - ${m}`).join("\n");
      return out;
    }
  ),

  defineTool(
    "get_payout_history",
    `Get your payout history.
Inputs: page (default 1), limit (default 20).
Use for 'payout history', 'pending payouts', '5 payouts pending approval',
'how are my partner payouts looking'.`,
    { page: { default: "1" }, limit: { default: "20" } },
    async ({ page, limit }) => {
      // Backend returns the latest 20 *paid* earnings and ignores page/limit.
      const res = await api.get("/earnings/payouts", { page, limit });
      if (res.error) return `Could not fetch payouts: ${res.error}`;
      const payouts = asList(res, "payouts");
      if (!payouts.length) return "No payout records found.";
      const lines = payouts.map(
        (p, i) =>
          `  ${i + 1}. Amount: ${p.commission ?? p.amount ?? "N/A"}` +
          ` | Status: ${upper(p.status)}` +
          ` | Date: ${fmtDate(p.paidAt || p.createdAt)}` +
          ` | ID: ${p._id || "N/A"}`
      );
      return `Payout History (${lines.length}):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "request_payout",
    `Request a withdrawal/payout to your bank account.
Inputs: amount, account_number, bank_name.
ALWAYS confirm with the partner before submitting.`,
    { amount: { required: true }, account_number: { required: true }, bank_name: { required: true } },
    async ({ amount, account_number, bank_name }) => {
      const num = Number(amount);
      if (!Number.isFinite(num) || num <= 0) return `Invalid amount '${amount}'. Please give a positive number.`;
      // Note: backend withdraws ALL pending commission and ignores the body; body kept for parity.
      const res = await api.post("/earnings/withdraw", {
        amount: num,
        bankDetails: { accountNumber: account_number, bankName: bank_name },
      });
      if (res.error) return `Withdrawal request failed: ${res.error}`;
      const d = asObj(res);
      const actual = d.withdrawnAmount ?? amount;
      return (
        `Withdrawal requested!\n  Amount: ${actual}` +
        (d.withdrawnAmount !== undefined && Number(d.withdrawnAmount) !== num
          ? ` (all ${d.count ?? ""} pending earning(s) were withdrawn; you asked for ${amount})`
          : "") +
        `\n  Bank: ${bank_name}\n  Account: ${account_number}\n  Status: PENDING`
      );
    }
  ),

  defineTool(
    "get_all_deal_earnings",
    `Get all deal earnings/commission records.
Inputs: page (default 1), limit (default 20).`,
    { page: { default: "1" }, limit: { default: "20" } },
    async ({ page, limit }) => {
      const res = await api.get("/earnings", { page, limit });
      if (res.error) return `Could not fetch earnings: ${res.error}`;
      const earnings = asList(res, "earnings");
      if (!earnings.length) return "No earnings records found.";
      // fixed: python read e.type, which the Earning model doesn't have — show commission/status/customer.
      const lines = earnings.map(
        (e, i) =>
          `  ${i + 1}. Amount: ${e.amount ?? "N/A"}` +
          ` | Commission: ${e.commission ?? "N/A"}` +
          ` | Status: ${upper(e.status)}` +
          ` | Customer: ${show(e.customer_id)}` +
          ` | Date: ${fmtDate(e.createdAt)}` +
          ` | ID: ${e._id || "N/A"}`
      );
      return `Deal Earnings (${lines.length}):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_my_territories",
    `Get all territories assigned to you.
No input needed. Use for 'my territories', 'which regions am I covering'.`,
    {},
    async () => {
      let territories;
      if (isPartner(role)) {
        // fixed: python used /territories, which is admin-only; a partner's territory comes
        // from /partners/dashboard (partner.territory).
        const res = await api.get("/partners/dashboard");
        if (res.error) return `Could not fetch territories: ${res.error}`;
        const t = asObj(res).partner?.territory;
        territories = t ? [t] : [];
      } else {
        const res = await api.get("/territories", { limit: 100 });
        if (res.error) return `Could not fetch territories: ${res.error}`;
        territories = asList(res, "territories");
      }
      if (!territories.length) return "No territories assigned to you.";
      const lines = territories.map((t, i) => {
        const regions = Array.isArray(t.regions) ? t.regions.join(", ") : t.region || "";
        return `  ${i + 1}. ${t.name || "N/A"} | Regions: ${regions} | ID: ${t._id || "N/A"}`;
      });
      return `Your Territories (${lines.length}):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_territory_performance",
    `Get performance data for a specific territory.
Input: territory_id — MongoDB _id.`,
    { territory_id: { required: true } },
    async ({ territory_id }) => {
      // Admin-only endpoint.
      const res = await api.get(`/territories/${territory_id}/performance`);
      if (res.error) return `Could not fetch territory performance: ${res.error}`;
      return flatText(`Territory Performance (${territory_id})`, res, 400);
    }
  ),

  defineTool(
    "get_partner_performance_table",
    `Get the partner performance comparison table across all partners.
No input needed. Use for 'partner performance table', '3 partner reviews scheduled',
'partners who haven't logged in', 'compare partners'.`,
    {},
    async () => {
      // Admin-only; rows are { partner, leads, dealsWon, revenue, conversionRate }.
      const res = await api.get("/analytics/partners");
      if (res.error) return `Could not fetch partner table: ${res.error}`;
      const rows = asList(res, "partners");
      if (!rows.length) return "No partner performance data available.";
      const lines = rows.map((r, i) => {
        const p = r.partner || r;
        return (
          `  ${i + 1}. ${show(p.userId?.name || p.businessName || p.name)}` +
          ` | Leads: ${r.leads ?? r.totalLeads ?? "N/A"}` +
          ` | Converted: ${r.dealsWon ?? r.converted ?? "N/A"}` +
          ` | Revenue: ${r.revenue ?? "N/A"}` +
          ` | Last Login: ${fmtDate(p.userId?.lastLogin || p.lastLogin)}` +
          ` | ID: ${p._id || "N/A"}`
        );
      });
      return `Partner Performance Table (${lines.length} partners):\n` + lines.join("\n");
    }
  ),
];
