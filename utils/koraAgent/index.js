// Kora tool-calling agent — Node port of the Python KoraAI service
// (KoraAI/agent.py + main.py). Runs inside this backend; no separate server.
import KoraAgentConversation from "../../model/koraAgentConversation.model.js";
import { makeApi } from "./apiClient.js";
import { buildSystemPrompt } from "./prompts.js";
import { makeBookingTools, notifyStaff } from "./tools/booking.js";
import { makeEmployeeTools } from "./tools/employee_dashboard.js";
import { makeLeaveTools } from "./tools/leave.js";
import { makeSummaryTools } from "./tools/summary.js";
import { makeEmployeeManagementTools } from "./tools/employees.js";
import { makeAccountingTools } from "./tools/accounting.js";
import { makeCustomerTools } from "./tools/customers.js";
import { makeLeadTools } from "./tools/leads.js";
import { makeTeamTools } from "./tools/team.js";
import { makePartnerTools } from "./tools/partner.js";
import { makeSupportAssistantTools } from "./tools/support_assistant.js";
import { makeAdminTools } from "./tools/admin.js";
import { isScopedStaff } from "../staffIdentity.js";

const MAX_TOOL_ROUNDS = 8;
const HISTORY_LIMIT = 40; // stored user/assistant turns
const MODEL = () => process.env.KORA_AGENT_MODEL || "gpt-4o";

/** Backend role → agent role (Python extract_role, plus the real backend names). */
export const agentRole = (role) => {
  if (["admin", "system_admin", "systemAdmin", "super_admin", "superAdmin"].includes(role)) return "admin";
  if (["owner", "business_owner", "businessOwner"].includes(role)) return "owner";
  if (["partner", "sale_partner", "sales_partner", "salesPartner", "pro_partner", "proPartner"].includes(role)) return "partner";
  if (role === "employee") return "employee";
  return "user";
};

const ROLE_LABEL = { admin: "ADMIN", owner: "OWNER", partner: "PARTNER", employee: "EMPLOYEE", user: "USER" };

// Tools whose backend endpoints are admin-only (verified against live routes) —
// offering them to other roles only produces 403s, so they're withheld.
const ADMIN_ONLY = new Set([
  "get_top_performers", "get_conversion_trends", "get_sales_funnel", "get_territory_performance",
  "get_partner_performance_table", "get_pending_approvals", "get_approval_stats", "approve_item",
  "reject_item", "bulk_approve",
]);
const withoutAdminOnly = (tools) => tools.filter((t) => !ADMIN_ONLY.has(t.name));

export const buildTools = (role, context, api) => {
  const ctx = { api, role };
  if (context === "support") return makeSupportAssistantTools(ctx);
  const summary = makeSummaryTools(ctx);
  switch (role) {
    case "owner":
      return withoutAdminOnly([
        ...makeBookingTools(ctx), ...summary, ...makeEmployeeManagementTools(ctx), ...makeAccountingTools(ctx),
        // Lead tools are not given to owners: /leads is restricted to sale_partner/admin (legacySales).
        ...makeCustomerTools(ctx), ...makeTeamTools(ctx), notifyStaff,
      ]);
    case "admin":
      return [...makeAdminTools(ctx), ...summary, notifyStaff];
    case "partner":
      // Python only gave partners partner.py tools, while its prompt promised leads too.
      // (Customer tools are not added: /customers needs an organization, which partners don't have.)
      return withoutAdminOnly([...makePartnerTools(ctx), ...makeLeadTools(ctx), ...summary, notifyStaff]);
    case "employee":
      return [...makeBookingTools(ctx), ...makeEmployeeTools(ctx), ...makeLeaveTools(ctx), ...summary, notifyStaff];
    default:
      return [...makeBookingTools(ctx), ...summary, notifyStaff];
  }
};

// De-duplicate by name (later wins) — OpenAI rejects duplicate function names.
const uniqueTools = (tools) => [...new Map(tools.map((t) => [t.name, t])).values()];

async function callOpenAI(messages, tools) {
  const key = process.env.OPENAI_API_KEY;
  if (!key) {
    const err = new Error("Kora AI is not configured (OPENAI_API_KEY missing on the backend).");
    err.statusCode = 503;
    throw err;
  }
  const res = await fetch(`${(process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/$/, "")}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL(),
      temperature: 0,
      messages,
      ...(tools.length && {
        tools: tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.parameters } })),
      }),
    }),
    signal: AbortSignal.timeout(90000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Full provider detail stays in the server log only — it can echo parts of the API key.
    console.error(`[KORA AGENT] OpenAI ${res.status}: ${body?.error?.message || "request failed"}`);
    const err = new Error(
      res.status === 401 ? "Kora AI is misconfigured (the AI provider rejected the API key)."
      : res.status === 429 ? "Kora AI is busy or out of quota right now. Please try again shortly."
      : "Kora AI could not complete this request right now. Please retry."
    );
    err.statusCode = res.status === 429 ? 503 : 502;
    throw err;
  }
  return body.choices?.[0]?.message || { role: "assistant", content: "" };
}

/**
 * Run one chat turn.
 * @param {{ user: object, token: string, message: string, context?: "main"|"support" }} opts
 * @returns {Promise<{ reply: string, role: string, toolsUsed: string[] }>}
 */
export async function runKoraAgent({ user, token, message, context = "main" }) {
  // Role-scoped staff accounts carry User.role "admin" but must not get the admin persona/tools.
  const role = (await isScopedStaff(user)) ? "user" : agentRole(user.role);
  const api = makeApi(token);
  const tools = uniqueTools(buildTools(role, context, api));
  const byName = new Map(tools.map((t) => [t.name, t]));

  const convo =
    (await KoraAgentConversation.findOne({ user_id: user._id, context })) ||
    new KoraAgentConversation({ user_id: user._id, context, messages: [] });

  const messages = [
    { role: "system", content: buildSystemPrompt(role, context) },
    ...convo.messages.map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: `[ROLE: ${ROLE_LABEL[role]}]\n${message}` },
  ];

  const toolsUsed = [];
  let response = await callOpenAI(messages, tools);
  for (let round = 0; response.tool_calls?.length && round < MAX_TOOL_ROUNDS; round++) {
    messages.push(response);
    for (const call of response.tool_calls) {
      const tool = byName.get(call.function?.name);
      let result;
      if (!tool) result = `Tool '${call.function?.name}' not found.`;
      else {
        try {
          const args = call.function.arguments ? JSON.parse(call.function.arguments) : {};
          result = await tool.run(args);
          toolsUsed.push(tool.name);
        } catch (e) {
          result = `Tool error: ${e.message}`;
        }
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: String(result ?? "") });
    }
    response = await callOpenAI(messages, tools);
  }

  const reply = (response.content || "").trim() || "Sorry, I couldn't complete that request. Please try again.";

  convo.messages.push({ role: "user", content: message }, { role: "assistant", content: reply });
  if (convo.messages.length > HISTORY_LIMIT) convo.messages = convo.messages.slice(-HISTORY_LIMIT);
  await convo.save();

  return { reply, role, toolsUsed };
}

export async function getKoraAgentHistory(userId, context = "main") {
  const convo = await KoraAgentConversation.findOne({ user_id: userId, context }).lean();
  return convo?.messages || [];
}

export async function clearKoraAgentHistory(userId, context) {
  const filter = { user_id: userId, ...(context && { context }) };
  const { deletedCount } = await KoraAgentConversation.deleteMany(filter);
  return deletedCount;
}
