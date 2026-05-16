import mongoose from "mongoose";
import httpStatus from "http-status";
import Earning from "../model/earning.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

// ─── getEarningsDashboard ─────────────────────────────────────────────────────
export const getEarningsDashboard = catchAsync(async (req, res) => {
  const partnerId = req.user._id;

  const monthStart = new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    1
  );

  const [totalEarnings, thisMonth, pendingPayout, avgCommission] =
    await Promise.all([
      Earning.aggregate([
        { $match: { partner_id: partnerId } },
        { $group: { _id: null, total: { $sum: "$commission" } } },
      ]),
      Earning.aggregate([
        {
          $match: {
            partner_id: partnerId,
            createdAt: { $gte: monthStart },
          },
        },
        { $group: { _id: null, total: { $sum: "$commission" } } },
      ]),
      Earning.aggregate([
        { $match: { partner_id: partnerId, status: "pending" } },
        { $group: { _id: null, total: { $sum: "$commission" } } },
      ]),
      Earning.aggregate([
        { $match: { partner_id: partnerId } },
        { $group: { _id: null, avg: { $avg: "$commission" } } },
      ]),
    ]);

  // Earnings over time (last 30 days)
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const earningsOverTime = await Earning.aggregate([
    {
      $match: {
        partner_id: partnerId,
        createdAt: { $gte: thirtyDaysAgo },
      },
    },
    {
      $group: {
        _id: {
          year: { $year: "$createdAt" },
          month: { $month: "$createdAt" },
          day: { $dayOfMonth: "$createdAt" },
        },
        commission: { $sum: "$commission" },
        deals: { $sum: 1 },
      },
    },
    { $sort: { "_id.year": 1, "_id.month": 1, "_id.day": 1 } },
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Earnings dashboard fetched",
    data: {
      totalEarnings: totalEarnings[0]?.total || 0,
      thisMonth: thisMonth[0]?.total || 0,
      pendingPayout: pendingPayout[0]?.total || 0,
      avgCommission: avgCommission[0]?.avg || 0,
      earningsOverTime,
    },
  });
});

// ─── getAllDealsEarnings ───────────────────────────────────────────────────────
export const getAllDealsEarnings = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status } = req.query;

  const filter = { partner_id: req.user._id };
  if (status) filter.status = status;

  const skip = (Number(page) - 1) * Number(limit);
  const [earnings, total] = await Promise.all([
    Earning.find(filter)
      .populate("deal_id", "amount commissionRate closedAt")
      .populate("customer_id", "name email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Earning.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Earnings fetched",
    data: earnings,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── getEarningById ───────────────────────────────────────────────────────────
export const getEarningById = catchAsync(async (req, res) => {
  const earning = await Earning.findById(req.params.id)
    .populate("deal_id")
    .populate("customer_id", "name email");
  if (!earning) throw new AppError(404, "Earning not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Earning fetched",
    data: earning,
  });
});

// ─── recordEarning (internal / admin) ────────────────────────────────────────
export const recordEarning = catchAsync(async (req, res) => {
  const { partner_id, deal_id, customer_id, amount, commission, commissionRate } =
    req.body;

  const earning = await Earning.create({
    partner_id,
    deal_id,
    customer_id,
    amount,
    commission,
    commissionRate,
    status: "pending",
  });

  sendResponse(res, {
    statusCode: 201,
    success: true,
    message: "Earning recorded",
    data: earning,
  });
});

// ─── getPayouts ───────────────────────────────────────────────────────────────
export const getPayouts = catchAsync(async (req, res) => {
  const earnings = await Earning.find({
    partner_id: req.user._id,
    status: "paid",
  })
    .sort({ paidAt: -1 })
    .limit(20);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Payouts fetched",
    data: earnings,
  });
});

// ─── requestWithdrawal ────────────────────────────────────────────────────────
export const requestWithdrawal = catchAsync(async (req, res) => {
  const pending = await Earning.find({
    partner_id: req.user._id,
    status: "pending",
  });

  if (pending.length === 0)
    throw new AppError(400, "No pending earnings to withdraw");

  const totalAmount = pending.reduce((s, e) => s + e.commission, 0);

  // Mark all pending as paid
  await Earning.updateMany(
    { partner_id: req.user._id, status: "pending" },
    { status: "paid", paidAt: new Date() }
  );

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Withdrawal requested successfully",
    data: { withdrawnAmount: totalAmount, count: pending.length },
  });
});

// ─── exportEarningsReport ─────────────────────────────────────────────────────
export const exportEarningsReport = catchAsync(async (req, res) => {
  const earnings = await Earning.find({ partner_id: req.user._id })
    .populate("customer_id", "name")
    .sort({ createdAt: -1 })
    .lean();

  const header = "Date,Customer,Deal Amount,Commission Rate,Commission,Status\n";
  const rows = earnings
    .map(
      (e) =>
        `${new Date(e.createdAt).toLocaleDateString()},${e.customer_id?.name || ""},${e.amount},${e.commissionRate}%,${e.commission},${e.status}`
    )
    .join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader(
    "Content-Disposition",
    "attachment; filename=earnings-report.csv"
  );
  res.send(header + rows);
});
