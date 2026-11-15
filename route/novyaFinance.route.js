import express from "express";
import * as f from "../controller/novyaFinance.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
const r = express.Router();
r.use((req,res,next)=>req.method==='GET'?requirePermission('finance.read')(req,res,next):next());
const fin = requirePermission("finance.write");

r.get("/overview", f.financeOverview);

r.get("/bank-accounts", f.bankList);
r.post("/bank-accounts", fin, f.bankCreate);
r.get("/bank-accounts/:id", f.bankGet);
r.patch("/bank-accounts/:id", fin, f.bankUpdate);
r.delete("/bank-accounts/:id", fin, f.bankDelete);
r.post("/bank-accounts/:id/reconnect", fin, f.bankReconnect);

r.get("/transactions", f.txnList);
r.post("/transactions", fin, f.txnCreate);
r.post("/transactions/auto-categorize", fin, f.autoCategorize);
r.post("/transactions/reconcile", fin, f.reconcile);
r.get("/transactions/:id", f.txnGet);
r.patch("/transactions/:id", fin, f.txnUpdate);
r.delete("/transactions/:id", fin, f.txnDelete);

r.get("/revenue", f.revenueOverview);
r.get("/payments", f.paymentsList);
r.get("/refunds", f.refundList);
r.post("/refunds", fin, f.refundRequest);
r.get("/refunds/:id", f.refundGet);

r.get("/expenses", f.expenseList);
r.post("/expenses", fin, f.expenseCreate);
r.get("/expenses/:id", f.expenseGet);
r.patch("/expenses/:id", fin, f.expenseUpdate);
r.delete("/expenses/:id", fin, f.expenseDelete);
r.post("/expenses/:id/approve", requirePermission("finance.approve"), f.expenseApprove);

r.get("/payouts", f.payoutList);
r.post("/payouts/generate", requirePermission("finance.payouts.manage"), f.payoutGenerate);
r.get("/payouts/:id", f.payoutGet);
r.post("/payouts/:id/schedule", requirePermission("finance.payouts.manage"), f.payoutSchedule);
r.post("/payouts/:id/hold", requirePermission("finance.payouts.manage"), f.payoutHold);

r.get("/reports/profit-loss", f.profitLoss);
r.get("/reports/cash-flow", f.cashFlowReport);
r.get("/reports/revenue", f.revenueReport);
r.get("/reports/expenses", f.expensesReport);
r.get("/reports/tax-summary", f.taxSummary);
r.get("/periods/:period", f.periodGet);
r.post("/periods/:period/close", requirePermission("finance.close"), f.periodClose);
export default r;
