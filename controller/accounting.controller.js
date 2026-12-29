import mongoose from "mongoose";
import httpStatus from "http-status";
import Accounting from "../model/accounting.model.js";
import Customer from "../model/customer.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { uniqueTransactionId } from "../utils/commonMethod.js";
import { logAudit } from "../utils/novyaHelpers.js";

// Money owed to or received by the business; expenses and refunds are not income.
const INCOME = ["invoice", "payment"];

// ─── getAccountingDashboard ───────────────────────────────────────────────────
export const getAccountingDashboard = catchAsync(async (req, res) => {
  const ownerId = req.user._id;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - 7);

  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  const [revenueToday, revenueWeek, revenueMonth, outstanding] =
    await Promise.all([
      Accounting.aggregate([
        {
          $match: {
            owner_id: ownerId,
            type: { $in: INCOME },
            status: "paid",
            transaction_date: { $gte: today, $lte: todayEnd },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Accounting.aggregate([
        {
          $match: {
            owner_id: ownerId,
            type: { $in: INCOME },
            status: "paid",
            transaction_date: { $gte: weekStart },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Accounting.aggregate([
        {
          $match: {
            owner_id: ownerId,
            type: { $in: INCOME },
            status: "paid",
            transaction_date: { $gte: monthStart },
          },
        },
        { $group: { _id: null, total: { $sum: "$amount" } } },
      ]),
      Accounting.aggregate([
        {
          $match: {
            owner_id: ownerId,
            type: "invoice",
            status: { $in: ["pending", "overdue"] },
          },
        },
        {
          $group: {
            _id: null,
            total: { $sum: "$amount" },
            count: { $sum: 1 },
          },
        },
      ]),
    ]);

  // Payment overview breakdown
  const paymentBreakdown = await Accounting.aggregate([
    { $match: { owner_id: ownerId, type: { $in: INCOME } } },
    { $group: { _id: "$status", total: { $sum: "$amount" } } },
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Accounting dashboard fetched",
    data: {
      revenueToday: revenueToday[0]?.total || 0,
      revenueWeek: revenueWeek[0]?.total || 0,
      revenueMonth: revenueMonth[0]?.total || 0,
      outstandingAmount: outstanding[0]?.total || 0,
      outstandingCount: outstanding[0]?.count || 0,
      paymentBreakdown,
    },
  });
});

// ─── getAllInvoices ────────────────────────────────────────────────────────────
export const getAllInvoices = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status, type, startDate, endDate, search } = req.query;

  const filter = { owner_id: req.user._id };
  if (status) filter.status = status;
  if (type) filter.type = type;
  if (startDate && endDate) {
    filter.transaction_date = {
      $gte: new Date(startDate),
      $lte: new Date(endDate),
    };
  }

  if (search) {
    const searchRegex = new RegExp(search, "i");
    const matchingCustomers = await Customer.find({
      $or: [
        { name: searchRegex },
        { email: searchRegex },
        { phone: searchRegex },
      ],
    }).select("_id");

    const customerIds = matchingCustomers.map((customer) => customer._id);

    filter.$or = [
      { transaction_id: searchRegex },
      { description: searchRegex },
      { customer_id: { $in: customerIds } },
    ];
  }

  const skip = (Number(page) - 1) * Number(limit);
  const [invoices, total] = await Promise.all([
    Accounting.find(filter)
      .populate("customer_id", "name email phone")
      .populate("appointment_id", "appointmentDate startTime endTime status")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Accounting.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Invoices fetched successfully",
    data: invoices,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── getInvoiceById ───────────────────────────────────────────────────────────
export const getInvoiceById = catchAsync(async (req, res) => {
  const invoice = await Accounting.findById(req.params.id)
    .populate("customer_id", "name email phone")
    .populate("appointment_id");
  if (!invoice) throw new AppError(404, "Invoice not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Invoice fetched successfully",
    data: invoice,
  });
});

// ─── createInvoice ────────────────────────────────────────────────────────────
export const createInvoice = catchAsync(async (req, res) => {
  const { customer_id, amount, type, dueDate, description, appointment_id } =
    req.body;

  const invoice = await Accounting.create({
    transaction_id: uniqueTransactionId(),
    owner_id: req.user._id,
    customer_id,
    amount,
    type: type || "invoice",
    dueDate,
    description,
    appointment_id: appointment_id || null,
  });

  // Update customer total spend (a refund gives money back)
  if (customer_id && invoice.type !== "expense") {
    await Customer.findByIdAndUpdate(customer_id, {
      $inc: { totalSpend: invoice.type === "refund" ? -invoice.amount : invoice.amount },
    });
  }

  sendResponse(res, {
    statusCode: 201,
    success: true,
    message: "Invoice created successfully",
    data: invoice,
  });
});

// ─── updateInvoice ────────────────────────────────────────────────────────────
export const updateInvoice = catchAsync(async (req, res) => {
  const { amount, status, dueDate, description } = req.body;

  const invoice = await Accounting.findByIdAndUpdate(
    req.params.id,
    { amount, status, dueDate, description },
    { returnDocument: 'after', runValidators: true }
  );
  if (!invoice) throw new AppError(404, "Invoice not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Invoice updated successfully",
    data: invoice,
  });
});

// ─── deleteInvoice ────────────────────────────────────────────────────────────
export const deleteInvoice = catchAsync(async (req, res) => {
  const invoice = await Accounting.findByIdAndDelete(req.params.id);
  if (!invoice) throw new AppError(404, "Invoice not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Invoice deleted successfully",
    data: null,
  });
});

// ─── recordPayment ────────────────────────────────────────────────────────────
// Cash / manual settlement of an open invoice. Audited: needs a recent sign-in,
// explicit confirmation, the receipt number and the exact invoice amount.
export const recordPayment = catchAsync(async (req, res) => {
  const { confirm, amount } = req.body || {};
  const receiptNo = typeof req.body?.receiptNo === "string" ? req.body.receiptNo.trim() : "";
  if (confirm !== true || !receiptNo || receiptNo.length > 100) {
    throw new AppError(400, "Confirmation and a receipt number are required to record a payment");
  }
  const current = await Accounting.findOne({ _id: req.params.id, owner_id: req.user._id });
  if (!current) throw new AppError(404, "Invoice not found");
  if (current.type !== "invoice") throw new AppError(409, "Only invoices can be marked as paid");
  if (!["pending", "overdue"].includes(current.status)) throw new AppError(409, "This invoice is not open");
  if (Number(amount) !== current.amount) throw new AppError(400, "The amount must equal the invoice amount");

  const invoice = await Accounting.findOneAndUpdate(
    { _id: current._id, owner_id: req.user._id, status: { $in: ["pending", "overdue"] } },
    { status: "paid", transaction_date: new Date() },
    { returnDocument: 'after' }
  );
  if (!invoice) throw new AppError(409, "Invoice already settled");
  await logAudit(req, {
    action: "Invoice payment recorded",
    category: "finance",
    entityType: "Accounting",
    entityId: invoice._id,
    entityName: invoice.transaction_id || "",
    before: { status: current.status },
    after: { status: "paid" },
    meta: { method: "cash", receiptNo, amount: invoice.amount },
  });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Payment recorded successfully",
    data: invoice,
  });
});

// ─── getRevenueOverview ───────────────────────────────────────────────────────
export const getRevenueOverview = catchAsync(async (req, res) => {
  const { period = "month" } = req.query;

  let groupFormat;
  let startDate;

  const now = new Date();

  if (period === "day") {
    startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
    groupFormat = {
      year: { $year: "$transaction_date" },
      month: { $month: "$transaction_date" },
      day: { $dayOfMonth: "$transaction_date" },
    };
  } else if (period === "week") {
    startDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 84);
    groupFormat = {
      year: { $year: "$transaction_date" },
      week: { $isoWeek: "$transaction_date" },
    };
  } else {
    startDate = new Date(now.getFullYear() - 1, now.getMonth(), 1);
    groupFormat = {
      year: { $year: "$transaction_date" },
      month: { $month: "$transaction_date" },
    };
  }

  const data = await Accounting.aggregate([
    {
      $match: {
        owner_id: req.user._id,
        type: { $in: INCOME },
        status: "paid",
        transaction_date: { $gte: startDate },
      },
    },
    {
      $group: {
        _id: groupFormat,
        revenue: { $sum: "$amount" },
        count: { $sum: 1 },
      },
    },
    { $sort: { "_id.year": 1, "_id.month": 1, "_id.day": 1 } },
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Revenue overview fetched",
    data,
  });
});

// ─── exportInvoices ───────────────────────────────────────────────────────────
export const exportInvoices = catchAsync(async (req, res) => {
  const invoices = await Accounting.find({ owner_id: req.user._id })
    .populate("customer_id", "name email")
    .sort({ createdAt: -1 })
    .lean();

  // Build CSV
  const header = "Invoice ID,Customer,Amount,Status,Due Date,Created\n";
  const rows = invoices
    .map(
      (inv) =>
        `${inv.transaction_id},${inv.customer_id?.name || ""},${inv.amount},${inv.status},${inv.dueDate ? new Date(inv.dueDate).toLocaleDateString() : ""},${new Date(inv.createdAt).toLocaleDateString()}`
    )
    .join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader("Content-Disposition", "attachment; filename=invoices.csv");
  res.send(header + rows);
});
