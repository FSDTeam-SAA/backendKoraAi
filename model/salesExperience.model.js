import { model, oid, Mixed } from "../utils/novyaModel.js";

// Personal preferences and memory have a different owner from platform settings/Knowledge.
export const NvSalesPreferences = model("NvSalesPreferences", {
  user_id: oid("User", { required: true, unique: true }),
  preferences: { type: Mixed, default: {} },
});
export const NvAuthSession = model("NvAuthSession", {
  refreshTokenHash: { type: String, select: false },
  user_id: oid("User", { required: true, index: true }),
  tokenVersion: Number,
  userAgent: String,
  createdIp: String,
  expiresAt: { type: Date, required: true, index: true },
  revokedAt: Date,
});
export const NvPersonalMemory = model("NvPersonalMemory", {
  owner_id: oid("User", { required: true, index: true }),
  title: { type: String, required: true },
  content: String,
  category: { type: String, default: "Working Style" },
  source: String,
  status: {
    type: String,
    enum: ["proposed", "confirmed", "removed"],
    default: "confirmed",
  },
});
export const NvSalesRequest = model("NvSalesRequest", {
  owner_id: oid("User", { required: true, index: true }),
  kind: {
    type: String,
    enum: ["support", "privacy", "commission", "coaching"],
    required: true,
  },
  title: { type: String, required: true },
  description: String,
  reference: String,
  status: {
    type: String,
    enum: ["open", "in_review", "resolved", "closed"],
    default: "open",
  },
});
export const NvSalesAccrual = model("NvSalesAccrual", {
  partner_id: oid("User", { required: true, index: true }),
  lead_id: oid("Lead"),
  org_id: oid("NvOrganization"),
  sourceEvent: { type: String, required: true, unique: true },
  rule_id: oid("NvCommissionRule"),
  ruleVersion: Number,
  basis: Number,
  rate: Number,
  amount: Number,
  currency: { type: String, default: "EUR" },
  status: {
    type: String,
    enum: [
      "estimated",
      "validated",
      "pending_approval",
      "approved",
      "payable",
      "scheduled",
      "paid",
      "cancelled",
    ],
    default: "estimated",
  },
  payout_id: oid("NvPayout"),
  evidence: Mixed,
});
