// Port of KoraAI/tools/support_assistant.py
// Support page assistant tools — scoped to support, billing and system tasks.
import { defineTool, fmtDate, asObj } from "../toolkit.js";

const ERROR_MAP = {
  401:
    "Error 401 — Unauthorized / Session Expired\n\nYour login session has expired.\n" +
    "Fix: Log out and log back in to get a fresh token.\nIf it keeps happening, check your device clock is synced.",
  403:
    "Error 403 — Access Denied\n\nYour account role doesn't have permission for that action.\n" +
    "Fix: Contact your administrator to check your role permissions.\nIf you believe this is wrong, open a support ticket.",
  404:
    "Error 404 — Not Found\n\nThe resource you requested doesn't exist or was deleted.\n" +
    "Fix: Refresh the page. If it still shows, the item may have been removed.\nCheck with your admin if you expected this item to exist.",
  409:
    "Error 409 — Conflict\n\nA duplicate record conflict occurred (e.g. email already exists).\n" +
    "Fix: Check if you're trying to create something that already exists.\nUse a different email or unique identifier.",
  422:
    "Error 422 — Validation Error\n\nThe data you submitted has invalid format or missing required fields.\n" +
    "Fix: Check all required fields are filled in correctly.\nLook for highlighted fields in the form.",
  429:
    "Error 429 — Too Many Requests\n\nYou've sent too many requests in a short time.\n" +
    "Fix: Wait 1–2 minutes before trying again.\nIf this is frequent, contact support — your limit may need adjusting.",
  500:
    "Error 500 — Internal Server Error\n\nSomething went wrong on the KoraAI server.\nFix:\n" +
    "  1. Wait 2–3 minutes and try again.\n  2. If it persists, open a support ticket with:\n" +
    "     • The exact action you were trying to do\n     • The time it happened\n     • Your account email",
  502:
    "Error 502 — Bad Gateway\n\nThe server is temporarily unavailable or restarting.\n" +
    "Fix: Wait 3–5 minutes and refresh. This usually resolves on its own.",
  503:
    "Error 503 — Service Unavailable\n\nKoraAI is undergoing maintenance or is temporarily down.\n" +
    "Fix: Check the system status page. Try again in 5–10 minutes.",
  TOKEN_EXPIRED:
    "Error: TOKEN_EXPIRED\n\nYour authentication token has expired.\n" +
    "Fix: Log out and log back in to get a new token.\nTokens expire every 24 hours for security.",
  SYNC_FAILED:
    "Error: SYNC_FAILED\n\nA calendar or data sync operation failed.\nFix:\n" +
    "  1. Go to Settings → Integrations.\n  2. Disconnect and reconnect the affected integration.\n" +
    "  3. Try 'Sync Now' again.\n  4. If it still fails, open a support ticket.",
  INVALID_TOKEN:
    "Error: INVALID_TOKEN\n\nYour session token is corrupted or invalid.\n" +
    "Fix: Clear your browser cookies, log out, and log back in.",
};

// `category` kept for display; `type` is what the backend's SupportTicket model stores.
const TICKET_CONFIG = {
  calendar_sync: { subject: "Calendar Sync Issue", category: "technical", type: "integration", priority: "medium" },
  login: { subject: "Login / Access Issue", category: "account", type: "account_access", priority: "high" },
  billing: { subject: "Billing / Subscription Issue", category: "billing", type: "billing", priority: "high" },
  error_code: { subject: "Error Code Report", category: "technical", type: "technical_issue", priority: "medium" },
  feature_request: { subject: "Feature Request", category: "general", type: "other", priority: "low" },
  account_access: { subject: "Account Access Restoration", category: "account", type: "account_access", priority: "urgent" },
  general: { subject: "General Support Request", category: "general", type: "other", priority: "medium" },
};

export const makeSupportAssistantTools = ({ api, role }) => [
  // ── Calendar Issues ────────────────────────────────────
  defineTool(
    "fix_calendar_sync_issues",
    `Help fix calendar sync issues — provides step-by-step troubleshooting and attempts to trigger a re-sync.
No input needed. Use for 'calendar not syncing', 'fix calendar sync', 'calendar sync issues', 'appointments not showing'.`,
    {},
    async () => {
      const res = await api.get("/calendar/insights");
      let steps =
        "Calendar Sync Troubleshooting:\n\n" +
        "Step 1 — Verify connection:\n  Go to Settings → Integrations → Google Calendar.\n" +
        "  Check if Google Calendar shows 'Connected'.\n\n" +
        "Step 2 — Re-authenticate:\n  If disconnected, click 'Connect Google Calendar' and\n" +
        "  sign in with your Google account again.\n\n" +
        "Step 3 — Force re-sync:\n  After reconnecting, click 'Sync Now' in Settings → Calendar.\n\n" +
        "Step 4 — Check time zone:\n  Go to Settings → General → Time Zone.\n" +
        "  Make sure it matches your Google Calendar time zone.\n\n" +
        "Step 5 — Wait up to 5 minutes:\n  After syncing, events may take a few minutes to appear.\n\n";
      if (!res.error) {
        steps += "✅ Your calendar connection appears active.\nIf events are still missing, try Step 3 (Force re-sync).";
      } else {
        steps +=
          "⚠️ Could not verify calendar status.\nPlease follow Steps 1–3 above.\n" +
          "If the problem persists, open a support ticket and I'll escalate it.";
      }
      return steps;
    }
  ),

  defineTool(
    "reset_calendar_access",
    `Guide the partner through resetting Google Calendar access/permissions.
No input needed. Use for 'reset calendar access', 'calendar permissions', 'revoke calendar access', 'reconnect calendar'.`,
    {},
    () =>
      "Reset Calendar Access — Steps:\n\n" +
      "1. Remove KoraAI from Google:\n   • Go to myaccount.google.com → Security → Third-party apps.\n" +
      "   • Find 'KoraAI' and click 'Remove Access'.\n\n" +
      "2. Remove in KoraAI:\n   • Go to KoraAI Settings → Integrations → Google Calendar.\n   • Click 'Disconnect'.\n\n" +
      "3. Reconnect:\n   • In Settings → Integrations, click 'Connect Google Calendar'.\n" +
      "   • Sign in and grant the requested permissions.\n\n" +
      "4. Sync:\n   • After reconnecting, click 'Sync Now'.\n\n" +
      "If you still have issues after these steps, reply 'open a support ticket'\n" +
      "and I will create one for you with high priority."
  ),

  // ── Login Issues ───────────────────────────────────────
  defineTool(
    "fix_login_issues",
    `Help diagnose and fix login issues — password reset guidance, account status check, or escalate via support ticket.
Input: issue_description — optional details about the login problem.
Use for 'can't log in', 'login not working', 'forgot password', 'account locked', 'fix login issues', '2FA problem'.`,
    { issue_description: { default: "" } },
    ({ issue_description }) => {
      const desc = String(issue_description || "").toLowerCase();
      const has = (...ks) => ks.some((k) => desc.includes(k));

      if (has("password", "forgot", "reset"))
        return (
          "Password Reset Help:\n\n1. Go to the KoraAI login page.\n2. Click 'Forgot Password'.\n" +
          "3. Enter your registered email address.\n4. Check your inbox for the OTP (check spam if not received).\n" +
          "5. Enter the OTP and set a new password.\n\nPassword requirements:\n  • At least 8 characters\n" +
          "  • Mix of letters and numbers recommended\n\nIf you don't receive the email within 2 minutes, reply\n" +
          "'open a support ticket' and I'll escalate it."
        );
      if (has("2fa", "two factor", "authenticator", "otp"))
        return (
          "2FA / OTP Issue Help:\n\n1. Make sure your device time is synced correctly (NTP sync).\n" +
          "2. If using an authenticator app, check the code hasn't expired.\n" +
          "3. Try requesting a new OTP — they expire after 10 minutes.\n4. If you've lost access to your authenticator:\n" +
          "   → Open a support ticket with subject 'Emergency 2FA Reset'\n   → Our team will verify your identity and reset it.\n\n" +
          "Reply 'open a support ticket' and I'll create one now."
        );
      if (has("suspended", "locked", "blocked", "banned"))
        return (
          "Account Access Issue:\n\nYour account may be suspended or under review.\n\nSteps:\n" +
          "1. Check your email for a suspension notice from KoraAI.\n" +
          "2. If you believe this is an error, reply 'open a support ticket'\n" +
          "   and I'll create an urgent access-restoration ticket for you.\n\n" +
          "Our team typically responds to access issues within 2 hours."
        );
      return (
        "Login Troubleshooting Guide:\n\nCommon fixes:\n  ✓ Clear your browser cache and cookies, then try again.\n" +
        "  ✓ Try an incognito / private browser window.\n  ✓ Make sure Caps Lock is off.\n" +
        "  ✓ Check you're using the correct email address.\n  ✓ Try a different browser or device.\n\n" +
        "If password issue   → reply 'forgot password'\nIf 2FA issue        → reply '2FA problem'\n" +
        "If account locked   → reply 'account locked'\nIf nothing works    → reply 'open a support ticket'\n\n" +
        (issue_description ? "Issue reported: " + issue_description : "")
      );
    }
  ),

  // ── Billing Status ─────────────────────────────────────
  defineTool(
    "check_billing_status",
    `Check current subscription and billing status — plan name, renewal date, payment status.
No input needed. Use for 'check billing', 'billing status', 'subscription info', 'what plan am I on', 'when does my plan renew'.`,
    {},
    async () => {
      // Backend: GET /subscription/me is business_owner only.
      const res = await api.get("/subscription/me");
      if (res.error)
        return (
          `Could not fetch billing status: ${res.error}\n` +
          "Please check Settings → Billing in your dashboard,\nor open a support ticket if you need help."
        );
      // fixed: response is { data: { subscription: { plan_id, status, ... }, usage } } (python read data.plan)
      const wrapper = asObj(res);
      const data = wrapper.subscription || wrapper;
      const plan = data.plan_id || data.plan || {};
      const planName = plan && typeof plan === "object" ? plan.name || "N/A" : String(plan);
      const status = String(data.status || "N/A").toUpperCase();
      const renews = fmtDate(data.currentPeriodEnd || data.renewalDate);
      const cancel = Boolean(data.cancelAtPeriodEnd) || status === "CANCEL_AT_PERIOD_END";

      let warning = "";
      if (["PAST_DUE", "UNPAID"].includes(status)) {
        warning =
          "\n⚠️  ACTION REQUIRED: Your payment is overdue.\n" +
          "Update your payment method in Settings → Billing → Payment Methods.";
      } else if (cancel) {
        warning =
          `\n⚠️  Your plan is set to cancel on ${renews}.\n` +
          "Reply 'I want to keep my subscription' and I'll guide you through reactivating.";
      }
      return (
        `Billing Status:\n  Plan      : ${planName}\n  Status    : ${status}\n  Renews On : ${renews}\n` +
        `  Auto-Renew: ${cancel ? "OFF — will cancel" : "ON"}` +
        warning
      );
    }
  ),

  // ── System Status ──────────────────────────────────────
  defineTool(
    "check_system_status",
    `Check if KoraAI systems are operational — API health, recent activity.
No input needed. Use for 'system status', 'is KoraAI down', 'check system status', 'are there any outages', 'service status'.`,
    {},
    async () => {
      // Admin activity as a proxy health check (same as Python).
      const res = await api.get("/admin/activity");
      if (!res.error)
        return (
          "System Status: ✅ All systems operational\n\nKoraAI services are responding normally.\n\n" +
          "For real-time status updates:\n  → View the status page linked in your dashboard footer.\n\n" +
          "Recent activity data confirmed — backend is healthy."
        );
      const err = String(res.error);
      // Any HTTP 4xx means the server answered — it's up, this role just can't read admin data.
      if (/HTTP 4\d\d/.test(err) || /forbidden|access/i.test(err))
        return (
          "System Status: ✅ All systems operational\n\nKoraAI backend is responding normally.\n" +
          "(Note: Admin activity log requires admin access.)\n\n" +
          "For real-time status:\n  → Check the status page in your dashboard footer."
        );
      return (
        "System Status: ⚠️ Could not verify\n\nWe couldn't get a status response from the server.\n" +
        "This could be:\n  • A temporary network issue on your end\n  • A brief server maintenance window\n\n" +
        "Please try again in 2–3 minutes.\nIf the issue persists, open a support ticket and I'll investigate."
      );
    }
  ),

  // ── Common Error Codes ─────────────────────────────────
  defineTool(
    "handle_error_code",
    `Explain a KoraAI error code and provide the fix.
Input: error_code — the error code or HTTP status e.g. '401', '403', '404', '429', '500', 'SYNC_FAILED', 'TOKEN_EXPIRED'.
Use for 'what does error X mean', 'getting error code X', 'handle error', 'error 401', 'error 500'.`,
    { error_code: { required: true } },
    ({ error_code }) => {
      const code = String(error_code ?? "").trim().toUpperCase();
      if (Object.prototype.hasOwnProperty.call(ERROR_MAP, code)) return ERROR_MAP[code];
      return (
        `Error Code: ${error_code}\n\nI don't have a specific fix for this error code in my database.\n\n` +
        "What to do:\n  1. Note the exact action you were doing when it occurred.\n" +
        "  2. Take a screenshot of the error if possible.\n" +
        "  3. Reply 'open a support ticket' and I'll create one with\n" +
        "     all the details so our team can investigate."
      );
    }
  ),

  // ── Escalation — Smart Ticket Creation ─────────────────
  defineTool(
    "open_support_ticket_for_issue",
    `Create a support ticket for a specific issue type automatically.
Inputs: issue_type — 'calendar_sync', 'login', 'billing', 'error_code', 'feature_request', 'account_access', 'general';
details — any extra context (optional).
Use for 'open a support ticket', 'contact support', 'create ticket', 'I need help', 'escalate this'.`,
    {
      issue_type: {
        required: true,
        enum: ["calendar_sync", "login", "billing", "error_code", "feature_request", "account_access", "general"],
      },
      details: { default: "" },
    },
    async ({ issue_type, details }) => {
      const cfg = TICKET_CONFIG[String(issue_type || "").toLowerCase()] || TICKET_CONFIG.general;
      const description = details || `Issue type: ${issue_type}. No additional details provided.`;
      // fixed: python sent `category` — controller reads `type` (enum: technical_issue, account_access, billing, data_reports, integration, other)
      const res = await api.post("/support", {
        subject: cfg.subject,
        description,
        type: cfg.type,
        priority: cfg.priority,
      });
      if (res.error)
        return `Failed to create ticket: ${res.error}\nPlease try opening the ticket directly from the Support page.`;
      const data = asObj(res);
      return (
        `Support ticket opened!\n  Subject  : ${cfg.subject}\n  Priority : ${cfg.priority.toUpperCase()}\n` +
        `  Category : ${cfg.category}\n  ID       : ${data._id || "N/A"}\n\n` +
        "Our support team will respond shortly.\nYou can track this ticket in Support → My Requests."
      );
    }
  ),
];
