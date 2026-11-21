import { model, oid, Mixed } from "../utils/novyaModel.js";

/** Only masked identifiers are stored (last4). Never store full IBAN / account numbers. */
export const NvBankAccount = model("NvBankAccount", {
  name: { type: String, required: true },
  bank: String,
  kind: { type: String, enum: ["operating", "savings", "stripe", "tax", "payroll", "other"], default: "operating" },
  currency: { type: String, default: "EUR" },
  last4: String,
  balance: { type: Number, default: 0 },
  status: { type: String, enum: ["connected", "needs_reconnect", "disconnected"], default: "connected" },
  provider: { type: String, enum: ["manual", "stripe", "plaid", "gocardless"], default: "manual" },
  providerRef: String,
  lastSyncAt: Date,
  isPrimary: { type: Boolean, default: false },
});

export const NvTransaction = model(
  "NvTransaction",
  {
    txn_code: { type: String, unique: true },
    account_id: oid("NvBankAccount", { index: true }),
    date: { type: Date, default: Date.now, index: true },
    amount: { type: Number, required: true }, // positive = in, negative = out
    currency: { type: String, default: "EUR" },
    direction: { type: String, enum: ["in", "out"], default: "in" },
    category: { type: String, default: "uncategorized", index: true },
    counterparty: String,
    description: String,
    status: { type: String, enum: ["pending", "posted", "categorized", "uncategorized", "reconciled"], default: "uncategorized" },
    source: { type: String, enum: ["stripe", "bank", "manual", "payout", "refund"], default: "manual" },
    invoice_id: oid("NvInvoice"),
    expense_id: oid("NvExpense"),
    payout_id: oid("NvPayout"),
    vat: { type: Number, default: 0 },
    externalId: String,
    aiCategorized: { type: Boolean, default: false },
  }
);

export const NvExpense = model("NvExpense", {
  deskVisible: { type: Boolean, default: false },
  org_id: oid('NvOrganization', { index: true }),
  location_id: String,
  expense_code: { type: String, unique: true },
  vendor: { type: String, required: true },
  category: { type: String, enum: ["ai_infrastructure", "telephony", "messaging", "software", "hosting", "payroll", "marketing", "legal", "office", "other"], default: "other", index: true },
  amount: { type: Number, required: true },
  vat: { type: Number, default: 0 },
  currency: { type: String, default: "EUR" },
  date: { type: Date, default: Date.now, index: true },
  status: { type: String, enum: ["draft", "pending_approval", "approved", "paid", "rejected"], default: "draft" },
  recurring: { interval: { type: String, enum: ["none", "monthly", "quarterly", "yearly"], default: "none" } },
  receipt: { url: String, asset_id: oid('NvAsset') },
  transaction_id: oid("NvTransaction"),
  approvedBy: oid("User"),
  createdBy: oid("User"),
  notes: String,
});

export const NvRefund = model("NvRefund", {
  refund_code: { type: String, unique: true },
  invoice_id: oid("NvInvoice", { index: true }),
  org_id: oid("NvOrganization"),
  amount: { type: Number, required: true },
  currency: { type: String, default: "EUR" },
  reason: String,
  kind: { type: String, enum: ["refund", "credit_note"], default: "refund" },
  status: { type: String, enum: ["requested", "approved", "processing", "released", "rejected", "failed"], default: "requested" },
  approval_id: oid("NvApproval"),
  requestedBy: oid("User"),
  releasedAt: Date,
  stripeRefundId: String,
});

export const NvFinancePeriod = model("NvFinancePeriod", {
  period: { type: String, required: true, unique: true }, // YYYY-MM
  status: { type: String, enum: ["open", "closing", "closed"], default: "open" },
  checklist: [{ key: String, label: String, done: { type: Boolean, default: false } }],
  snapshot: { type: Mixed, default: {} },
  closedBy: oid("User"),
  closedAt: Date,
});
