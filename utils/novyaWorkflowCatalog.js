// Built-in workflows are available on a fresh installation without a database seed.
// A persisted template with the same key overrides the built-in definition.
const org = { name: "org_id", label: "Organization", type: "text", required: true };
const reason = { name: "reason", label: "Reason", type: "textarea", required: true };
const definition = (key, name, category, description, executor, fields, requiresApproval = true) => ({ key, name, category, description, executor, fields, requiresApproval, active: true, steps: [{ key: "details", title: "Details" }, { key: "review", title: "Review impact" }, { key: "confirm", title: "Confirm" }] });
const request = (key, name, category, description) => definition(key, name, category, description, "create_operational_request", [{ name: "requestTitle", label: "Request title", type: "text", required: true, default: name }, reason, { name: "assignee_id", label: "Responsible staff account ID", type: "text", required: true }, { name: "dueDate", label: "Due date", type: "datetime-local" }]);
export const workflowCatalog = [
  request("onboard_organization", "Onboard organization", "organization", "Create a tracked account, plan and environment onboarding request."),
  // Hidden: plan changes must go through the Stripe-backed billing flow; the metadata executor always refuses.
  { ...definition("change_plan", "Change organization plan", "organization", "Review subscription and pricing impact before changing a plan.", "change_plan", [org, { name: "plan_slug", label: "Plan slug", required: true }, { name: "billing_cycle", label: "Billing cycle", type: "select", options: ["monthly", "annual"], default: "monthly" }, reason]), active: false },
  definition("suspend_organization", "Suspend organization", "organization", "Review access, sessions and automation impact before suspension.", "suspend_organization", [org, reason, { name: "blockDashboard", label: "Block dashboard access", type: "boolean", default: true }, { name: "pauseAutomations", label: "Pause automations", type: "boolean", default: true }, { name: "keepInbound", label: "Keep inbound conversations active", type: "boolean", default: false }]),
  definition("reactivate_organization", "Reactivate organization", "organization", "Restore organization access after independent review.", "reactivate_organization", [org, reason]),
  definition("approve_refund", "Issue refund", "finance", "Review an existing refund record and record its approved release.", "approve_refund", [{ name: "refund_id", label: "Refund record ID", required: true }, reason]),
  request("correct_invoice", "Correct invoice", "finance", "Create a reviewed invoice correction task for the finance owner."),
  request("recover_payment", "Recover failed payment", "finance", "Start a tracked payment recovery procedure."),
  request("activate_partner", "Activate sales partner", "sales", "Request partner activation and commission setup."),
  definition("assign_territory", "Assign territory", "sales", "Review territory ownership and assign a sales partner.", "assign_territory", [{ name: "territory_id", label: "Territory ID", required: true }, { name: "partner_id", label: "Sales partner account ID", required: true }, reason]),
  request("enterprise_handover", "Enterprise handover", "sales", "Track qualified lead handover and onboarding responsibility."),
  request("escalate_support", "Escalate support case", "support", "Create a governed escalation task with an accountable owner."),
  request("support_session", "Start support session", "support", "Request a scoped, time-limited support session. Access is granted separately."),
  definition("unlock_account", "Restore customer access", "support", "Review and restore a blocked user account.", "unlock_account", [{ name: "user_id", label: "User account ID", required: true }, reason]),
  request("incident_response", "Start incident response", "system", "Coordinate mitigation, ownership and communication as a tracked request."),
  request("provider_failover", "Provider failover", "system", "Request an approved provider switch; the assigned operator performs the external change."),
  request("disable_feature", "Disable feature temporarily", "system", "Review affected modules and assign a temporary feature restriction task."),
  request("member_lifecycle", "Onboard or offboard member", "team", "Track the employee lifecycle and access review."),
  request("change_access", "Change role & access", "team", "Request a separately approved role or permission change."),
  request("rotate_keys", "Rotate security keys", "team", "Create a rotation task; credentials are handled by the responsible operator."),
];
export const builtInWorkflow = key => workflowCatalog.find(t => t.key === key && t.active);
