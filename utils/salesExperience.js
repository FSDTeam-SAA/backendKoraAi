import AppError from "../errors/AppError.js";
export const salesStages = [
  "new",
  "assigned",
  "contacted",
  "qualified",
  "discovery",
  "offer",
  "negotiation",
  "won",
  "lost",
  "disqualified",
];
export const canonicalStage = (s) => (s === "proposal" ? "offer" : s);
export function validateStage(from, to, body = {}) {
  const current = canonicalStage(from),
    next = canonicalStage(to);
  if (!salesStages.includes(next))
    throw new AppError(400, "Unknown Lead stage");
  if (
    ["won", "lost", "disqualified"].includes(current) &&
    next !== current &&
    !body.reason?.trim()
  )
    throw new AppError(409, "Reopening a closed Lead requires a reason");
  if (["lost", "disqualified"].includes(next) && !body.reason?.trim())
    throw new AppError(400, "Record a reason for this outcome");
  if (next === "won")
    throw new AppError(409, "Use Organization conversion to mark a Lead won");
  return next;
}
export const escaped = (s) =>
  String(s || "")
    .slice(0, 150)
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export function pick(body, fields) {
  return Object.fromEntries(
    fields.filter((k) => body[k] !== undefined).map((k) => [k, body[k]]),
  );
}
export function text(value, name = "Title", max = 10000) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new AppError(400, `${name} is required (maximum ${max} characters)`);
  return value.trim();
}
export function validDate(value) {
  if (value && !Number.isFinite(new Date(value).getTime()))
    throw new AppError(400, "Invalid date");
  return value;
}
export function assertRevision(actual, expected) {
  if (expected === undefined || Number(actual) !== Number(expected))
    throw new AppError(409, "This record changed. Refresh before saving.");
}
export const workflowTemplates = [
  {
    key: "qualify_lead",
    name: "Qualify lead",
    category: "Sales",
    description: "Capture fit, need and the next commercial step.",
    fields: ["lead_id", "notes", "nextStep"],
  },
  {
    key: "follow_up",
    name: "Plan next contact",
    category: "Leads & Customers",
    description: "Create an accountable follow-up linked to a Lead.",
    fields: ["lead_id", "title", "dueDate"],
  },
  {
    key: "prepare_offer",
    name: "Prepare customer offer",
    category: "Sales",
    description: "Prepare a versioned offer for commercial review.",
    fields: ["lead_id", "title", "amount"],
  },
  {
    key: "meeting_note",
    name: "Record meeting outcome",
    category: "Team & Planning",
    description: "Save an outcome to the originating Lead.",
    fields: ["lead_id", "notes"],
  },
  {
    key: "support_request",
    name: "Escalate to Support",
    category: "Leads & Customers",
    description: "Create a contextual support handoff.",
    fields: ["title", "description"],
  },
  {
    key: "commission_review",
    name: "Request commission review",
    category: "Commissions & Partner Costs",
    description: "Ask for a review with the source reference.",
    fields: ["title", "reference", "description"],
  },
];
