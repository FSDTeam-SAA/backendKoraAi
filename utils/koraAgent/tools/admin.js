// Port of KoraAI/tools/admin.py — System Administrator tools (full platform management).
import { defineTool, fmtDate, asList, asObj, show, upper } from "../toolkit.js";

const label = (key) =>
  String(key)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

const isScalar = (v) => ["string", "number", "boolean"].includes(typeof v);

// Python _flat(): nested dict → bullet lines. Also renders Mongo aggregate
// arrays ([{ _id, count }]) inline since several admin endpoints return those.
const flat = (data, lines, indent = "  ") => {
  for (const [key, val] of Object.entries(data || {})) {
    if (key === "__v") continue;
    if (isScalar(val)) lines.push(`${indent}• ${label(key)}: ${val}`);
    else if (Array.isArray(val)) {
      if (val.length && val.every((x) => x && typeof x === "object" && "_id" in x && "count" in x && isScalar(x._id ?? ""))) {
        lines.push(`${indent}${label(key)}:`);
        for (const x of val) lines.push(`${indent}  - ${x._id ?? "N/A"}: ${x.count}`);
      } else lines.push(`${indent}${label(key)}: ${val.length} item(s)`);
    } else if (val && typeof val === "object") {
      lines.push(`${indent}${label(key)}:`);
      flat(val, lines, indent + "  ");
    }
  }
};

const flatText = (title, res, max = 600) => {
  const data = res?.data ?? res;
  const lines = [];
  if (data && typeof data === "object" && !Array.isArray(data)) flat(data, lines);
  return `${title}:\n` + (lines.length ? lines.join("\n") : JSON.stringify(data ?? "").slice(0, max));
};

// Backend user role enum uses "sale_partner"; the Python/LLM side says "sales_partner".
const normRole = (r) => (r === "sales_partner" ? "sale_partner" : r);
const userStatus = (u) => (u.isBlocked || u.isSuspended ? "SUSPENDED" : "ACTIVE");

// /analytics/partners returns [{ partner: SalePartner(populated userId), leads, dealsWon, revenue, conversionRate }]
const partnerRow = (p) => {
  const sp = p.partner || p;
  const user = sp.userId && typeof sp.userId === "object" ? sp.userId : {};
  return {
    name: user.name || sp.businessName || p.name || p.partnerName || "N/A",
    revenue: Number(p.revenue ?? p.totalRevenue ?? p.earnings ?? 0) || 0,
    revenueRaw: p.revenue ?? p.totalRevenue ?? "N/A",
    leads: p.leads ?? "N/A",
    dealsWon: p.dealsWon ?? "N/A",
    conversion: p.conversionRate ?? "N/A",
    userId: user._id || sp.userId || p.partnerId || "N/A",
  };
};

export const makeAdminTools = ({ api }) => [
  // ── Dashboard & health ────────────────────────────────
  defineTool(
    "get_admin_dashboard",
    "Get the full System Administrator dashboard stats — total users, partners, revenue, platform-wide metrics. No input needed. Use for 'admin overview', 'platform stats', 'show dashboard', 'summarize my day', 'key metrics'.",
    {},
    async () => {
      const res = await api.get("/admin/dashboard");
      if (res.error) return `Could not fetch admin dashboard: ${res.error}`;
      return flatText("Admin Dashboard", res);
    }
  ),

  defineTool(
    "get_overall_system_health",
    "Check overall system health — combines admin dashboard stats and recent system activity to give a platform health overview. No input needed. Use for 'system health', 'platform health', 'overall system health', 'is everything working', 'system status'. NOTE: No dedicated /health endpoint exists; uses admin/dashboard + admin/activity as a proxy.",
    {},
    async () => {
      const [dash, act] = await Promise.all([
        api.get("/admin/dashboard"),
        api.get("/admin/activity", { page: "1", limit: "5" }),
      ]);
      const lines = ["System Health Report:\n"];
      if (!dash.error) {
        lines.push("  ✅ Platform API: OPERATIONAL");
        const data = asObj(dash);
        for (const [k, v] of Object.entries(data).slice(0, 6)) if (isScalar(v)) lines.push(`  • ${label(k)}: ${v}`);
      } else lines.push("  ⚠️ Platform API: Could not verify");
      lines.push("");
      if (!act.error) {
        lines.push(`  ✅ Activity Log: ${asList(act, "activities").length} recent events detected`);
        lines.push("  Platform is receiving and processing requests normally.");
      } else {
        const err = String(act.error || "");
        if (err.includes("403") || err.toLowerCase().includes("access"))
          lines.push("  ✅ Activity Log: Endpoint responding (admin-only access confirmed)");
        else lines.push("  ⚠️ Activity Log: Could not verify — check server logs");
      }
      lines.push("");
      lines.push("  NOTE: For real-time uptime monitoring, set up an external\n  service (e.g. UptimeRobot) pointing to your backend URL.");
      return lines.join("\n");
    }
  ),

  defineTool(
    "get_system_activity",
    "Get platform-wide system activity log — all recent actions across users. Inputs: page, limit. Use for 'system activity', 'recent activity', 'what happened recently', 'platform log', 'activity feed'.",
    { page: { default: "1" }, limit: { default: "20" } },
    async ({ page, limit }) => {
      const res = await api.get("/admin/activity", { page, limit });
      if (res.error) return `Could not fetch system activity: ${res.error}`;
      const list = asList(res, "activities");
      if (!list.length) return "No activity records found.";
      const lines = list.map((a, i) => {
        const u = a.user_id ?? a.user ?? a.userId; // backend populates user_id
        return (
          `  ${i + 1}. [${fmtDate(a.createdAt || a.timestamp)}] ${a.action || a.type || "N/A"}` +
          ` — ${a.description || a.message || "N/A"} | User: ${show(u)}`
        );
      });
      return `System Activity (${lines.length} records):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_platform_settings",
    "Get current platform-wide settings — site name, maintenance mode, etc. No input needed. Use for 'platform settings', 'admin settings', 'show settings', 'is maintenance mode on'.",
    {},
    async () => {
      const res = await api.get("/admin/settings");
      if (res.error) return `Could not fetch platform settings: ${res.error}`;
      return flatText("Platform Settings", res, 400);
    }
  ),

  defineTool(
    "update_platform_settings",
    "Update platform-wide settings. Inputs: site_name — new site name (optional); maintenance_mode — 'true' or 'false' (optional). ALWAYS confirm before enabling maintenance_mode. Use for 'update site name', 'enable maintenance mode', 'disable maintenance'.",
    { site_name: { default: "" }, maintenance_mode: { default: "", enum: ["", "true", "false"] } },
    async ({ site_name, maintenance_mode }) => {
      const body = {};
      if (site_name) body.platformName = site_name; // fixed: python sent siteName; controller whitelists platformName
      if (maintenance_mode) body.maintenanceMode = String(maintenance_mode).toLowerCase() === "true";
      if (!Object.keys(body).length) return "Please provide at least one setting to update.";
      const res = await api.put("/admin/settings", body);
      if (res.error) return `Failed to update settings: ${res.error}`;
      const changed = [];
      if (site_name) changed.push(`Site name → ${site_name}`);
      if (maintenance_mode) changed.push(`Maintenance mode → ${upper(maintenance_mode)}`);
      return "Platform settings updated!\n" + changed.map((c) => `  • ${c}`).join("\n");
    }
  ),

  // ── Users ─────────────────────────────────────────────
  defineTool(
    "get_all_users",
    "List all platform users. Inputs: page (default 1), limit (default 20), role — optional filter: 'business_owner', 'employee', 'sales_partner', 'admin'. Use for 'show all users', 'list users', 'platform users', 'how many users', 'show all partners'.",
    { page: { default: "1" }, limit: { default: "20" }, role: { default: "" } },
    async ({ page, limit, role }) => {
      const params = { page, limit };
      if (role) params.role = normRole(role);
      const res = await api.get("/admin/users", params);
      if (res.error) return `Could not fetch users: ${res.error}`;
      const users = asList(res, "users");
      if (!users.length) return `No users found${role ? " with role: " + role : ""}.`;
      const lines = users.map(
        (u, i) =>
          `${i + 1}. ${u.name || "N/A"} | Role: ${u.role || "N/A"} | Email: ${u.email || "N/A"}` +
          ` | Status: ${userStatus(u)} | Joined: ${fmtDate(u.createdAt)} | ID: ${u._id || "N/A"}`
      );
      return `Users${role ? ` (role: ${role})` : ""} — ${lines.length} found:\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_user_by_id",
    "Get full profile of one platform user. Input: user_id — MongoDB _id. Use for 'user details', 'get user profile', 'show user info'.",
    { user_id: { required: true } },
    async ({ user_id }) => {
      const res = await api.get(`/admin/users/${user_id}`);
      if (res.error) return `Could not fetch user: ${res.error}`;
      const u = asObj(res);
      return (
        `User Details:\n  Name      : ${u.name || "N/A"}\n  Email     : ${u.email || "N/A"}\n` +
        `  Role      : ${u.role || "N/A"}\n  Status    : ${userStatus(u)}\n` +
        `  Joined    : ${fmtDate(u.createdAt)}\n  ID        : ${u._id || "N/A"}`
      );
    }
  ),

  defineTool(
    "update_user_role",
    "Change the role of a platform user. Inputs: user_id — MongoDB _id; new_role — 'admin' or 'sales_partner' (the backend only allows switching to these). ALWAYS confirm before calling. Use for 'change user role', 'make this user an admin', 'promote user'.",
    { user_id: { required: true }, new_role: { required: true } },
    async ({ user_id, new_role }) => {
      const valid = ["admin", "business_owner", "employee", "sales_partner", "user"];
      const role = String(new_role || "").trim();
      if (!valid.includes(role) && role !== "sale_partner") return `Invalid role. Choose from: ${valid.join(", ")}`;
      // fixed: backend PATCH /admin/users/:id/role only accepts admin | sale_partner
      const backendRole = normRole(role);
      if (!["admin", "sale_partner"].includes(backendRole))
        return `Changing a user to '${role}' is not supported by the backend yet — only 'admin' or 'sales_partner' are allowed.`;
      const res = await api.patch(`/admin/users/${user_id}/role`, { role: backendRole });
      if (res.error) return `Failed to update role: ${res.error}`;
      return `User ${user_id} role updated to: ${upper(role)}`;
    }
  ),

  defineTool(
    "suspend_user",
    "Suspend or unsuspend a platform user. Inputs: user_id — MongoDB _id; suspend — 'true' to suspend, 'false' to reactivate (default: true). ALWAYS confirm before calling. Use for 'suspend user', 'ban user', 'reactivate user', 'unsuspend user'.",
    { user_id: { required: true }, suspend: { default: "true", enum: ["true", "false"] } },
    async ({ user_id, suspend }) => {
      const wantSuspended = String(suspend).toLowerCase() !== "false";
      // fixed: backend endpoint toggles isBlocked (ignores body), so read current state first
      const cur = await api.get(`/admin/users/${user_id}`);
      if (cur.error) return `Failed to ${wantSuspended ? "suspend" : "unsuspend"} user: ${cur.error}`;
      if (Boolean(asObj(cur).isBlocked) === wantSuspended)
        return `User ${user_id} is already ${wantSuspended ? "SUSPENDED" : "ACTIVE"}. No change made.`;
      const res = await api.patch(`/admin/users/${user_id}/suspend`, { suspended: wantSuspended });
      if (res.error) return `Failed to ${wantSuspended ? "suspend" : "unsuspend"} user: ${res.error}`;
      return `User ${user_id} has been ${wantSuspended ? "SUSPENDED" : "REACTIVATED"}.`;
    }
  ),

  defineTool(
    "delete_user",
    "Permanently delete a platform user. Input: user_id. ALWAYS confirm before calling. This cannot be undone. Use for 'delete user', 'remove user account'.",
    { user_id: { required: true } },
    async ({ user_id }) => {
      const res = await api.del(`/admin/users/${user_id}`);
      if (res.error) return `Failed to delete user: ${res.error}`;
      return `User ${user_id} has been permanently deleted.`;
    }
  ),

  // ── Partners ──────────────────────────────────────────
  defineTool(
    "get_all_partners",
    "List all sales partners on the platform. Inputs: page, limit. Use for 'show all partners', 'list partners', 'how many partners', 'partner list', 'top performing partners'.",
    { page: { default: "1" }, limit: { default: "20" } },
    async ({ page, limit }) => {
      const res = await api.get("/partners", { page, limit });
      if (res.error) return `Could not fetch partners: ${res.error}`;
      const partners = asList(res, "partners");
      if (!partners.length) return "No partners found.";
      // SalePartner docs: name/email live on populated userId, region on populated territory_id
      const lines = partners.map((p, i) => {
        const u = p.userId && typeof p.userId === "object" ? p.userId : {};
        const t = p.territory_id && typeof p.territory_id === "object" ? p.territory_id : {};
        return (
          `${i + 1}. ${u.name || p.name || p.businessName || "N/A"} | Email: ${u.email || p.email || "N/A"}` +
          ` | Region: ${t.region || t.name || p.region || "N/A"} | Joined: ${fmtDate(p.createdAt)}` +
          ` | ID: ${p._id || "N/A"} | User ID: ${u._id || p.userId || "N/A"}`
        );
      });
      return (
        `Partners (${lines.length} found):\n` +
        lines.join("\n") +
        "\n\n(Use 'ID' for assign_territory_to_partner, 'User ID' for get_partner_performance.)"
      );
    }
  ),

  defineTool(
    "get_partner_performance",
    "Get full performance data for a specific partner. Input: partner_id — the partner's USER _id (the 'User ID' from get_all_partners). Use for 'partner performance', 'how is partner X doing', 'partner stats', 'partner revenue'.",
    { partner_id: { required: true } },
    async ({ partner_id }) => {
      const res = await api.get(`/partners/${partner_id}/performance`);
      if (res.error) return `Could not fetch partner performance: ${res.error}`;
      return flatText(`Partner Performance — ${partner_id}`, res, 500);
    }
  ),

  defineTool(
    "get_underperforming_partners",
    "Identify the bottom N partners by revenue (underperforming). Input: bottom_n — how many to show (default: 3). Use for 'underperforming partners', 'worst performing partners', 'partners with low revenue', '3 underperforming partners'. NOTE: Uses GET /analytics/partners sorted by lowest revenue.",
    { bottom_n: { default: "3" } },
    async ({ bottom_n }) => {
      const res = await api.get("/analytics/partners");
      if (res.error) return `Could not fetch partner analytics: ${res.error}`;
      const partners = asList(res, "partners").map(partnerRow);
      if (!partners.length) return "No partner analytics data found.";
      partners.sort((a, b) => a.revenue - b.revenue);
      const n = Math.min(parseInt(bottom_n, 10) || 3, partners.length);
      const lines = partners.slice(0, n).map(
        (p, i) =>
          `  ${i + 1}. ${p.name} | Revenue: ${p.revenueRaw} | Leads: ${p.leads} | Deals Won: ${p.dealsWon}` +
          ` | Conversion: ${p.conversion}% | ID: ${p.userId}`
      );
      return (
        `Bottom ${n} Underperforming Partners:\n` +
        lines.join("\n") +
        "\n\nConsider scheduling a review call or assigning them to a different territory."
      );
    }
  ),

  defineTool(
    "add_sales_partner",
    "Add a new sales partner to the platform. Inputs: name, email, password, phone, region (optional). Use for 'add partner', 'create sales partner', 'new partner'.",
    {
      name: { required: true },
      email: { required: true },
      password: { required: true },
      phone: { required: true },
      region: { default: "" },
    },
    async ({ name, email, password, phone, region }) => {
      // fixed: controller also requires confirmPassword; region is not stored by this endpoint
      const res = await api.post("/auth/add-sales-partner", {
        name,
        email,
        password,
        confirmPassword: password,
        phoneNumber: phone,
      });
      if (res.error) return `Failed to add sales partner: ${res.error}`;
      const data = asObj(res);
      return (
        `Sales partner added!\n  Name   : ${name}\n  Email  : ${data.email || email}\n` +
        `  Region : ${region || "Not assigned"}\n  ID     : ${data._id || "N/A"}\n` +
        `A verification OTP was emailed to the partner.` +
        (region ? "\nNote: region isn't saved here — assign a territory with assign_territory_to_partner." : "")
      );
    }
  ),

  defineTool(
    "create_partner",
    "Create a new partner record directly (account is ready to use immediately). Inputs: name, email, phone, password (temporary login password), business_name (optional, defaults to name), territory_id (optional), region (optional, informational). Use for 'create new partner and assign territory'.",
    {
      name: { required: true },
      email: { required: true },
      phone: { required: true },
      password: { required: true, description: "temporary password for the partner's login" },
      business_name: { default: "" },
      territory_id: { default: "" },
      region: { default: "" },
    },
    async ({ name, email, phone, password, business_name, territory_id, region }) => {
      // fixed: controller requires password + businessName and takes territory_id (no region field)
      const body = { name, email, phoneNumber: phone, password, businessName: business_name || name };
      if (territory_id) body.territory_id = territory_id;
      const res = await api.post("/partners", body);
      if (res.error) return `Failed to create partner: ${res.error}`;
      const data = asObj(res);
      const t = data.territory_id && typeof data.territory_id === "object" ? data.territory_id : {};
      return (
        `Partner created!\n  Name   : ${name}\n  Email  : ${email}\n` +
        `  Region : ${t.region || t.name || region || "Not assigned"}\n  ID     : ${data._id || "N/A"}`
      );
    }
  ),

  defineTool(
    "assign_territory_to_partner",
    "Assign a territory to a partner. Inputs: partner_id (the partner record 'ID' from get_all_partners), territory_id — both MongoDB _ids. Use for 'assign territory', 'give partner a territory'.",
    { partner_id: { required: true }, territory_id: { required: true } },
    async ({ partner_id, territory_id }) => {
      // fixed: python sent { territoryId }; controller reads territory_id
      const res = await api.patch(`/partners/${partner_id}/assign-territory`, { territory_id });
      if (res.error) return `Failed to assign territory: ${res.error}`;
      return `Territory assigned!\n  Partner   : ${partner_id}\n  Territory : ${territory_id}`;
    }
  ),

  // ── Analytics ─────────────────────────────────────────
  defineTool(
    "get_analytics_dashboard",
    "Get the full sales analytics dashboard — platform-wide revenue, deals, conversion rates, top metrics. No input needed. Use for 'analytics overview', 'sales analytics', 'show key insights', 'platform performance'.",
    {},
    async () => {
      const res = await api.get("/analytics/dashboard");
      if (res.error) return `Could not fetch analytics: ${res.error}`;
      return flatText("Analytics Dashboard", res);
    }
  ),

  defineTool(
    "get_revenue_insights",
    "Get revenue insights and trends by time period. Inputs: period ('weekly', 'monthly', 'quarterly', 'yearly'), year e.g. '2026'. Use for 'revenue insights', 'revenue trend', 'show revenue', 'revenue for last 6 months', 'how is revenue performing'.",
    { period: { default: "monthly" }, year: { default: "2026" } },
    async ({ period, year }) => {
      // fixed: backend /analytics/revenue takes period=7d|30d|90d (rolling window, max 90 days; no year filter)
      const p = String(period).toLowerCase();
      const window = /^(7|30|90)d$/.test(p) ? p : p.startsWith("week") ? "7d" : p.startsWith("month") ? "30d" : "90d";
      let res = await api.get("/analytics/revenue", { period: window });
      if (res.error) res = await api.get("/accounting/revenue", { period: "month" }); // fallback, same as Python
      if (res.error) return `Could not fetch revenue insights: ${res.error}`;
      const data = res?.data ?? res;
      let lines = [];
      if (Array.isArray(data)) {
        let total = 0;
        lines = data
          .filter((r) => r && typeof r === "object")
          .map((r, i) => {
            const d = r._id && typeof r._id === "object" ? r._id : null;
            const when = d
              ? `${d.year}-${String(d.month).padStart(2, "0")}${d.day ? "-" + String(d.day).padStart(2, "0") : ""}`
              : r.period || r.month || r.label || i + 1;
            const amt = r.revenue ?? r.amount ?? r.value ?? "N/A";
            total += Number(amt) || 0;
            return `  ${i + 1}. ${when}: ${amt}${r.deals !== undefined ? ` (${r.deals} deal(s))` : ""}`;
          });
        if (lines.length) lines.push(`  Total: ${total}`);
      } else if (data && typeof data === "object") flat(data, lines);
      return (
        `Revenue Insights (${period} / ${year}, last ${window}):\n` +
        (lines.length ? lines.join("\n") : "No won-deal revenue in this period.")
      );
    }
  ),

  defineTool(
    "get_partner_performance_table",
    "Get the full partner performance comparison table — all partners ranked by revenue, leads, and conversion rate. No input needed. Use for 'partner performance table', 'top partners', 'show top 5 partners by revenue', 'partner ranking'.",
    {},
    async () => {
      const res = await api.get("/analytics/partners");
      if (res.error) return `Could not fetch partner performance: ${res.error}`;
      const partners = asList(res, "partners").map(partnerRow);
      if (!partners.length) return "No partner performance data found.";
      partners.sort((a, b) => b.revenue - a.revenue);
      const lines = partners.map(
        (p, i) =>
          `  ${i + 1}. ${p.name} | Revenue: ${p.revenueRaw} | Leads: ${p.leads} | Deals Won: ${p.dealsWon} | Conversion: ${p.conversion}%`
      );
      return `Partner Performance Table (${lines.length} partners):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_sales_funnel",
    "Get the sales funnel — leads at each stage and conversion rates. No input needed. Use for 'sales funnel', 'pipeline stages', 'funnel overview', 'conversion funnel'.",
    {},
    async () => {
      const res = await api.get("/analytics/funnel");
      if (res.error) return `Could not fetch sales funnel: ${res.error}`;
      const data = res?.data ?? res;
      const lines = [];
      if (Array.isArray(data)) {
        const total = data.reduce((s, x) => s + (Number(x?.count) || 0), 0);
        for (const st of data) {
          if (!st || typeof st !== "object") continue;
          const rate = st.conversionRate ?? st.rate ?? (total ? ((Number(st.count || 0) / total) * 100).toFixed(1) : "N/A");
          lines.push(`  • ${st.stage || st.status || st.name || "N/A"}: ${st.count || 0} leads (${rate}% of leads)`);
        }
      } else if (data && typeof data === "object") flat(data, lines);
      return "Sales Funnel:\n" + (lines.length ? lines.join("\n") : JSON.stringify(data).slice(0, 400));
    }
  ),

  defineTool(
    "get_conversion_trends",
    "Get conversion rate trends over time. No input needed. Use for 'conversion trends', 'how is conversion rate changing', 'lead conversion over time'.",
    {},
    async () => {
      const res = await api.get("/analytics/trends");
      if (res.error) return `Could not fetch conversion trends: ${res.error}`;
      const data = res?.data ?? res;
      let lines = [];
      if (Array.isArray(data)) {
        // backend: [{ _id: { year, month, status }, count }] for the last 6 months
        const byMonth = new Map();
        for (const r of data) {
          const id = r?._id || {};
          const key = id.year ? `${id.year}-${String(id.month).padStart(2, "0")}` : "N/A";
          if (!byMonth.has(key)) byMonth.set(key, {});
          byMonth.get(key)[id.status || "unknown"] = r.count || 0;
        }
        lines = [...byMonth.entries()].map(([month, counts], i) => {
          const total = Object.values(counts).reduce((s, n) => s + n, 0);
          const won = counts.won || 0;
          const parts = Object.entries(counts).map(([s, n]) => `${s}: ${n}`).join(", ");
          return `  ${i + 1}. ${month} | ${total} leads | Won: ${won} (${total ? ((won / total) * 100).toFixed(1) : 0}%) | ${parts}`;
        });
      } else if (data && typeof data === "object") flat(data, lines);
      return "Conversion Trends:\n" + (lines.length ? lines.join("\n") : JSON.stringify(data).slice(0, 400));
    }
  ),

  defineTool(
    "get_territory_performance",
    "Get performance breakdown by territory. No input needed. Use for 'territory performance', 'which territory is best', 'territory analytics'.",
    {},
    async () => {
      const res = await api.get("/analytics/territories");
      if (res.error) return `Could not fetch territory performance: ${res.error}`;
      const list = asList(res, "territories");
      if (!list.length) return "No territory performance data found.";
      // backend: [{ territory: {name, assigned_partner_id}, leads, customers, revenue }]
      const lines = list.map((t, i) => {
        const terr = t.territory || t;
        return (
          `  ${i + 1}. ${terr.name || "N/A"} | Revenue: ${t.revenue ?? "N/A"}` +
          ` | Partner: ${show(terr.assigned_partner_id, t.partners ?? "N/A")}` +
          ` | Leads: ${t.leads ?? "N/A"} | Customers: ${t.customers ?? "N/A"}`
        );
      });
      return `Territory Performance (${lines.length} territories):\n` + lines.join("\n");
    }
  ),

  // ── Leads ─────────────────────────────────────────────
  defineTool(
    "get_leads_not_contacted",
    "Get all leads that have not been contacted yet. No input needed. Use for 'leads not contacted', 'uncontacted leads', 'new leads that need follow-up', 'leads needing attention'. NOTE: Uses GET /leads?status=new — 'new' status means not yet contacted.",
    {},
    async () => {
      const res = await api.get("/leads", { status: "new", limit: "50" });
      if (res.error) return `Could not fetch leads: ${res.error}`;
      const leads = asList(res, "leads");
      if (!leads.length) return "No uncontacted leads found. All leads have been actioned!";
      const lines = leads.map(
        (l, i) =>
          `  ${i + 1}. ${l.name || "N/A"} | Company: ${l.company || "N/A"} | Source: ${l.source || "N/A"}` +
          ` | Created: ${fmtDate(l.createdAt)} | ID: ${l._id || "N/A"}`
      );
      return (
        `Leads Not Yet Contacted (${lines.length} found):\n` +
        lines.join("\n") +
        `\n\nRecommendation: Assign these ${lines.length} leads to partners or mark them as 'contacted' after outreach.`
      );
    }
  ),

  defineTool(
    "get_all_admin_leads",
    "Get all leads across the entire platform (admin view). Inputs: page, limit, status (new/contacted/qualified/proposal/won/lost). Use for 'all platform leads', 'show all leads', 'lead overview'.",
    { page: { default: "1" }, limit: { default: "20" }, status: { default: "" } },
    async ({ page, limit, status }) => {
      const params = { page, limit };
      if (status) params.status = status;
      const res = await api.get("/leads", params);
      if (res.error) return `Could not fetch leads: ${res.error}`;
      const leads = asList(res, "leads");
      if (!leads.length) return `No leads found${status ? " with status: " + status : ""}.`;
      const lines = leads.map(
        (l, i) =>
          `${i + 1}. ${l.name || "N/A"} | Status: ${upper(l.status)} | Source: ${l.source || "N/A"}` +
          ` | Company: ${l.company || "N/A"} | ID: ${l._id || "N/A"}`
      );
      return `Leads (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_lead_analytics",
    "Get platform-wide lead analytics — conversion rate, leads by source/status. No input needed. Use for 'lead analytics', 'lead overview', 'lead stats'.",
    {},
    async () => {
      const res = await api.get("/leads/analytics");
      if (res.error) return `Could not fetch lead analytics: ${res.error}`;
      return flatText("Lead Analytics", res, 400);
    }
  ),

  // ── Support tickets ───────────────────────────────────
  defineTool(
    "get_ticket_stats",
    "Get support ticket statistics — total, open, resolved, by category. No input needed. Use for 'ticket stats', 'support overview', 'top support issues', 'how many open tickets'.",
    {},
    async () => {
      const res = await api.get("/support/stats");
      if (res.error) return `Could not fetch ticket stats: ${res.error}`;
      return flatText("Support Ticket Stats", res, 400);
    }
  ),

  defineTool(
    "get_all_tickets",
    "Get all support tickets across the platform (admin view). Inputs: status (open/in_progress/resolved/closed), page. Use for 'all tickets', 'open tickets', 'unresolved tickets', 'support tickets overview'.",
    { status: { default: "" }, page: { default: "1" } },
    async ({ status, page }) => {
      const params = { page };
      if (status) params.status = status;
      const res = await api.get("/support", params);
      if (res.error) return `Could not fetch tickets: ${res.error}`;
      const tickets = asList(res, "tickets");
      if (!tickets.length) return `No tickets found${status ? " with status: " + status : ""}.`;
      // backend fields: type (category), created_by_partner_id / created_by_employee_id (populated)
      const lines = tickets.map(
        (t, i) =>
          `${i + 1}. [${upper(t.priority)}] ${t.subject || "N/A"} | Category: ${t.type || t.category || "N/A"}` +
          ` | Status: ${upper(t.status)} | From: ${show(t.created_by_partner_id || t.created_by_employee_id || t.user)}` +
          ` | ID: ${t._id || "N/A"}`
      );
      return `Support Tickets (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "close_ticket",
    "Close a support ticket. Input: ticket_id — MongoDB _id. ALWAYS confirm before calling. Use for 'close ticket', 'resolve ticket', 'mark ticket as closed'.",
    { ticket_id: { required: true } },
    async ({ ticket_id }) => {
      const res = await api.patch(`/support/${ticket_id}/close`, {});
      if (res.error) return `Failed to close ticket: ${res.error}`;
      return `Ticket ${ticket_id} has been CLOSED.`;
    }
  ),

  defineTool(
    "assign_ticket",
    "Assign a support ticket to an agent (admin user). Inputs: ticket_id, agent_id — both MongoDB _ids. Use for 'assign ticket to agent', 'route ticket'.",
    { ticket_id: { required: true }, agent_id: { required: true } },
    async ({ ticket_id, agent_id }) => {
      // fixed: python sent { agentId }; controller reads admin_id
      const res = await api.patch(`/support/${ticket_id}/assign`, { admin_id: agent_id });
      if (res.error) return `Failed to assign ticket: ${res.error}`;
      return `Ticket ${ticket_id} assigned to agent ${agent_id}.`;
    }
  ),

  // ── Customer suggestions ──────────────────────────────
  defineTool(
    "get_customer_smart_suggestions",
    "Get smart customer insights for the admin — customers not visited, top revenue customers, new customers this month, inactive customers. No input needed. Use for 'customer suggestions', 'smart suggestions', 'customer insights', 'customers not visited in 30 days', 'top customers', 'new customers this month', 'inactive customers'. NOTE: Derived from GET /customers/stats; 'last visited' filtering is not available.",
    {},
    async () => {
      const res = await api.get("/customers/stats");
      if (res.error) return `Could not fetch customer stats: ${res.error}`;
      const data = res?.data;
      if (!data || typeof data !== "object" || Array.isArray(data)) return `Unexpected response: ${JSON.stringify(data).slice(0, 200)}`;
      const total = data.totalCustomers ?? data.total ?? 0;
      const active = data.activeCustomers ?? data.active ?? 0;
      const newMonth = data.newCustomers ?? data.newThisMonth ?? 0; // backend: created in last 30 days
      const avgRev = data.avgRevenuePerCustomer ?? "N/A";
      const totalRev = data.totalRevenue ?? "N/A";
      const inactive = total && active ? Math.max(0, Number(total) - Number(active)) : "N/A";
      return (
        "Customer Smart Suggestions:\n\n" +
        "  📊 Platform Customer Overview:\n" +
        `    • Total Customers     : ${total}\n` +
        `    • Active Customers    : ${active}\n` +
        `    • New This Month      : ${newMonth}\n` +
        `    • Inactive/At-Risk    : ${inactive}\n` +
        `    • Avg Revenue/Customer: ${avgRev}\n` +
        `    • Total Revenue       : ${totalRev}\n\n` +
        "  💡 Smart Suggestions:\n" +
        `    1. You have ${newMonth} new customers this month — consider a welcome sequence to onboard them.\n` +
        `    2. ${inactive} customers appear inactive — follow up to boost retention.\n` +
        "    3. Your top customers likely generate ~60% of revenue — identify and prioritize them.\n" +
        `    4. Avg revenue per customer is ${avgRev} — upsell opportunities may exist.\n\n` +
        "  ⚠️  NOTE: 'Customers not visited in 30 days' requires a\n" +
        "    lastVisit filter endpoint not currently in the backend API.\n" +
        "    Ask the Node.js team to add: GET /customers?lastVisitBefore=<date>"
      );
    }
  ),

  defineTool(
    "send_reminder_to_inactive_customers",
    "Attempt to send reminders to inactive customers. No input needed. Use for 'send reminder to inactive customers', 'remind inactive customers', 'customer follow-up reminders'. NOTE: Not implementable with the current backend — explains the limitation.",
    {},
    () =>
      "⚠️  Cannot Send Reminders — Missing Backend Endpoint\n\n" +
      "This feature requires a backend email/notification trigger endpoint\n" +
      "that does not currently exist in the API.\n\n" +
      "What's needed from the Node.js team:\n" +
      "  • POST /customers/notify-inactive\n" +
      "    Body: { 'daysInactive': 30, 'messageTemplate': '...' }\n\n" +
      "  OR\n\n" +
      "  • POST /customers/:id/notify\n" +
      "    Body: { 'message': '...', 'channel': 'email' }\n\n" +
      "Current workaround:\n" +
      "  1. Call 'get customer stats' to identify inactive count.\n" +
      "  2. Export the customer list manually from the dashboard.\n" +
      "  3. Send reminders via your email marketing tool (e.g. Mailchimp).\n\n" +
      "Once the Node.js team adds the endpoint, this tool will be updated."
  ),

  // ── Workflows ─────────────────────────────────────────
  defineTool(
    "get_workflow_stats",
    "Get workflow statistics — total workflows, executions, success rate. No input needed. Use for 'workflow stats', 'workflow overview', 'how many workflows are running'.",
    {},
    async () => {
      const res = await api.get("/workflows/stats");
      if (res.error) return `Could not fetch workflow stats: ${res.error}`;
      return flatText("Workflow Stats", res, 400);
    }
  ),

  defineTool(
    "get_all_workflows",
    "List all platform workflows. Input: page (default 1). Use for 'show workflows', 'list workflows', 'all workflows'.",
    { page: { default: "1" } },
    async ({ page }) => {
      const res = await api.get("/workflows", { page });
      if (res.error) return `Could not fetch workflows: ${res.error}`;
      const list = asList(res, "workflows");
      if (!list.length) return "No workflows found.";
      const lines = list.map(
        (w, i) =>
          `  ${i + 1}. ${w.name || "N/A"} | Type: ${w.workflow_type || w.trigger || "N/A"} | Status: ${upper(w.status)}` +
          ` | Steps: ${Array.isArray(w.steps) ? w.steps.length : 0} | ID: ${w._id || "N/A"}`
      );
      return `Workflows (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "execute_workflow",
    "Manually trigger a workflow execution (re-runs a saved workflow with its stored type and payload). Input: workflow_id — MongoDB _id. ALWAYS confirm before calling. Use for 'run workflow', 'execute workflow', 'trigger workflow'.",
    { workflow_id: { required: true } },
    async ({ workflow_id }) => {
      // fixed: python posted { workflowId }; backend POST /workflows/execute runs by { workflowType, payload },
      // so load the saved workflow first and re-run it with its stored type + payload.
      const wfRes = await api.get(`/workflows/${workflow_id}`);
      if (wfRes.error) return `Failed to execute workflow: ${wfRes.error}`;
      const wf = asObj(wfRes);
      if (!wf.workflow_type) return `Failed to execute workflow: workflow ${workflow_id} has no workflow_type to run.`;
      const res = await api.post("/workflows/execute", { workflowType: wf.workflow_type, payload: wf.payload || {} });
      if (res.error) return `Failed to execute workflow: ${res.error}`;
      return `Workflow ${workflow_id} has been triggered successfully.`;
    }
  ),

  // ── Subscription plans ────────────────────────────────
  defineTool(
    "get_all_subscription_plans",
    "Get all subscription plans managed by the admin. No input needed. Use for 'show all plans', 'subscription plans', 'pricing plans', 'plan management'.",
    {},
    async () => {
      const res = await api.get("/subscription/admin/plans");
      if (res.error) return `Could not fetch plans: ${res.error}`;
      const plans = asList(res, "plans");
      if (!plans.length) return "No subscription plans found.";
      const lines = [];
      for (const p of plans) {
        // backend plan: monthlyPrice / annualPrice / currency (no single price/interval)
        const cur = upper(p.currency, "EUR");
        const price =
          p.monthlyPrice !== undefined || p.annualPrice !== undefined
            ? `${cur} ${p.monthlyPrice ?? 0}/month, ${cur} ${p.annualPrice ?? 0}/year`
            : `$${p.price ?? "N/A"}/${p.interval || "month"}`;
        lines.push(`  • ${p.name || "N/A"} — ${price}${p.isActive === false ? " (inactive)" : ""} | ID: ${p._id || "N/A"}`);
        for (const f of (p.features || []).slice(0, 3)) lines.push(`    - ${show(f)}`);
      }
      return `Subscription Plans (${plans.length}):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "create_subscription_plan",
    "Create a new subscription plan. Inputs: name — plan name e.g. 'Pro', 'Enterprise'; price — price as number e.g. '49'; interval — 'monthly' or 'yearly' (default: monthly); features — comma-separated features e.g. 'Unlimited employees,Priority support'. Use for 'create new plan', 'add subscription plan'.",
    {
      name: { required: true },
      price: { required: true },
      interval: { default: "monthly", enum: ["monthly", "yearly"] },
      features: { default: "" },
    },
    async ({ name, price, interval, features }) => {
      const featureList = features ? String(features).split(",").map((f) => f.trim()).filter(Boolean) : [];
      const amount = parseFloat(price);
      if (!Number.isFinite(amount)) return `Invalid price '${price}'. Please give a number like 49.`;
      // fixed: python sent { price, interval }; controller reads monthlyPrice / annualPrice
      const body = { name, features: featureList };
      if (String(interval).toLowerCase().startsWith("year") || interval === "annual") body.annualPrice = amount;
      else body.monthlyPrice = amount;
      const res = await api.post("/subscription/admin/plans", body);
      if (res.error) return `Failed to create plan: ${res.error}`;
      const data = asObj(res);
      return (
        `Plan created!\n  Name     : ${name}\n  Price    : $${price}/${interval}\n` +
        `  Features : ${featureList.join(", ") || "None specified"}\n  ID       : ${data._id || "N/A"}`
      );
    }
  ),
];
