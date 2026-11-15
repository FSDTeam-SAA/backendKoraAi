import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

/** Audit & compliance log (Settings → Audit & Compliance). Append-only by convention. */
export const NvAudit = model(
  "NvAudit",
  {
    actor_id: oid("User"),
    actorName: { type: String, default: "System" },
    action: { type: String, required: true },
    category: { type: String, enum: ["config", "security", "data", "finance", "access", "ai", "system"], default: "config" },
    entityType: { type: String, default: "" },
    entityId: { type: Schema.Types.ObjectId, default: null },
    entityName: { type: String, default: "" },
    before: Mixed,
    after: Mixed,
    meta: Mixed,
    ip: String,
    userAgent: String,
  },
  { appendOnly:true,indexes: [[{ createdAt: -1 }], [{ category: 1, createdAt: -1 }], [{ entityType: 1, entityId: 1 }]] }
);

/** Singleton platform settings for NOVYA (key = "global") */
export const NvSettings = model("NvSettings", {
  key: { type: String, default: "global", unique: true },
  general: {
    platformName: { type: String, default: "NOVYA" },
    defaultLanguage: { type: String, default: "en" },
    timezone: { type: String, default: "Europe/Berlin" },
    dateFormat: { type: String, default: "DD.MM.YYYY" },
    currency: { type: String, default: "EUR" },
    maintenanceMode: { type: Boolean, default: false },
    announcements: { type: Boolean, default: true },
  },
  company: {
    legalName: { type: String, default: "" },
    vatId: { type: String, default: "" },
    address: { type: String, default: "" },
    country: { type: String, default: "DE" },
    contacts: [{ label: String, name: String, email: String, phone: String }],
  },
  branding: {
    logo: { url: { type: String, default: "" }, public_id: { type: String, default: "" } },
    primaryColor: { type: String, default: "#4F46E5" },
    accentColor: { type: String, default: "#8B5CF6" },
    domains: [{ domain: String, verified: { type: Boolean, default: false }, verificationToken: String, dnsRecords: [Mixed], verifiedAt: Date }],
  },
  security: {
    mfaRequired: { type: Boolean, default: false },
    sessionTimeoutMinutes: { type: Number, default: 60 },
    passwordMinLength: { type: Number, default: 10 },
    ipAllowlist: [String],
    emergencyAccess: { enabled: { type: Boolean, default: false }, contacts: [String] },
    loginAlerts: { type: Boolean, default: true },
  },
  notifications: {
    channels: { email: { type: Boolean, default: true }, push: { type: Boolean, default: true }, slack: { type: Boolean, default: false }, sms: { type: Boolean, default: false } },
    alertPolicy: [{ key: String, label: String, severity: String, channels: [String], enabled: { type: Boolean, default: true } }],
  },
  kora: {
    assistantName: { type: String, default: "Kora" },
    tone: { type: String, default: "Professional" },
    language: { type: String, default: "en" },
    monthlyBudgetEur: { type: Number, default: 3200 },
    modelRoutes: [
      {
        workload: String, // general_chat | fast_assistant | coding_analysis | extraction
        route: String,
        model: String,
        region: { type: String, default: "EU" },
        status: { type: String, enum: ["healthy", "degraded", "restricted_data", "disabled"], default: "healthy" },
        fallbackModel: String,
      },
    ],
    policies: {
      perRequestBudgetEur: { type: Number, default: 0.6 },
      perRequestBudgetEnabled: { type: Boolean, default: true },
      sensitiveDataEuOnly: { type: Boolean, default: false },
      providerLogging: { type: Boolean, default: false },
      fallbackEnabled: { type: Boolean, default: true },
      fallbackBehavior: { type: String, default: "degraded_mode_only" },
    },
    approval: {
      requireApprovalFor: { type: [String], default: ["suspend_organization", "refund", "release_payout", "change_plan", "restrict_access"] },
      autoExecuteLowRisk: { type: Boolean, default: false },
    },
    dataPolicy: { trainOnData: { type: Boolean, default: false }, retainConversationsDays: { type: Number, default: 365 } },
  },
  data: {
    retention: [{ kind: String, days: Number }],
    residency: { type: String, default: "EU" },
  },
  advanced: { type: Mixed, default: () => ({ featureFlags: [], resourceLimits: {} }) },
  lastUpdatedBy: oid("User"),
});

/** API keys — only a hash is stored. The raw key is shown once on creation. */
export const NvApiKey = model("NvApiKey", {
  name: { type: String, required: true },
  prefix: { type: String, required: true },
  hash: { type: String, required: true, select: false },
  scopes: [String],
  status: { type: String, enum: ["active", "revoked", "expired"], default: "active" },
  lastUsedAt: Date,
  expiresAt: Date,
  createdBy: oid("User"),
  revokedAt: Date,
});

export const NvWebhook = model("NvWebhook", {
  name: { type: String, default: "" },
  url: { type: String, required: true },
  events: [String],
  secret: { type: String, select: false },
  status: { type: String, enum: ["active", "paused", "failing"], default: "active" },
  lastDeliveryAt: Date,
  lastStatusCode: Number,
  failureCount: { type: Number, default: 0 },
  deliveries: [{ at: Date, event: String, statusCode: Number, ok: Boolean, durationMs: Number }],
  createdBy: oid("User"),
});

/** Third-party providers (Twilio, ElevenLabs, OpenAI, Stripe, WhatsApp, Google...) */
export const NvIntegration = model(
  "NvIntegration",
  {
    provider: { type: String, required: true, unique: true },
    name: String,
    category: { type: String, enum: ["voice", "messaging", "ai", "payments", "email", "calendar", "analytics", "storage", "other"], default: "other" },
    status: { type: String, enum: ["connected", "degraded", "disconnected", "error"], default: "disconnected" },
    region: String,
    config: { type: Mixed, default: {} }, // non-secret config only
    secretRef: String, // name of the env var / vault entry — never the secret itself
    connectedAt: Date,
    lastSyncAt: Date,
    health: { latencyMs: Number, errorRate: Number, checkedAt: Date },
    failover: { enabled: { type: Boolean, default: false }, provider: String },
  }
);

export const NvPrivacyRequest = model("NvPrivacyRequest", {
  request_code: { type: String, unique: true },
  kind: { type: String, enum: ["export", "erasure", "rectification", "restriction"], required: true },
  subjectType: { type: String, enum: ["customer", "member", "organization", "other"], default: "customer" },
  subjectRef: String,
  subjectName: String,
  org_id: oid("NvOrganization"),
  status: { type: String, enum: ["received", "in_progress", "completed", "rejected"], default: "received" },
  dueAt: Date,
  handledBy: oid("User"),
  completedAt: Date,
  note: String,
});
