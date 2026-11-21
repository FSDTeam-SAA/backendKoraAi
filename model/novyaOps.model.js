import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

export const NvTask = model(
  "NvTask",
  {
    task_code: { type: String, unique: true },
    title: { type: String, required: true },
    description: String,
    status: { type: String, enum: ["todo", "in_progress", "blocked", "deferred", "done", "cancelled"], default: "todo", index: true },
    private: {type:Boolean,default:false},
    completionEvidence: String,
    history: [{status:String,reason:String,dueDate:Date,by:oid('User'),at:Date}],
    priority: { type: String, enum: ["low", "medium", "high", "urgent"], default: "medium" },
    assignee_id: oid("User", { index: true }),
    assignedBy: oid("User"),
    dueDate: Date,
    labels: [String],
    subtasks: [{ title: String, done: { type: Boolean, default: false } }],
    links: [{ type: { type: String }, ref: String, label: String }],
    org_id: oid("NvOrganization"),
    source: { type: String, enum: ["manual", "kora", "workflow", "approval"], default: "manual" },
    comments: [{ author_id: oid("User"), authorName: String, text: String, at: { type: Date, default: Date.now } }],
    completedAt: Date,
  }
);

export const NvApproval = model(
  "NvApproval",
  {
    apr_code: { type: String, unique: true },
    type: { type: String, enum: ["plan_change", "account_action", "billing_refund", "access_request", "data_request", "trial_extension", "payout", "kora_action", "workflow", "other"], default: "other", index: true },
    title: { type: String, required: true },
    description: String,
    entityType: String,
    entity_id: { type: Schema.Types.ObjectId, default: null },
    entityName: String,
    org_id: oid("NvOrganization"),
    requestedBy_id: oid("User"),
    requesterName: String,
    source: { type: String, enum: ["user", "kora", "workflow", "system"], default: "user" },
    priority: { type: String, enum: ["low", "medium", "high"], default: "medium", index: true },
    status: { type: String, enum: ["pending", "approved", "rejected", "executed", "failed", "cancelled"], default: "pending", index: true },
    dueAt: Date,
    risk: { level: { type: String, enum: ["low", "medium", "high"], default: "low" }, notes: [String] },
    /** what runs when approved — see services/executors.js */
    executor: { kind: String, params: { type: Mixed, default: {} } },
    action_id: oid("NvAction"),
    run_id: oid("NvWorkflowRun"),
    decision: { by: oid("User"), at: Date, note: String },
    execution: { status: String, result: Mixed, error: String, at: Date },
  },
  { indexes: [[{ status: 1, createdAt: -1 }]] }
);

export const NvWorkflowTemplate = model("NvWorkflowTemplate", {
  key: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  category: { type: String, enum: ["organization", "customer", "sales", "territory", "system", "support", "finance", "team"], default: "organization" },
  description: String,
  icon: String,
  popular: { type: Boolean, default: false },
  requiresApproval: { type: Boolean, default: false },
  executor: { type: String, required: true },
  steps: [{ key: String, title: String }],
  fields: [{ name: String, label: String, type: { type: String, default: "text" }, required: { type: Boolean, default: false }, options: [String], default: Mixed }],
  active: { type: Boolean, default: true },
});

export const NvWorkflowRun = model("NvWorkflowRun", {
  org_id: oid('NvOrganization', { index: true }),
  location_id: String,
  run_code: { type: String, unique: true },
  template_key: { type: String, required: true, index: true },
  name: String,
  status: { type: String, enum: ["draft", "review", "awaiting_approval", "running", "completed", "failed", "cancelled"], default: "draft", index: true },
  currentStep: { type: Number, default: 1 },
  input: { type: Mixed, default: {} },
  impact: { type: Mixed, default: {} },
  note: String,
  initiatedBy: oid("User"),
  approval_id: oid("NvApproval"),
  result: Mixed,
  error: String,
  completedAt: Date,
});
