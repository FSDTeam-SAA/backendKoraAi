import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

export const NvService = model("NvService", {
  owner_ids:[oid('User')],
  name: { type: String, required: true },
  slug: { type: String, unique: true },
  kind: { type: String, enum: ["api", "worker", "provider", "database", "queue", "frontend"], default: "api" },
  provider: String, // twilio | elevenlabs | openai | mongodb ...
  region: { type: String, default: "eu-west" },
  status: { type: String, enum: ["unknown", "operational", "degraded", "outage", "maintenance"], default: "unknown", index: true },
  latencyMs: { type: Number, default: 0 },
  errorRate: { type: Number, default: 0 },
  uptime30d: { type: Number, default: 100 },
  version: String,
  dependencies: [String],
  slo: { target: { type: Number, default: 99.9 }, current: { type: Number, default: 100 } },
  failover: { enabled: { type: Boolean, default: false }, target: String, lastTestedAt: Date },
  lastCheckAt: Date,
  samples: [{ at: Date, latencyMs: Number, errorRate: Number }],
  owner: String,
});

export const NvIncident = model(
  "NvIncident",
  {
    inc_code: { type: String, unique: true },
    title: { type: String, required: true },
    severity: { type: String, enum: ["critical", "high", "medium", "low"], default: "medium", index: true },
    status: { type: String, enum: ["detected", "triaged", "investigating", "identified", "contained", "remediating", "monitoring", "resolved", "postmortem", "closed"], default: "detected", index: true },
    services: [oid("NvService")],
    org_ids: [oid("NvOrganization")],
    commander_id: oid("User"),
    impact: String,
    rootCause: String,
    timeline: [{ at: { type: Date, default: Date.now }, text: String, by: String, kind: { type: String, default: "update" } }],
    startedAt: { type: Date, default: Date.now },
    resolvedAt: Date,
    postmortem: { summary: String, actions: [String], publishedAt: Date },
    trace_ids: [String],
  }
);

export const NvTrace = model(
  "NvTrace",
  {
    trace_id: { type: String, required: true, unique: true },
    name: String,
    environment: { type: String, default: "production" },
    region: String,
    status: { type: String, enum: ["ok", "error", "slow"], default: "ok", index: true },
    durationMs: Number,
    slaMs: Number,
    rootService: String,
    hostService: String,
    version: String,
    org_id: oid("NvOrganization"),
    requestId: String,
    conversationRef: String,
    spans: [{ service: String, operation: String, startMs: Number, durationMs: Number, status: { type: String, default: "ok" }, attributes: Mixed }],
    logs: [{ at: Date, level: { type: String, enum: ["INFO", "WARN", "ERROR"], default: "INFO" }, message: String }],
    incident_id: oid("NvIncident"),
    startedAt: { type: Date, default: Date.now, index: true },
  }
);

export const NvEnvironment = model("NvEnvironment", {
  service_ids: [oid('NvService')],
  owner_ids: [oid('User')],
  name: { type: String, required: true },
  slug: { type: String, unique: true },
  region: String,
  url: String,
  status: { type: String, enum: ["healthy", "degraded", "down", "locked"], default: "healthy" },
  currentRelease_id: oid("NvRelease"),
  protected: { type: Boolean, default: false },
  /** secret VALUES are never stored here — only key names and where they live */
  variables: [{ key: String, isSecret: { type: Boolean, default: true }, storedIn: { type: String, default: "vault" }, updatedAt: Date, updatedBy: oid("User") }],
  config: { type: Mixed, default: {} },
});

export const NvRelease = model("NvRelease", {
  service_ids: [oid('NvService')],
  version: { type: String, required: true, unique: true },
  title: String,
  notes: String,
  status: { type: String, enum: ["draft", "candidate", "released", "rolled_back"], default: "draft", index: true },
  changes: [{ type: { type: String, enum: ["feature", "fix", "improvement", "security", "breaking"], default: "improvement" }, title: String, pr: String }],
  commit: String,
  createdBy: oid("User"),
  releasedAt: Date,
});

export const NvDeployment = model("NvDeployment", {
  service_id: oid('NvService'),
  deploy_code: { type: String, unique: true },
  release_id: oid("NvRelease"),
  environment_id: oid("NvEnvironment", { index: true }),
  version: String,
  status: { type: String, enum: ["queued", "running", "succeeded", "failed", "rolled_back"], default: "queued", index: true },
  trigger: { type: String, enum: ["manual", "ci", "schedule", "rollback"], default: "manual" },
  commit: String,
  steps: [{ name: String, status: { type: String, default: "pending" }, at: Date }],
  checks: [{ name: String, status: String }],
  log: [String],
  deployedBy: oid("User"),
  startedAt: Date,
  finishedAt: Date,
  rollbackOf: oid("NvDeployment"),
});

export const NvCodeReview = model("NvCodeReview", {
  title: { type: String, required: true },
  repo: String,
  branch: String,
  pr: String,
  author: String,
  status: { type: String, enum: ["pending", "reviewing", "approved", "changes_requested", "merged"], default: "pending" },
  checks: [{ name: String, status: String }],
  tests: { passed: { type: Number, default: 0 }, failed: { type: Number, default: 0 }, skipped: { type: Number, default: 0 }, coverage: Number },
  findings: [{ severity: { type: String, enum: ["info", "low", "medium", "high"], default: "info" }, file: String, line: Number, message: String }],
  aiSummary: String,
  readyToDeploy: { type: Boolean, default: false },
});
