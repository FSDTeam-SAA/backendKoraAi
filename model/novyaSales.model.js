import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

/**
 * Commission rule with performance tiers, 90-day clawback, exceptions and immutable versions.
 * Earned commission = eligible first-year net revenue × tier rate (tier chosen by rolling wins).
 */
export const NvCommissionRule = model("NvCommissionRule", {
  rule_code: { type: String, unique: true },
  name: { type: String, required: true },
  description: { type: String, default: "" },
  status: { type: String, enum: ["draft", "active", "archived"], default: "draft", index: true },
  model: { type: String, enum: ["flat", "tiered"], default: "tiered" },
  basis: { type: String, enum: ["first_year_net", "lifetime_net", "first_invoice"], default: "first_year_net" },
  flatRate: { type: Number, default: 0 },
  tiers: [{ name: String, rate: Number, minWins: { type: Number, default: 0 }, maxWins: { type: Number, default: null } }],
  rollingWindowDays: { type: Number, default: 90 },
  clawbackDays: { type: Number, default: 90 },
  excludes: { type: [String], default: ["taxes", "refunds", "service_fees"] },
  eligibility: { type: [String], default: ["customer_invoice_paid", "closing_partner_only"] },
  settlement: { type: String, enum: ["monthly", "biweekly", "quarterly"], default: "monthly" },
  effectiveFrom: Date,
  version: { type: Number, default: 1 },
  versions: [{ version: Number, effectiveFrom: Date, snapshot: Mixed, createdBy: oid("User"), approvedBy: oid("User"), note: String, at: { type: Date, default: Date.now } }],
  assignments: [{ partner_id: oid("User"), assignedAt: { type: Date, default: Date.now }, assignedBy: oid("User") }],
  exceptions: [{ partner_id: oid("User"), type: { type: String, enum: ["minimum_floor", "override_rate", "waive_clawback"], default: "minimum_floor" }, rate: Number, validUntil: Date, reason: String, approvedBy: oid("User") }],
  createdBy: oid("User"),
});

export const NvLeadActivity = model("NvLeadActivity", {
  lead_id: oid("Lead", { required: true, index: true }),
  type: { type: String, enum: ["note", "call", "email", "meeting", "status_change", "offer", "kora", "system"], default: "note" },
  text: String,
  actor_id: oid("User"),
  actorName: String,
  meta: Mixed,
});

export const NvLeadOffer = model("NvLeadOffer", {
  title:String,
  amount:{type:Number,min:0},
  version:{type:Number,default:1},
  previous_id:oid('NvLeadOffer'),
  revisionReason:String,
  approval_id:oid('NvApproval'),
  sendOperationId:String,
  deliveryState:{type:String,enum:['sending','sent','uncertain']},
  deliveryReference:String,
  deliveryRecipient:String,
  lead_id: oid("Lead", { required: true, index: true }),
  plan_id: oid("SubscriptionPlan"),
  planName: String,
  billingCycle: { type: String, enum: ["monthly", "annual"], default: "annual" },
  price: Number,
  discountPct: { type: Number, default: 0 },
  status: { type: String, enum: ["draft", "pending_approval", "approved", "sent", "accepted", "declined", "expired"], default: "draft" },
  sentAt: Date,
  validUntil: Date,
  createdBy: oid("User"),
});

/** Partner payout batch — computed from deals/earnings, released by Finance after approval */
export const NvPayout = model(
  "NvPayout",
  {
    payout_code: { type: String, unique: true },
    partner_id: oid("User", { required: true, index: true }),
    stripeDestinationAccount:String,
    stripeTransferId:String,
    rule_id: oid("NvCommissionRule"),
    period: { type: String, required: true },
    lines: [{ deal_id: oid("Deal"), customerName: String, eligibleRevenue: Number, rate: Number, commission: Number, vestsAt: Date, vested: { type: Boolean, default: false } }],
    gross: { type: Number, default: 0 },
    clawbacks: { type: Number, default: 0 },
    net: { type: Number, default: 0 },
    currency: { type: String, default: "eur" },
    status: { type: String, enum: ["draft", "scheduled", "pending_approval", "approved", "released", "held", "failed"], default: "draft", index: true },
    scheduledFor: Date,
    approval_id: oid("NvApproval"),
    approvedBy: oid("User"),
    releasedAt: Date,
    transaction_id: oid("NvTransaction"),
    note: String,
  }
);
