import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

export const NvFolder = model("NvFolder", {
  archivedAt: Date,
  name: { type: String, required: true, trim: true },
  description: { type: String, default: "" },
  color: { type: String, default: "" },
  owner_id: oid("User", { index: true }),
  pinned: { type: Boolean, default: false },
});

const messageSchema = new Schema(
  {
    role: { type: String, enum: ["user", "kora", "system"], required: true },
    content: { type: String, required: true },
    sources: { type: Number, default: 0 },
    meta: Mixed,
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

export const NvConversation = model(
  "NvConversation",
  {
    conv_code: { type: String, unique: true, sparse: true },
    title: { type: String, default: "New chat" },
    kind: { type: String, enum: ["chat", "investigation", "action"], default: "chat" },
    status: { type: String, enum: ["active", "working", "ready_for_action", "completed", "archived"], default: "active" },
    owner_id: oid("User", { index: true }),
    folder_id: oid("NvFolder", { index: true }),
    investigation_id: oid("NvInvestigation"),
    action_id: oid("NvAction"),
    messages: [messageSchema],
    connectedSources: [String],
    sharedWith: [oid("User")],
    pinned: { type: Boolean, default: false },
    lastMessageAt: { type: Date, default: Date.now },
  },
  { indexes: [[{ owner_id: 1, lastMessageAt: -1 }]] }
);

export const NvInvestigation = model("NvInvestigation", {
  inv_code: { type: String, unique: true },
  title: { type: String, required: true },
  subjectType: { type: String, enum: ["organization", "system", "finance", "team", "support", "other"], default: "organization" },
  subject_id: { type: Schema.Types.ObjectId, default: null },
  subjectName: { type: String, default: "" },
  status: { type: String, enum: ["active", "watching", "completed", "archived"], default: "active" },
  summary: { type: String, default: "" },
  findings: [{ label: String, detail: String, severity: { type: String, enum: ["info", "warning", "critical"], default: "info" } }],
  hypotheses: [{ text: String, confidence: Number, status: { type: String, default: "open" } }],
  timeline: [{ at: { type: Date, default: Date.now }, text: String, by: String }],
  recommendedSteps: [String],
  sourcesVerified: { type: Number, default: 0 },
  sourcesTotal: { type: Number, default: 0 },
  conversation_id: oid("NvConversation"),
  case_id: oid("NvCase"),
  owner_id: oid("User", { index: true }),
  watchers: [oid("User")],
});

export const NvCase = model("NvCase", {
  org_id:oid('NvOrganization'),
  user_id:oid('User'),
  conversation_ids:[oid('NvSupportConversation')],
  priority:{type:String,enum:['low','medium','high','urgent'],default:'medium'},
  waitingReason:String,
  nextActionAt:Date,
  sla:{firstResponseDueAt:Date,resolutionDueAt:Date,pausedAt:Date,breached:{type:Boolean,default:false}},
  resolution:{code:String,summary:String,evidence:[String],communicatedAt:Date},
  incident_id:oid('NvIncident'),
  case_code: { type: String, unique: true },
  title: { type: String, required: true },
  status: { type: String, enum: ["open", "new", "triaged", "assigned", "in_progress", "waiting", "monitoring", "resolved", "closed", "reopened"], default: "new" },
  investigation_id: oid("NvInvestigation"),
  subjectName: String,
  summary: String,
  evidence: [{ label: String, ref: String, kind: String }],
  actions: [oid("NvAction")],
  owner_id: oid("User"),
  closedAt: Date,
});

export const NvAction = model("NvAction", {
  action_code: { type: String, unique: true },
  title: { type: String, required: true },
  description: { type: String, default: "" },
  subjectType: { type: String, default: "organization" },
  subject_id: { type: Schema.Types.ObjectId, default: null },
  subjectName: { type: String, default: "" },
  steps: [String],
  /** executor registry key — see services/executors.js */
  executor: { kind: { type: String, default: "" }, params: { type: Mixed, default: {} } },
  impact: { type: Mixed, default: {} },
  reversible: { type: Boolean, default: false },
  autoReviewHours: { type: Number, default: 0 },
  executionLevel: { type: String, enum: ["auto", "approval_required"], default: "approval_required" },
  status: { type: String, enum: ["draft", "pending_approval", "approved", "executed", "rejected", "failed", "reverted"], default: "draft" },
  approval_id: oid("NvApproval"),
  requestedBy: { type: String, enum: ["kora", "user"], default: "kora" },
  requested_by_id: oid("User"),
  conversation_id: oid("NvConversation"),
  investigation_id: oid("NvInvestigation"),
  result: Mixed,
  executedAt: Date,
  revertAt: Date,
  connectedSources: [String],
});

export const NvKnowledge = model(
  "NvKnowledge",
  {
    domain: { type: String, enum: ["organizations", "systems", "finance", "governance", "people", "operations", "product", "risk"], required: true, index: true },
    title: { type: String, required: true },
    content: { type: String, default: "" },
    entities: [String],
    tags: [String],
    topic: { type: String, default: "" },
    source_id: oid("NvKnowledgeSource"),
    sourceType: { type: String, enum: ["manual", "import", "sync", "suggestion"], default: "manual" },
    status: { type: String, enum: ["live", "suggested", "rejected", "archived"], default: "live" },
    confidence: { type: Number, default: 1 },
    addedBy: oid("User"),
    reviewedBy: oid("User"),
  },
  { indexes: [[{ title: "text", content: "text", tags: "text" }]] }
);

export const NvKnowledgeSource = model("NvKnowledgeSource", {
  name: { type: String, required: true },
  type: { type: String, enum: ["file", "stripe", "monitoring", "crm", "support", "billing", "team", "website", "other"], default: "file" },
  sourceUrl: { type: String, default: "" },
  domain: { type: String, default: "organizations" },
  status: { type: String, enum: ["synced", "processing", "pending", "failed"], default: "pending" },
  file: { url: String, mime: String, sizeBytes: Number },
  itemCount: { type: Number, default: 0 },
  lastSyncAt: Date,
  error: String,
  addedBy: oid("User"),
});
