// Port of KoraAI/tools/leads.py
import { randomUUID } from "node:crypto";
import { defineTool, fmtDate, asList, asObj, show, upper } from "../toolkit.js";

const titleCase = (key) =>
  String(key)
    .replace(/[_-]/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());

// fixed: python allowed 'negotiation'; the lead controller only accepts these six
const VALID_STATUSES = ["new", "contacted", "qualified", "proposal", "won", "lost"];

// Lead model stores `phone` (python used phoneNumber)
const lPhone = (l) => l.phone || l.phoneNumber || "N/A";

export const makeLeadTools = ({ api }) => [
  defineTool(
    "get_lead_analytics",
    `Get lead analytics — total leads, conversion rate, leads by status, and pipeline overview.
No input needed. Use for 'lead overview', 'how many leads do I have', 'lead analytics', 'pipeline status', 'conversion rate'.`,
    {},
    async () => {
      const res = await api.get("/leads/analytics");
      if (res.error) return `Could not fetch lead analytics: ${res.error}`;
      const data = asObj(res);
      const lines = [];
      for (const [key, val] of Object.entries(data)) {
        const label = titleCase(key);
        if (typeof val === "number") lines.push(`  • ${label}: ${Math.round(val * 100) / 100}`);
        else if (["string", "boolean"].includes(typeof val)) lines.push(`  • ${label}: ${val}`);
        else if (Array.isArray(val)) {
          // leadBySource / leadByStatus come as [{ _id, count }] — show the breakdown
          if (val.length && val.every((v) => v && typeof v === "object" && "count" in v)) {
            lines.push(`  ${label}:`);
            for (const v of val) lines.push(`    - ${show(v._id, "unknown")}: ${v.count}`);
          } else lines.push(`  ${label}: ${val.length} item(s)`);
        } else if (val && typeof val === "object") {
          lines.push(`  ${label}:`);
          for (const [k2, v2] of Object.entries(val)) lines.push(`    - ${k2}: ${show(v2)}`);
        }
      }
      return "Lead Analytics:\n" + (lines.length ? lines.join("\n") : JSON.stringify(data).slice(0, 500));
    }
  ),

  defineTool(
    "get_all_leads",
    `List all leads, optionally filtered by status.
Inputs:
  page   — page number (default 1)
  limit  — results per page (default 20)
  status — optional filter: 'new', 'contacted', 'qualified', 'proposal', 'won', 'lost'
Use for 'show leads', 'list new leads', 'qualified leads', 'all leads'.`,
    { page: { default: "1" }, limit: { default: "20" }, status: { default: "" } },
    async ({ page, limit, status }) => {
      const params = { page, limit };
      if (status) params.status = String(status).toLowerCase();
      const res = await api.get("/leads", params);
      if (res.error) return `Could not fetch leads: ${res.error}`;
      const leads = asList(res, "leads");
      if (!leads.length) return `No leads found${status ? " with status: " + status : ""}.`;
      const lines = leads.map(
        (l, i) =>
          `${i + 1}. ${l.name || "N/A"} | Company: ${l.company || "N/A"} | Email: ${l.email || "N/A"}` +
          ` | Source: ${l.source || "N/A"} | Status: ${upper(l.status)} | ID: ${l._id || "N/A"}`
      );
      return `Leads (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_lead_by_id",
    "Get full details of one lead.\nInput: lead_id — MongoDB _id.",
    { lead_id: { required: true } },
    async ({ lead_id }) => {
      const res = await api.get(`/leads/${lead_id}`);
      if (res.error) return `Could not fetch lead: ${res.error}`;
      const l = asObj(res);
      return (
        `Lead Details:\n` +
        `  Name    : ${l.name || "N/A"}\n` +
        `  Company : ${l.company || "N/A"}\n` +
        `  Email   : ${l.email || "N/A"}\n` +
        `  Phone   : ${lPhone(l)}\n` +
        `  Source  : ${l.source || "N/A"}\n` +
        `  Status  : ${upper(l.status)}\n` +
        `  Created : ${fmtDate(l.createdAt)}\n` +
        `  ID      : ${l._id || "N/A"}`
      );
    }
  ),

  defineTool(
    "create_lead",
    `Create a new lead manually.
Inputs:
  name    — lead contact name (required)
  email   — email address (required by the backend)
  phone   — phone number (optional)
  company — company or business name (optional)
  source  — where the lead came from: 'website', 'referral', 'ad_campaign', 'partner', 'manual', 'other' (default: manual)`,
    {
      name: { required: true },
      email: { default: "" },
      phone: { default: "" },
      company: { default: "" },
      source: { default: "manual" },
    },
    async ({ name, email, phone, company, source }) => {
      if (!email) return "An email address is required to create a lead. Please ask for the lead's email.";
      // fixed: python sent phoneNumber; controller reads phone. Source enum has no social_media/walk_in → 'other'
      const SOURCES = ["website", "referral", "ad_campaign", "partner", "manual", "lead_generator", "other"];
      const src = SOURCES.includes(String(source).toLowerCase()) ? String(source).toLowerCase() : "other";
      const body = { name, source: src, email };
      if (phone) body.phone = phone;
      if (company) body.company = company;
      const res = await api.post("/leads", body);
      if (res.error) return `Failed to create lead: ${res.error}`;
      const data = asObj(res);
      return (
        `Lead created!\n` +
        `  Name    : ${name}\n` +
        `  Company : ${company || "Not provided"}\n` +
        `  Source  : ${src}\n` +
        `  Status  : ${upper(data.status || "new")}\n` +
        `  ID      : ${data._id || "N/A"}`
      );
    }
  ),

  defineTool(
    "update_lead",
    `Update an existing lead's details.
Input: lead_id (required). Then any of: name, company, email, phone.
Only provide the fields you want to change.`,
    {
      lead_id: { required: true },
      name: { default: "" },
      company: { default: "" },
      email: { default: "" },
      phone: { default: "" },
    },
    async ({ lead_id, name, company, email, phone }) => {
      const body = {};
      if (name) body.name = name;
      if (company) body.company = company;
      if (email) body.email = email;
      if (phone) body.phone = phone; // fixed: python used phoneNumber
      if (!Object.keys(body).length) return "Please provide at least one field to update.";
      const res = await api.put(`/leads/${lead_id}`, body);
      if (res.error) return `Failed to update lead: ${res.error}`;
      return `Lead ${lead_id} updated.\nFields changed: ${Object.keys(body).join(", ")}`;
    }
  ),

  defineTool(
    "change_lead_status",
    `Move a lead to a new stage in the pipeline.
Inputs:
  lead_id — MongoDB _id
  status  — one of: 'new', 'contacted', 'qualified', 'proposal', 'won', 'lost'
Use for 'mark lead as qualified', 'move lead to proposal', 'lead won'.`,
    { lead_id: { required: true }, status: { required: true } },
    async ({ lead_id, status }) => {
      const s = String(status).toLowerCase();
      if (!VALID_STATUSES.includes(s))
        return `Invalid status '${status}'. Valid options: ${[...VALID_STATUSES].sort().join(", ")}`;
      const res = await api.patch(`/leads/${lead_id}/status`, { status: s });
      if (res.error) return `Failed to update lead status: ${res.error}`;
      return `Lead ${lead_id} status updated to: ${s.toUpperCase()}`;
    }
  ),

  defineTool(
    "bulk_update_lead_status",
    `Update the status of multiple leads at once.
Inputs:
  lead_ids_csv — comma-separated list of lead IDs e.g. 'id1,id2,id3'
  status       — new status: 'new', 'contacted', 'qualified', 'proposal', 'won', 'lost'
Use for 'mark all these leads as contacted', 'bulk update leads'.`,
    { lead_ids_csv: { required: true }, status: { required: true } },
    async ({ lead_ids_csv, status }) => {
      const ids = String(lead_ids_csv).split(",").map((x) => x.trim()).filter(Boolean);
      if (!ids.length) return "Please provide at least one lead ID.";
      const s = String(status).toLowerCase();
      if (!VALID_STATUSES.includes(s))
        return `Invalid status '${status}'. Valid options: ${[...VALID_STATUSES].sort().join(", ")}`;
      const res = await api.post("/leads/bulk-status", { leadIds: ids, status: s });
      if (res.error) return `Bulk update failed: ${res.error}`;
      const data = asObj(res);
      return (
        `Bulk status update complete!\n` +
        `  Leads updated : ${data.modifiedCount ?? ids.length}\n` +
        `  New status    : ${s.toUpperCase()}`
      );
    }
  ),

  defineTool(
    "convert_lead_to_customer",
    `Convert a qualified lead into a customer.
Input: lead_id — MongoDB _id of the lead to convert.
Use for 'convert lead to customer', 'lead is now a client', 'lead closed won'.
IMPORTANT: Only convert leads that are qualified or won. Confirm first.`,
    { lead_id: { required: true } },
    async ({ lead_id }) => {
      // fixed: python used POST /leads/:id/convert, which now returns 410 Gone. Conversion goes through
      // POST /sales-experience/leads/:id/convert (needs operationId) and creates/links an Organization.
      const res = await api.post(`/sales-experience/leads/${lead_id}/convert`, { operationId: randomUUID() });
      if (res.error) return `Failed to convert lead: ${res.error}`;
      const data = asObj(res);
      const orgId = data.organizationId || data._id || data.customerId || "N/A";
      return (
        `Lead successfully converted to customer!\n` +
        `  Lead ID         : ${lead_id}\n` +
        `  Organization ID : ${orgId}${data.replayed ? " (already converted earlier)" : ""}\n` +
        `  The lead is now marked WON and linked to a customer organization (status: onboarding).`
      );
    }
  ),

  defineTool(
    "delete_lead",
    "Delete a lead permanently. ALWAYS confirm before calling.\nInput: lead_id.",
    { lead_id: { required: true } },
    async ({ lead_id }) => {
      const res = await api.del(`/leads/${lead_id}`);
      if (res.error) return `Failed to delete lead: ${res.error}`;
      return `Lead ${lead_id} has been permanently deleted.`;
    }
  ),

  defineTool(
    "generate_leads_with_ai",
    `Use AI to generate new lead suggestions based on industry and location.
Inputs:
  industry — business sector e.g. 'beauty salon', 'restaurant', 'gym'
  location — city or area e.g. 'Dhaka', 'Chittagong'
Use for 'generate leads', 'find new prospects', 'AI lead generation'.`,
    { industry: { required: true }, location: { required: true } },
    async ({ industry, location }) => {
      // fixed: python sent { criteria:{industry,location} }; controller reads top-level location + businessType
      const res = await api.post("/leads/generate", { location, businessType: industry });
      if (res.error) return `Lead generation failed: ${res.error}`;
      const leads = asList(res, "leads");
      if (!leads.length)
        return `AI lead generation for '${industry}' in '${location}' complete.\nCheck your leads list for newly added prospects.`;
      const lines = leads.map((l, i) => `  ${i + 1}. ${l.name || "N/A"} | Company: ${l.company || "N/A"} | ID: ${l._id || "N/A"}`);
      return `AI generated ${lines.length} leads for '${industry}' in '${location}':\n` + lines.join("\n");
    }
  ),
];
