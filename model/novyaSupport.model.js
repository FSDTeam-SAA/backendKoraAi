import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

export const NvQueue = model("NvQueue", {
  name: { type: String, required: true, unique: true },
  slug: { type: String, unique: true, sparse: true },
  description: String,
  skills: [String],
  rules: [{ field: String, op: { type: String, enum: ["eq", "ne", "in", "contains", "gt", "lt"], default: "eq" }, value: Mixed }],
  members: [oid("User")],
  sla: { firstResponseMin: { type: Number, default: 60 }, resolutionHours: { type: Number, default: 24 } },
  priorityBoost: { type: Number, default: 0 },
  active: { type: Boolean, default: true },
  strategy: { type: String, enum: ["round_robin", "least_busy", "manual"], default: "least_busy" },
});

export const NvSupportConversation = model(
  "NvSupportConversation",
  {
    conv_code: { type: String, unique: true },
    org_id: oid("NvOrganization", { index: true }),
    customerName: String,
    customerEmail: String,
    channel: { type: String, enum: ["portal", "email", "whatsapp", "phone", "chat"], default: "portal" },
    subject: { type: String, required: true },
    category: { type: String, default: "general" },
    status: { type: String, enum: ["open", "waiting_customer", "waiting_internal", "escalated", "resolved", "closed"], default: "open", index: true },
    priority: { type: String, enum: ["low", "medium", "high", "urgent"], default: "medium", index: true },
    queue_id: oid("NvQueue"),
    owner_id: oid("User"),
    messages: [{ from: { type: String, enum: ["customer", "agent", "kora", "internal"] }, authorName: String, text: String, at: { type: Date, default: Date.now } }],
    sla: { firstResponseDueAt: Date, resolutionDueAt: Date, firstRespondedAt: Date, breached: { type: Boolean, default: false } },
    sentiment: { type: String, enum: ["positive", "neutral", "negative"], default: "neutral" },
    koraSummary: String,
    suggestedReply: String,
    tags: [String],
    escalation_id: oid("NvEscalation"),
    ticket_id: oid("SupportTicket"),
    csat: { type: Number, min: 1, max: 5 },
    resolvedAt: Date,
  },
  { indexes: [[{ status: 1, priority: 1, createdAt: -1 }]] }
);

export const NvEscalation = model("NvEscalation", {
  esc_code: { type: String, unique: true },
  title: { type: String, required: true },
  org_id: oid("NvOrganization"),
  conversation_id: oid("NvSupportConversation"),
  state: { type: String, enum: ["escalated", "in_review", "decided", "returned", "closed"], default: "escalated", index: true },
  targetTeam: { type: String, enum: ["finance", "engineering", "security", "sales", "legal", "management"], default: "finance" },
  priority: { type: String, enum: ["low", "medium", "high", "urgent"], default: "high" },
  supportOwner_id: oid("User"),
  targetOwner_id: oid("User"),
  decisionDueAt: Date,
  summary: String,
  evidence: [{ kind: String, label: String, ref: String, verified: { type: Boolean, default: false } }],
  timeline: [{ at: { type: Date, default: Date.now }, text: String, by: String }],
  requestedDecision: { title: String, details: String, amount: Number, kind: String, executor: { kind: String, params: Mixed } },
  decision: { outcome: { type: String, enum: ["approved", "rejected", "needs_info"] }, by: oid("User"), at: Date, note: String },
  approval_id: oid("NvApproval"),
});

export const NvQualityReview = model("NvQualityReview", {
  conversation_id: oid("NvSupportConversation", { required: true, index: true }),
  agent_id: oid("User"),
  reviewer_id: oid("User"),
  scores: { accuracy: Number, tone: Number, resolution: Number, compliance: Number },
  total: Number,
  notes: String,
  flags: [String],
  source: { type: String, enum: ["manual", "kora"], default: "manual" },
  status: { type: String, enum: ["pending", "reviewed", "disputed"], default: "reviewed" },
});

export const NvArticle = model(
  "NvArticle",
  {
    title: { type: String, required: true },
    slug: { type: String, unique: true, sparse: true },
    category: { type: String, default: "general" },
    summary: String,
    body: { type: String, default: "" },
    status: { type: String, enum: ["draft", "in_review", "published", "archived"], default: "draft", index: true },
    tags: [String],
    audience: { type: String, enum: ["organizations", "customers", "internal", "developers", "hr"], default: "organizations" },
    version: { type: Number, default: 1 },
    versions: [{ version: Number, title: String, body: String, at: { type: Date, default: Date.now }, by: oid("User") }],
    views: { type: Number, default: 0 },
    helpfulYes: { type: Number, default: 0 },
    helpfulNo: { type: Number, default: 0 },
    author_id: oid("User"),
    publishedAt: Date,
    aiDrafted: { type: Boolean, default: false },
  },
  { indexes: [[{ title: "text", body: "text", tags: "text" }]] }
);

/** Questions customers asked that the Help Center could not answer (Feedback & Gaps) */
export const NvContentGap = model("NvContentGap", {
  query: { type: String, required: true },
  count: { type: Number, default: 1 },
  status: { type: String, enum: ["open", "drafting", "covered", "ignored"], default: "open", index: true },
  article_id: oid("NvArticle"),
  lastSeenAt: { type: Date, default: Date.now },
  source: { type: String, default: "kora" },
  // Help Center triage (spec 47): New → Triaged → Planned/Rejected → Draft Linked → Resolved
  category: { type: String, default: "" },
  impact: { type: String, enum: ["low", "medium", "high"], default: "medium" },
  triage: { type: String, enum: ["new", "triaged", "planned", "rejected", "draft_linked", "resolved"], default: "new" },
  reason: String,
});

/** Support Team Lead · Partner Portfolio (design p112–p114): a Sales Partner's customers served by a primary supporter. */
export const NvPartnerPortfolio = model("NvPartnerPortfolio", {
  name: { type: String, required: true },
  partner_id: oid("User"),
  partnerName: String,
  partnerRole: { type: String, default: "Growth Partner" },
  lead_id: oid("User", { index: true }),
  primary_id: oid("User", { index: true }),
  secondary_id: oid("User"),
  customers: { type: Number, default: 0 },
  capacity: { type: Number, default: 35 },
  bonusPerCustomer: { type: Number, default: 5 },
  routing: { type: String, default: "Primary supporter first" },
  fallback: { type: String, default: "Support Team Queue" },
  status: { type: String, enum: ["healthy", "near_capacity", "needs_review", "archived"], default: "healthy" },
  history: [{ at: { type: Date, default: Date.now }, text: String, by: String }],
});

/** Goodwill / service recovery / refund exception requested by a Supporter and decided within delegated limits (design p109, p116). */
export const NvCreditRequest = model("NvCreditRequest", {
  code: { type: String, unique: true },
  kind: { type: String, enum: ["goodwill", "service_recovery", "refund_exception"], required: true },
  amount: { type: Number, required: true, min: 0 },
  currency: { type: String, default: "EUR" },
  reason: { type: String, required: true },
  case_id: oid("NvCase"),
  customerName: String,
  requested_by: oid("User", { index: true }),
  status: { type: String, enum: ["pending", "approved", "rejected", "needs_finance"], default: "pending", index: true },
  decided_by: oid("User"),
  decidedAt: Date,
  note: String,
});

/** Read-only diagnostic check run by a Supporter (design p62–p63). Never changes customer state. */
export const NvDiagnosticRun = model("NvDiagnosticRun", {
  code: { type: String, unique: true },
  check: { type: String, required: true },
  target: String,
  case_id: oid("NvCase"),
  owner_id: oid("User", { index: true }),
  status: { type: String, enum: ["passed", "needs_approval", "action_needed", "provider_issue", "waiting_customer", "failed"], default: "passed" },
  result: String,
  findings: [{ label: String, detail: String, severity: { type: String, default: "info" } }],
  metrics: Mixed,
});
