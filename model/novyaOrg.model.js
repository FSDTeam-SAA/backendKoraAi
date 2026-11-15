import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

/**
 * An Organization = a customer business on NOVYA (formerly a "business owner" account in KoraAI).
 * owner_id links to the existing User (role: business_owner), so all KoraAI business-owner data
 * (employees, appointments, customers, accounting) keeps working and is reachable through owner_id.
 */
export const NvOrganization = model(
  "NvOrganization",
  {
    org_code: { type: String, unique: true },
    commercialKey: {type:String,unique:true,sparse:true},
    name: { type: String, required: true, trim: true },
    legalName: { type: String, default: "" },
    status: { type: String, enum: ["onboarding", "trial", "active", "suspended", "churned"], default: "onboarding", index: true },
    owner_id: oid("User", { index: true }),
    industry: { type: String, default: "" },
    country: { type: String, default: "" },
    region: { type: String, default: "" },
    locations: [{ name: String, city: String, address: String, active: { type: Boolean, default: true } }],
    contacts: [{ name: String, email: String, phone: String, role: String, primary: { type: Boolean, default: false } }],
    legal: { vatId: String, address: String, signatory: String },

    // plan & billing (SubscriptionPlan + Subscription already exist in KoraAI)
    plan_id: oid("SubscriptionPlan"),
    planSlug: { type: String, default: "", index: true },
    billingCycle: { type: String, enum: ["monthly", "annual"], default: "monthly" },
    mrr: { type: Number, default: 0 },
    annualValue: { type: Number, default: 0 },
    currency: { type: String, default: "eur" },
    billingStatus: { type: String, enum: ["healthy", "past_due", "overdue", "none"], default: "none" },
    renewalDate: Date,
    autoRenew: { type: Boolean, default: true },
    trialEndsAt: Date,
    referredByPartner_id: oid("User"),

    onboarding: {
      progress: { type: Number, default: 0 },
      tasks: [{ key: String, label: String, done: { type: Boolean, default: false }, doneAt: Date }],
      ownerAdmin_id: oid("User"),
      startedAt: Date,
      completedAt: Date,
    },

    aiAgents: [
      {
        key: String, // ai_phone | ai_whatsapp | website_chatbot | kora_dashboard | kora_mobile
        name: String,
        channel: String,
        status: { type: String, enum: ["live", "setup_pending", "paused", "error"], default: "setup_pending" },
        provider: String,
        phoneNumber: String,
        config: { type: Mixed, default: {} },
        liveSince: Date,
      },
    ],
    integrations: [{ provider: String, status: { type: String, default: "disconnected" }, detail: String, connectedAt: Date }],
    members: [{ user_id: oid("User"), name: String, email: String, role: String, verified: { type: Boolean, default: false }, lastActiveAt: Date }],

    health: {
      score: { type: Number, default: 100 },
      level: { type: String, enum: ["healthy", "watch", "at_risk", "critical"], default: "healthy" },
      signals: [{ key: String, label: String, severity: { type: String, enum: ["info", "warning", "critical"] }, detail: String }],
      computedAt: Date,
    },

    suspension: {
      active: { type: Boolean, default: false },
      reason: String,
      until: Date,
      blockDashboard: Boolean,
      pauseAutomations: Boolean,
      keepInbound: Boolean,
      by: oid("User"),
      at: Date,
    },
    tags: [String],
    notes: { type: String, default: "" },
    lastActiveAt: Date,
  },
  { indexes: [[{ name: "text", legalName: "text" }]] }
);

export const NvContract = model("NvContract", {
  contract_code: { type: String, unique: true },
  org_id: oid("NvOrganization", { index: true, required: true }),
  title: { type: String, required: true },
  type: { type: String, enum: ["msa", "dpa", "order_form", "amendment", "sla", "other"], default: "order_form" },
  status: { type: String, enum: ["draft", "sent", "signed", "active", "expired", "terminated"], default: "draft" },
  signedBy: String,
  signedAt: Date,
  startDate: Date,
  endDate: Date,
  autoRenew: { type: Boolean, default: true },
  annualValue: { type: Number, default: 0 },
  file: { url: String, public_id: String },
  note: String,
});

export const NvInvoice = model(
  "NvInvoice",
  {
    invoice_no: { type: String, unique: true },
    org_id: oid("NvOrganization", { index: true }),
    partner_id: oid("User"),
    status: { type: String, enum: ["draft", "open", "paid", "overdue", "void", "refunded"], default: "open", index: true },
    currency: { type: String, default: "eur" },
    lines: [{ description: String, kind: { type: String, enum: ["subscription", "usage", "setup", "service", "credit"], default: "subscription" }, qty: { type: Number, default: 1 }, unitPrice: { type: Number, default: 0 } }],
    subtotal: { type: Number, default: 0 },
    taxRate: { type: Number, default: 19 },
    tax: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    issuedAt: { type: Date, default: Date.now },
    dueAt: Date,
    paidAt: Date,
    paymentMethod: { brand: String, last4: String },
    stripeInvoiceId: String,
    stripePaymentIntentId:String,
    period: String,
    notes: String,
  },
  { indexes: [[{ status: 1, dueAt: 1 }]] }
);

NvInvoice.schema.pre("validate", function () {
  this.subtotal = (this.lines || []).reduce((s, l) => s + (l.qty || 0) * (l.unitPrice || 0), 0);
  this.tax = Math.round(this.subtotal * (this.taxRate || 0)) / 100;
  this.total = Math.round((this.subtotal + this.tax) * 100) / 100;
});

export const NvUsageRecord = model(
  "NvUsageRecord",
  {
    org_id: oid("NvOrganization", { required: true, index: true }),
    period: { type: String, required: true }, // YYYY-MM
    metrics: [
      {
        key: String, // ai_phone | ai_whatsapp | website_chatbot | kora_dashboard | kora_mobile | employees | automations
        label: String,
        unit: String,
        used: { type: Number, default: 0 },
        included: { type: Number, default: 0 }, // -1 = unlimited
        overage: { type: Number, default: 0 },
        overageRate: { type: Number, default: 0 },
        overageCost: { type: Number, default: 0 },
      },
    ],
    totalOverage: { type: Number, default: 0 },
  },
  { indexes: [[{ org_id: 1, period: 1 }, { unique: true }]] }
);

export const NvCustomerNote = model("NvCustomerNote", {
  customer_id: oid("Customer", { required: true, index: true }),
  author_id: oid("User"),
  authorName: String,
  text: { type: String, required: true },
  title: { type: String, default: "" },
  category: { type: String, enum: ["preferences", "service", "internal", "kora"], default: "internal" },
  tags: [String],
  pinned: { type: Boolean, default: false },
});

export const NvCustomerDoc = model("NvCustomerDoc", {
  customer_id: oid("Customer", { required: true, index: true }),
  name: { type: String, required: true },
  type: { type: String, default: "other" },
  status: { type: String, enum: ["uploaded", "signed", "pending", "expired"], default: "uploaded" },
  signedAt: Date,
  expiresAt: Date,
  description: String,
  sampleContent: { type: String, select: false },
  file: { url: String, public_id: String, mime: String, sizeBytes: Number },
  uploadedBy: oid("User"),
});

export const NvOrgActivity = model("NvOrgActivity", {
  org_id: oid("NvOrganization", { required: true, index: true }),
  type: { type: String, default: "system" },
  title: { type: String, required: true },
  detail: String,
  actor_id: oid("User"),
  actorName: String,
  meta: Mixed,
});
