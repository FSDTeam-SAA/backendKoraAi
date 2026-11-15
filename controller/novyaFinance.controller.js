import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import User from "../model/user.model.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, daysAgo, monthKey, dateRange } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { askKoraJSON } from "../utils/novyaKoraAI.js";
import { NvBankAccount, NvTransaction, NvExpense, NvRefund, NvFinancePeriod } from "../model/novyaFinance.model.js";
import { NvInvoice, NvOrganization } from "../model/novyaOrg.model.js";
import { NvPayout } from "../model/novyaSales.model.js";
import { createApproval } from "../utils/novyaApprovals.js";
import { buildPayout } from "../utils/novyaCommission.js";

const monthRange = (period) => { const [y, m] = period.split("-").map(Number); return { from: new Date(y, m - 1, 1), to: new Date(y, m, 1) }; };
const sum = async (Model, match, field) => (await Model.aggregate([{ $match: match }, { $group: { _id: null, v: { $sum: `$${field}` } } }]))[0]?.v || 0;
const r2 = (n) => Math.round(n * 100) / 100;

// ═════════ Overview ═════════
export const financeOverview = catchAsync(async (req, res) => {
  const now = new Date(); const start = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  const [mrr, outstanding, overdueCount, expensesMonth, flow, uncategorized, payoutsReady, recent, vatOut, vatIn] = await Promise.all([
    sum(NvOrganization, { status: { $in: ["active", "trial"] } }, "mrr"),
    sum(NvInvoice, { status: { $in: ["open", "overdue"] } }, "total"),
    NvInvoice.countDocuments({ status: "overdue" }),
    sum(NvExpense, { date: { $gte: new Date(now.getFullYear(), now.getMonth(), 1) }, status: { $ne: "rejected" } }, "amount"),
    NvTransaction.aggregate([{ $match: { date: { $gte: start } } }, { $group: { _id: { y: { $year: "$date" }, m: { $month: "$date" } }, net: { $sum: "$amount" } } }, { $sort: { "_id.y": 1, "_id.m": 1 } }]),
    NvTransaction.countDocuments({ status: "uncategorized" }),
    NvPayout.find({ status: { $in: ["approved", "scheduled"] } }).select("net").lean(),
    NvTransaction.find().sort({ date: -1 }).limit(6).lean(),
    sum(NvInvoice, { status: "paid", paidAt: { $gte: new Date(now.getFullYear(), now.getMonth(), 1) } }, "tax"),
    sum(NvExpense, { date: { $gte: new Date(now.getFullYear(), now.getMonth(), 1) } }, "vat"),
  ]);
  const netFlow = flow[flow.length - 1]?.net || 0;
  ok(res, {
    kpis: { monthlyRecurringRevenue: r2(mrr), outstanding: { amount: r2(outstanding), overdueInvoices: overdueCount }, expenses: r2(expensesMonth), netCashFlow: r2(netFlow) },
    cashFlow: flow.map((f) => ({ month: `${f._id.y}-${String(f._id.m).padStart(2, "0")}`, net: r2(f.net) })),
    needsAttention: [{ type: "overdue_invoices", count: overdueCount, amount: r2(outstanding) }, { type: "uncategorized_transactions", count: uncategorized }, { type: "payouts_ready", count: payoutsReady.length, amount: r2(payoutsReady.reduce((s, p) => s + p.net, 0)) }].filter((x) => x.count),
    recentActivity: recent, snapshot: { mrr: r2(mrr), operatingResult: r2(mrr - expensesMonth), marginPct: mrr ? r2(((mrr - expensesMonth) / mrr) * 100) : 0, vatPayable: r2(vatOut - vatIn) },
  }, "Finance overview");
});

// ═════════ Bank accounts ═════════
const bankCrud = makeCrud(NvBankAccount, { label: "Bank account", searchFields: ["name", "bank"], filterFields: ["status", "kind"], allowed: ["name", "bank", "kind", "currency", "last4", "balance", "provider", "providerRef", "isPrimary"],
  beforeCreate: (b) => { if (b.last4) b.last4 = String(b.last4).slice(-4); return b; } });
export const bankList = bankCrud.list; export const bankCreate = bankCrud.create; export const bankUpdate = bankCrud.update; export const bankDelete = bankCrud.remove;
export const bankGet = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const a = await NvBankAccount.findById(req.params.id).lean();
  if (!a) throw new AppError(404, "Account not found");
  const [txns, inflow, outflow] = await Promise.all([NvTransaction.find({ account_id: a._id }).sort({ date: -1 }).limit(20).lean(), sum(NvTransaction, { account_id: a._id, amount: { $gt: 0 }, date: { $gte: daysAgo(30) } }, "amount"), sum(NvTransaction, { account_id: a._id, amount: { $lt: 0 }, date: { $gte: daysAgo(30) } }, "amount")]);
  ok(res, { account: a, recentTransactions: txns, last30Days: { inflow: r2(inflow), outflow: r2(Math.abs(outflow)) } }, "Account detail");
});
/** Reconnect/sync — provider integrations (Stripe/Plaid/GoCardless) plug in here */
export const bankReconnect = catchAsync(async (req, res) => {
  assertId(req.params.id);
  throw new AppError(503,"Bank synchronization requires a configured provider adapter; manual connected status is prohibited");
  const a = await NvBankAccount.findById(req.params.id);
  if (!a) throw new AppError(404, "Account not found");
  await logAudit(req, { action: "Financial account reconnected", category: "finance", entityType: "NvBankAccount", entityId: a._id, entityName: a.name });
  ok(res, a, "Account reconnected");
});

// ═════════ Transactions ═════════
const txnCrud = makeCrud(NvTransaction, { label: "Transaction", searchFields: ["counterparty", "description", "txn_code"], filterFields: ["status", "category", "account_id", "direction", "source"], codeField: "txn_code", codePrefix: "TXN", populate: [{ path: "account_id", select: "name" }], defaultSort: "date",
  beforeCreate: (b) => ({ ...b, direction: b.amount >= 0 ? "in" : "out", status: b.category && b.category !== "uncategorized" ? "categorized" : "uncategorized" }) });
export const txnList = catchAsync(async (req, res) => {
  if (req.query.from || req.query.to) req.query.dateRange = dateRange(req.query.from, req.query.to);
  const filter = { ...searchFilter(req.query.q, ["counterparty", "description", "txn_code"]) };
  ["status", "category", "account_id", "direction", "source"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  if (req.query.dateRange) filter.date = req.query.dateRange;
  const { data, meta } = await paginate(NvTransaction, filter, req.query, { sortBy: "date", populate: [{ path: "account_id", select: "name" }] });
  const [inflow, outflow] = await Promise.all([sum(NvTransaction, { ...filter, amount: { $gt: 0 } }, "amount"), sum(NvTransaction, { ...filter, amount: { $lt: 0 } }, "amount")]);
  ok(res, data, "Transactions", { meta: { ...meta, totals: { inflow: r2(inflow), outflow: r2(outflow) } } });
});
export const txnGet = txnCrud.get; export const txnCreate = txnCrud.create; export const txnDelete = txnCrud.remove;
export const txnUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const t = await NvTransaction.findById(req.params.id);
  if (!t) throw new AppError(404, "Transaction not found");
  if (t.status === "reconciled" && req.user.role !== "admin") throw new AppError(403, "Reconciled transactions are locked");
  ["category", "counterparty", "description", "vat", "invoice_id", "expense_id", "status"].forEach((k) => req.body[k] !== undefined && (t[k] = req.body[k]));
  if (req.body.category && t.status === "uncategorized") t.status = "categorized";
  await t.save();
  ok(res, t, "Transaction updated");
});
/** POST /finance/transactions/auto-categorize — Kora suggests categories for uncategorized rows (stored flagged aiCategorized, reviewable) */
export const autoCategorize = catchAsync(async (req, res) => {
  const rows = await NvTransaction.find({ status: "uncategorized" }).limit(30).lean();
  if (!rows.length) return ok(res, { updated: 0 }, "Nothing to categorize");
  const json = await askKoraJSON({ prompt: 'Assign a category to each transaction. Allowed: subscription_revenue, usage_revenue, services_revenue, ai_infrastructure, telephony, messaging, software, hosting, payroll, marketing, legal, office, tax, partner_payout, refund, other. JSON {"items":[{"id":string,"category":string}]}', context: JSON.stringify(rows.map((r) => ({ id: String(r._id), counterparty: r.counterparty, description: r.description, amount: r.amount }))) });
  let updated = 0;
  for (const it of json?.items || []) { const r = await NvTransaction.updateOne({ _id: it.id, status: "uncategorized" }, { category: it.category, status: "categorized", aiCategorized: true }); updated += r.modifiedCount; }
  ok(res, { updated }, "Categorized by Kora — please review");
});
export const reconcile = catchAsync(async (req, res) => { const r = await NvTransaction.updateMany({ _id: { $in: req.body.ids || [] }, status: { $ne: "uncategorized" } }, { status: "reconciled" }); ok(res, { reconciled: r.modifiedCount }, "Reconciled"); });

// ═════════ Revenue (invoices live in management module; here: aggregates, refunds, credit notes) ═════════
export const revenueOverview = catchAsync(async (req, res) => {
  const since = new Date(new Date().getFullYear(), new Date().getMonth() - 11, 1);
  const [byMonth, byKind, byPlan, mrr] = await Promise.all([
    NvInvoice.aggregate([{ $match: { status: "paid", paidAt: { $gte: since } } }, { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$paidAt" } }, revenue: { $sum: "$subtotal" }, tax: { $sum: "$tax" } } }, { $sort: { _id: 1 } }]),
    NvInvoice.aggregate([{ $match: { status: "paid", paidAt: { $gte: daysAgo(30) } } }, { $unwind: "$lines" }, { $group: { _id: "$lines.kind", v: { $sum: { $multiply: ["$lines.qty", "$lines.unitPrice"] } } } }]),
    NvOrganization.aggregate([{ $match: { status: "active" } }, { $group: { _id: "$planSlug", mrr: { $sum: "$mrr" }, orgs: { $sum: 1 } } }]),
    sum(NvOrganization, { status: "active" }, "mrr"),
  ]);
  ok(res, { mrr: r2(mrr), arr: r2(mrr * 12), byMonth, byKind, byPlan }, "Revenue overview");
});
export const paymentsList = catchAsync(async (req, res) => { const { data, meta } = await paginate(NvInvoice, { status: { $in: ["paid", "refunded"] }, ...(req.query.org_id ? { org_id: req.query.org_id } : {}) }, req.query, { sortBy: "paidAt", populate: [{ path: "org_id", select: "name" }] }); ok(res, data, "Payments", { meta }); });
const refundCrud = makeCrud(NvRefund, { label: "Refund", searchFields: ["refund_code"], filterFields: ["status", "kind", "org_id"], codeField: "refund_code", codePrefix: "RF", populate: [{ path: "invoice_id", select: "invoice_no total" }, { path: "org_id", select: "name" }] });
export const refundList = refundCrud.list; export const refundGet = refundCrud.get;
/** POST /finance/refunds — creates the refund AND its approval; money moves only after approval */
export const refundRequest = catchAsync(async (req, res) => {
  const { invoice_id, amount, reason, kind = "refund" } = req.body;
  assertId(invoice_id, "invoice_id");
  const inv = await NvInvoice.findById(invoice_id);
  if (!inv) throw new AppError(404, "Invoice not found");
  if (inv.status !== "paid") throw new AppError(400, "Only paid invoices can be refunded");
  const amt = Number(amount ?? inv.total);
  if (!(amt > 0) || amt > inv.total) throw new AppError(400, "Invalid refund amount");
  const rf = await NvRefund.create({ refund_code: genCode("RF"), invoice_id, org_id: inv.org_id, amount: amt, reason, kind, requestedBy: req.user._id, currency: (inv.currency || "eur").toUpperCase() });
  const a = await createApproval({ type: "billing_refund", title: `${kind === "refund" ? "Refund" : "Credit note"} for ${inv.invoice_no}`, description: `${reason || ""} · €${amt}`, entityType: "NvRefund", entity_id: rf._id, entityName: inv.invoice_no, org_id: inv.org_id, user: req.user, priority: "high", executor: kind === "refund" ? { kind: "approve_refund", params: { refund_id: rf._id } } : { kind: "noop" } });
  rf.approval_id = a._id; await rf.save();
  created(res, { refund: rf, approval: a }, "Refund submitted for approval");
});

// ═════════ Expenses ═════════
const expenseCrud = makeCrud(NvExpense, { label: "Expense", searchFields: ["vendor", "expense_code", "notes"], filterFields: ["status", "category"], codeField: "expense_code", codePrefix: "EXP", defaultSort: "date", beforeCreate: (b, req) => ({ ...b, createdBy: req.user._id }) });
export const expenseList = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["vendor", "expense_code"]) }; ["status", "category"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const dr = dateRange(req.query.from, req.query.to); if (dr) filter.date = dr;
  const { data, meta } = await paginate(NvExpense, filter, req.query, { sortBy: "date" });
  const byCat = await NvExpense.aggregate([{ $match: filter }, { $group: { _id: "$category", total: { $sum: "$amount" } } }, { $sort: { total: -1 } }]);
  ok(res, data, "Expenses", { meta: { ...meta, byCategory: byCat } });
});
export const expenseGet = expenseCrud.get; export const expenseCreate = expenseCrud.create; export const expenseUpdate = expenseCrud.update; export const expenseDelete = expenseCrud.remove;
export const expenseApprove = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const e = await NvExpense.findById(req.params.id);
  if (!e) throw new AppError(404, "Expense not found");
  if (String(e.createdBy) === String(req.user._id) && e.amount > 500) throw new AppError(403, "Expenses above €500 need a second approver");
  e.status = req.body.reject ? "rejected" : "approved"; e.approvedBy = req.user._id; await e.save();
  ok(res, e, `Expense ${e.status}`);
});

// ═════════ Payouts (partner commissions) ═════════
export const payoutList = catchAsync(async (req, res) => {
  const filter = {}; ["status", "partner_id", "period"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const { data, meta } = await paginate(NvPayout, filter, req.query, { populate: [{ path: "partner_id", select: "name email" }, { path: "rule_id", select: "name rule_code" }] });
  const [ready, scheduled] = await Promise.all([NvPayout.aggregate([{ $match: { status: "approved" } }, { $group: { _id: null, n: { $sum: 1 }, v: { $sum: "$net" } } }]), sum(NvPayout, { status: "scheduled" }, "net")]);
  ok(res, data, "Payouts", { meta: { ...meta, readyToRelease: ready[0] || { n: 0, v: 0 }, scheduledTotal: r2(scheduled) } });
});
export const payoutGet = catchAsync(async (req, res) => { assertId(req.params.id); const p = await NvPayout.findById(req.params.id).populate("partner_id", "name email").populate("rule_id", "name rule_code clawbackDays").populate("approval_id", "apr_code status"); if (!p) throw new AppError(404, "Payout not found"); ok(res, p, "Payout"); });
/** POST /finance/payouts/generate { period } — drafts payouts for every active partner with vested commission */
export const payoutGenerate = catchAsync(async (req, res) => {
  const period = req.body.period || monthKey();
  const partners = await User.find({ role: "sale_partner", isBlocked: { $ne: true } }).select("_id").lean();
  const out = [];
  for (const p of partners) { try { const po = await buildPayout(p._id, period); if (po.net > 0) out.push(po); } catch { /* partner without rule or deals */ } }
  created(res, out, `${out.length} payout(s) drafted`);
});
export const payoutSchedule = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const p = await NvPayout.findOneAndUpdate({ _id: req.params.id, status: { $in: ["draft", "held"] } }, { status: "scheduled", scheduledFor: req.body.scheduledFor || new Date(Date.now() + 3 * 86400000) }, { returnDocument: 'after' });
  if (!p) throw new AppError(400, "Payout cannot be scheduled");
  ok(res, p, "Payout scheduled");
});
export const payoutHold = catchAsync(async (req, res) => { assertId(req.params.id); const p = await NvPayout.findOneAndUpdate({ _id: req.params.id, status: { $ne: "released" } }, { status: "held", note: req.body.note }, { returnDocument: 'after' }); if (!p) throw new AppError(400, "Payout cannot be held"); ok(res, p, "Payout held"); });

// ═════════ Reports ═════════
export const profitLoss = catchAsync(async (req, res) => {
  const period = req.query.period || monthKey(); const { from, to } = monthRange(period);
  const [rev, exp, payouts] = await Promise.all([NvInvoice.aggregate([{ $match: { status: "paid", paidAt: { $gte: from, $lt: to } } }, { $unwind: "$lines" }, { $group: { _id: "$lines.kind", v: { $sum: { $multiply: ["$lines.qty", "$lines.unitPrice"] } } } }]), NvExpense.aggregate([{ $match: { date: { $gte: from, $lt: to }, status: { $in: ["approved", "paid"] } } }, { $group: { _id: "$category", v: { $sum: "$amount" } } }]), sum(NvPayout, { status: "released", releasedAt: { $gte: from, $lt: to } }, "net")]);
  const revenue = rev.reduce((s, r) => s + r.v, 0); const expenses = exp.reduce((s, r) => s + r.v, 0) + payouts;
  ok(res, { period, revenue: { total: r2(revenue), lines: rev }, expenses: { total: r2(expenses), lines: [...exp, { _id: "partner_commissions", v: payouts }] }, netProfit: r2(revenue - expenses), marginPct: revenue ? r2(((revenue - expenses) / revenue) * 100) : 0 }, "Profit & loss");
});
export const cashFlowReport = catchAsync(async (req, res) => {
  const months = Math.min(Number(req.query.months) || 6, 24); const start = new Date(new Date().getFullYear(), new Date().getMonth() - (months - 1), 1);
  const rows = await NvTransaction.aggregate([{ $match: { date: { $gte: start } } }, { $group: { _id: { $dateToString: { format: "%Y-%m", date: "$date" } }, inflow: { $sum: { $cond: [{ $gt: ["$amount", 0] }, "$amount", 0] } }, outflow: { $sum: { $cond: [{ $lt: ["$amount", 0] }, "$amount", 0] } }, net: { $sum: "$amount" } } }, { $sort: { _id: 1 } }]);
  ok(res, rows.map((r) => ({ month: r._id, inflow: r2(r.inflow), outflow: r2(Math.abs(r.outflow)), net: r2(r.net) })), "Cash flow");
});
export const taxSummary = catchAsync(async (req, res) => {
  const period = req.query.period || monthKey(); const { from, to } = monthRange(period);
  const [out, inn] = await Promise.all([NvInvoice.aggregate([{ $match: { status: "paid", paidAt: { $gte: from, $lt: to } } }, { $group: { _id: "$taxRate", base: { $sum: "$subtotal" }, vat: { $sum: "$tax" } } }]), sum(NvExpense, { date: { $gte: from, $lt: to }, status: { $in: ["approved", "paid"] } }, "vat")]);
  const vatOut = out.reduce((s, r) => s + r.vat, 0);
  ok(res, { period, outputVat: r2(vatOut), inputVat: r2(inn), payable: r2(vatOut - inn), byRate: out, note: "Estimate for preparation — verify with your tax advisor before filing." }, "Tax summary");
});
export const revenueReport = catchAsync(async (req, res) => revenueOverview(req, res));
export const expensesReport = catchAsync(async (req, res) => {
  const since = daysAgo(Number(req.query.days) || 180);
  ok(res, await NvExpense.aggregate([{ $match: { date: { $gte: since }, status: { $ne: "rejected" } } }, { $group: { _id: { m: { $dateToString: { format: "%Y-%m", date: "$date" } }, c: "$category" }, v: { $sum: "$amount" } } }, { $sort: { "_id.m": 1 } }]), "Expenses report");
});

// ═════════ Period close ═════════
export const periodGet = catchAsync(async (req, res) => {
  const period = req.params.period || monthKey();
  let p = await NvFinancePeriod.findOne({ period });
  if (!p) p = await NvFinancePeriod.create({ period, checklist: [{ key: "categorized", label: "All transactions categorized" }, { key: "reconciled", label: "Bank accounts reconciled" }, { key: "invoices", label: "No draft invoices left" }, { key: "payouts", label: "Partner payouts processed" }, { key: "vat", label: "VAT reviewed" }] });
  const { from, to } = monthRange(period);
  const [unc, drafts, pend] = await Promise.all([NvTransaction.countDocuments({ date: { $gte: from, $lt: to }, status: "uncategorized" }), NvInvoice.countDocuments({ issuedAt: { $gte: from, $lt: to }, status: "draft" }), NvPayout.countDocuments({ period, status: { $in: ["draft", "scheduled", "pending_approval", "approved"] } })]);
  ok(res, { ...p.toObject(), blockers: { uncategorizedTransactions: unc, draftInvoices: drafts, openPayouts: pend } }, "Period");
});
export const periodClose = catchAsync(async (req, res) => {
  const period = req.params.period;
  const p = await NvFinancePeriod.findOne({ period });
  if (!p) throw new AppError(404, "Period not found");
  if (p.status === "closed") throw new AppError(400, "Period already closed");
  const { from, to } = monthRange(period);
  const unc = await NvTransaction.countDocuments({ date: { $gte: from, $lt: to }, status: "uncategorized" });
  if (unc && !req.body.force) throw new AppError(400, `${unc} uncategorized transaction(s) — resolve or pass force=true`);
  p.snapshot = { revenue: await sum(NvInvoice, { status: "paid", paidAt: { $gte: from, $lt: to } }, "subtotal"), expenses: await sum(NvExpense, { date: { $gte: from, $lt: to }, status: { $in: ["approved", "paid"] } }, "amount") };
  p.status = "closed"; p.closedBy = req.user._id; p.closedAt = new Date(); await p.save();
  await logAudit(req, { action: `Period ${period} closed`, category: "finance", entityType: "NvFinancePeriod", entityId: p._id, entityName: period });
  ok(res, p, "Period closed");
});
