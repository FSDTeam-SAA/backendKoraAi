// Port of KoraAI/tools/accounting.py
import { defineTool, fmtDate, asList, asObj, show, upper } from "../toolkit.js";

const titleCase = (key) =>
  String(key)
    .replace(/[_-]/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());

/** Recursively flatten an object into readable bullet lines (Python _flat). */
const flat =(data, lines, indent = "  ") => {
  for (const [key, val] of Object.entries(data || {})) {
    const label = titleCase(key);
    if (["number", "string", "boolean"].includes(typeof val)) lines.push(`${indent}• ${label}: ${val}`);
    else if (val && typeof val === "object" && !Array.isArray(val)) {
      lines.push(`${indent}${label}:`);
      flat(val, lines, indent + "  ");
    } else if (Array.isArray(val) && val.length) lines.push(`${indent}${label}: ${val.length} item(s)`);
  }
};

const flatOrRaw = (data) => {
  const lines = [];
  if (data && typeof data === "object" && !Array.isArray(data)) flat(data, lines);
  return lines.length ? lines.join("\n") : JSON.stringify(data ?? "").slice(0, 500);
};

// fixed: python passed daily/weekly/monthly/yearly; controller reads period=day|week|month
const PERIOD_MAP = { daily: "day", day: "day", weekly: "week", week: "week", monthly: "month", month: "month", yearly: "month", year: "month" };
// fixed: backend invoice status enum is pending|paid|overdue|cancelled (no "unpaid")
const STATUS_MAP = { unpaid: "pending" };

const invCustomer = (inv) => show(inv.customer_id ?? inv.customerId ?? inv.customer);
const invAmount = (inv) => inv.amount ?? inv.totalAmount ?? "N/A";

export const makeAccountingTools = ({ api }) => [
  defineTool(
    "get_accounting_dashboard",
    `Get the full accounting dashboard — total revenue, paid/unpaid/overdue invoice counts, and financial summary.
No input needed. Use for 'accounting overview', 'financial summary', 'show me the money', 'how is the business doing financially'.`,
    {},
    async () => {
      const res = await api.get("/accounting/dashboard");
      if (res.error) return `Could not fetch accounting dashboard: ${res.error}`;
      const data = asObj(res);
      const lines = [];
      flat(data, lines);
      // paymentBreakdown is [{ _id: status, total }] — list it instead of just counting
      if (Array.isArray(data.paymentBreakdown) && data.paymentBreakdown.length) {
        lines.push("  Payment Breakdown by status:");
        for (const b of data.paymentBreakdown) lines.push(`    - ${upper(b._id)}: ${b.total ?? 0}`);
      }
      return "Accounting Dashboard:\n" + (lines.length ? lines.join("\n") : JSON.stringify(data).slice(0, 500));
    }
  ),

  defineTool(
    "get_revenue_overview",
    `Get revenue overview for a time period.
Input: period — 'daily', 'weekly', 'monthly', 'yearly'. Default: monthly.
Use for 'how much did we make this month', 'weekly revenue', 'revenue report'.`,
    { period: { enum: ["daily", "weekly", "monthly", "yearly"], default: "monthly" } },
    async ({ period }) => {
      const p = PERIOD_MAP[String(period).toLowerCase()] || "month";
      const res = await api.get("/accounting/revenue", { period: p });
      if (res.error) return `Could not fetch revenue: ${res.error}`;
      const rows = asList(res);
      if (rows.length) {
        // controller returns [{ _id: {year, month?, week?, day?}, revenue, count }]
        const lines = rows.map((r) => {
          const id = r._id || {};
          const pad = (n) => String(n).padStart(2, "0");
          const label =
            id.day != null ? `${id.year}-${pad(id.month)}-${pad(id.day)}`
            : id.week != null ? `${id.year} week ${id.week}`
            : id.month != null ? `${id.year}-${pad(id.month)}`
            : JSON.stringify(id);
          return `  • ${label}: ${r.revenue ?? 0} (${r.count ?? 0} paid invoice(s))`;
        });
        return `Revenue Overview (${period}):\n` + lines.join("\n");
      }
      const data = res?.data ?? res;
      if (Array.isArray(data)) return `Revenue Overview (${period}):\n  No paid revenue recorded in this period.`;
      return `Revenue Overview (${period}):\n` + flatOrRaw(data);
    }
  ),

  defineTool(
    "get_all_invoices",
    `List all invoices for the business.
Inputs:
  page   — page number (default 1)
  limit  — results per page (default 20)
  status — optional filter: 'paid', 'unpaid', 'overdue'
Use for 'show invoices', 'list unpaid invoices', 'overdue invoices'.`,
    { page: { default: "1" }, limit: { default: "20" }, status: { default: "" } },
    async ({ page, limit, status }) => {
      const params = { page, limit };
      if (status) params.status = STATUS_MAP[String(status).toLowerCase()] || String(status).toLowerCase();
      const res = await api.get("/accounting", params);
      if (res.error) return `Could not fetch invoices: ${res.error}`;
      const invoices = asList(res, "invoices");
      if (!invoices.length) return `No invoices found${status ? " with status: " + status : ""}.`;
      const lines = invoices.map(
        (inv, i) =>
          `${i + 1}. ID: ${inv._id || "N/A"} | Customer: ${invCustomer(inv)} | Amount: ${invAmount(inv)}` +
          ` | Status: ${upper(inv.status)} | Due: ${fmtDate(inv.dueDate)} | Created: ${fmtDate(inv.createdAt)}`
      );
      return `Invoices (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_invoice_by_id",
    "Get full details of one invoice.\nInput: invoice_id — MongoDB _id.",
    { invoice_id: { required: true } },
    async ({ invoice_id }) => {
      const res = await api.get(`/accounting/${invoice_id}`);
      if (res.error) return `Could not fetch invoice: ${res.error}`;
      const inv = asObj(res);
      // Accounting model has no line items; it has a single description + amount
      const items = Array.isArray(inv.items) && inv.items.length
        ? inv.items.map((it) => `    - ${it.description || "N/A"} x${it.quantity ?? 1} @ ${it.amount ?? "N/A"}`)
        : inv.description
          ? [`    - ${inv.description}`]
          : ["    None"];
      return (
        `Invoice Details:\n` +
        `  ID          : ${inv._id || "N/A"}\n` +
        `  Invoice No  : ${inv.transaction_id || "N/A"}\n` +
        `  Customer    : ${invCustomer(inv)}\n` +
        `  Total       : ${invAmount(inv)}\n` +
        `  Status      : ${upper(inv.status)}\n` +
        `  Created     : ${fmtDate(inv.createdAt)}\n` +
        `  Due Date    : ${fmtDate(inv.dueDate)}\n` +
        `  Items:\n` + items.join("\n")
      );
    }
  ),

  defineTool(
    "create_invoice",
    `Create a new invoice for a customer.
Inputs:
  customer_id      — MongoDB _id of the customer
  item_description — what the invoice is for e.g. 'Haircut', 'Service A'
  item_amount      — price per unit e.g. '100'
  item_quantity    — number of units (default 1)
  due_date         — YYYY-MM-DD (optional)`,
    {
      customer_id: { required: true },
      item_description: { required: true },
      item_amount: { required: true },
      item_quantity: { default: "1" },
      due_date: { default: "" },
    },
    async ({ customer_id, item_description, item_amount, item_quantity, due_date }) => {
      const unit = parseFloat(item_amount);
      const qty = parseInt(item_quantity, 10) || 1;
      if (!Number.isFinite(unit)) return `Invalid item_amount '${item_amount}'. Please provide a number.`;
      const total = unit * qty;
      // fixed: python sent { customerId, items:[...] }; controller reads customer_id, amount, description, dueDate
      const body = {
        customer_id,
        amount: total,
        description: qty > 1 ? `${item_description} x${qty} @ ${unit}` : item_description,
        type: "invoice",
      };
      if (due_date) body.dueDate = due_date;
      const res = await api.post("/accounting", body);
      if (res.error) return `Failed to create invoice: ${res.error}`;
      const data = asObj(res);
      return (
        `Invoice created!\n` +
        `  ID       : ${data._id || "N/A"}\n` +
        `  Customer : ${customer_id}\n` +
        `  Item     : ${item_description} x${qty}\n` +
        `  Total    : ${total}\n` +
        `  Due Date : ${due_date || "Not set"}\n` +
        `  Status   : ${upper(data.status || "pending")}`
      );
    }
  ),

  defineTool(
    "update_invoice",
    `Update an existing invoice.
Input: invoice_id (required). Then any of: due_date (YYYY-MM-DD), status.
Note: settlement states (paid/cancelled) are provider-owned; only 'pending' is accepted for status.`,
    { invoice_id: { required: true }, due_date: { default: "" }, status: { default: "" } },
    async ({ invoice_id, due_date, status }) => {
      const body = {};
      if (due_date) body.dueDate = due_date;
      if (status) body.status = STATUS_MAP[String(status).toLowerCase()] || String(status).toLowerCase();
      if (!Object.keys(body).length) return "Please provide at least one field to update (due_date or status).";
      const res = await api.put(`/accounting/${invoice_id}`, body);
      if (res.error) return `Failed to update invoice: ${res.error}`;
      return `Invoice ${invoice_id} updated.\nFields changed: ${Object.keys(body).join(", ")}`;
    }
  ),

  defineTool(
    "delete_invoice",
    "Delete an invoice permanently. ALWAYS confirm before calling.\nInput: invoice_id.",
    { invoice_id: { required: true } },
    async ({ invoice_id }) => {
      const res = await api.del(`/accounting/${invoice_id}`);
      if (res.error) return `Failed to delete invoice: ${res.error}`;
      return `Invoice ${invoice_id} has been deleted permanently.`;
    }
  ),

  defineTool(
    "record_invoice_payment",
    `Record a payment against an invoice and mark it as paid.
Inputs:
  invoice_id     — MongoDB _id of the invoice
  amount         — amount being paid e.g. '200'
  payment_method — 'cash', 'card', 'bank_transfer', 'mobile_banking' (default: cash)
  payment_date   — YYYY-MM-DD (optional, defaults to today)`,
    {
      invoice_id: { required: true },
      amount: { required: true },
      payment_method: { default: "cash" },
      payment_date: { default: "" },
    },
    // not available: PATCH /accounting/:id/pay is hard-blocked (409) by legacyAccounting middleware.
    // The replacement (/business/finance/invoices/:id/cash) works on a different invoice model and
    // requires fresh re-authentication + receipt evidence, so the agent cannot call it.
    async ({ invoice_id }) =>
      `Recording payments is not available through Kora yet. Invoice ${invoice_id} was NOT changed.\n` +
      `Payments must be recorded via a verified card payment or the audited cash-payment flow in the Accounting dashboard.`
  ),

  defineTool(
    "get_earnings_dashboard",
    `Get the earnings dashboard — total earnings, commissions, payouts.
No input needed. Use for 'earnings overview', 'how much have we earned', 'show earnings', 'revenue summary'.`,
    {},
    async () => {
      const res = await api.get("/earnings/dashboard");
      if (res.error) return `Could not fetch earnings dashboard: ${res.error}`;
      return "Earnings Dashboard:\n" + flatOrRaw(asObj(res));
    }
  ),

  defineTool(
    "get_payouts",
    `Get payout history for the business.
Inputs: page (default 1), limit (default 20).
Use for 'show payouts', 'payout history', 'when was last payout'.`,
    { page: { default: "1" }, limit: { default: "20" } },
    async ({ page, limit }) => {
      // controller ignores page/limit (returns latest 20 paid earnings); sent anyway for parity
      const res = await api.get("/earnings/payouts", { page, limit });
      if (res.error) return `Could not fetch payouts: ${res.error}`;
      const payouts = asList(res, "payouts");
      if (!payouts.length) return "No payout records found.";
      const lines = payouts.map(
        (p, i) =>
          `  ${i + 1}. Amount: ${p.commission ?? p.amount ?? "N/A"} | Method: ${p.paymentMethod || "N/A"}` +
          ` | Date: ${fmtDate(p.paidAt || p.createdAt)} | Status: ${upper(p.status)} | ID: ${p._id || "N/A"}`
      );
      return `Payouts (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "request_withdrawal",
    `Request a withdrawal / payout to a bank account.
Inputs:
  amount         — amount to withdraw e.g. '500'
  account_number — bank account number
  bank_name      — name of the bank e.g. 'Dutch Bangla Bank'
Note: the backend withdraws ALL pending earnings at once.`,
    { amount: { required: true }, account_number: { required: true }, bank_name: { required: true } },
    async ({ amount, account_number, bank_name }) => {
      // controller ignores the body and withdraws all pending earnings; body kept for parity
      const res = await api.post("/earnings/withdraw", {
        amount: parseFloat(amount),
        bankDetails: { accountNumber: account_number, bankName: bank_name },
      });
      if (res.error) return `Withdrawal request failed: ${res.error}`;
      const data = asObj(res);
      return (
        `Withdrawal requested!\n` +
        `  Amount  : ${data.withdrawnAmount ?? amount}${data.count != null ? ` (${data.count} pending earning(s))` : ""}\n` +
        `  Bank    : ${bank_name}\n` +
        `  Account : ${account_number}\n` +
        `  Status  : PENDING`
      );
    }
  ),
];
