import mongoose from "mongoose";
import httpStatus from "http-status";
import Earning from "../model/earning.model.js";
import Lead from "../model/lead.model.js";
import Subscription from "../model/subscription.model.js";
import SubscriptionPlan from "../model/subscriptionPlan.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

const growthPercent = (current = 0, previous = 0) => {
  if (!previous) return current > 0 ? 100 : 0;
  return Number((((current - previous) / previous) * 100).toFixed(1));
};

const sourceLabel = (source = "other") =>
  String(source)
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

// ─── getEarningsDashboard ─────────────────────────────────────────────────────
export const getEarningsDashboard = catchAsync(async (req, res) => {
  const partnerId = req.user._id;

  const monthStart = new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    1
  );
  const lastMonthStart = new Date(
    new Date().getFullYear(),
    new Date().getMonth() - 1,
    1
  );

  const [totalEarnings, thisMonth, lastMonth, pendingPayout, avgCommission] =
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
        {
          $match: {
            partner_id: partnerId,
            createdAt: { $gte: lastMonthStart, $lt: monthStart },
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
  const [earningsTrendRows, convertedLeadTrendRows] = await Promise.all([
    Earning.aggregate([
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
    ]),
    Lead.aggregate([
      {
        $match: {
          owner_id: partnerId,
          converted_to_customer_id: { $ne: null },
          updatedAt: { $gte: thirtyDaysAgo },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: "$updatedAt" },
            month: { $month: "$updatedAt" },
            day: { $dayOfMonth: "$updatedAt" },
          },
          leads: { $sum: 1 },
        },
      },
      { $sort: { "_id.year": 1, "_id.month": 1, "_id.day": 1 } },
    ]),
  ]);

  const trendMap = new Map();
  const trendKey = (id) => `${id.year}-${id.month}-${id.day}`;
  earningsTrendRows.forEach((row) => {
    trendMap.set(trendKey(row._id), { ...row, leads: 0 });
  });
  convertedLeadTrendRows.forEach((row) => {
    const key = trendKey(row._id);
    const existing = trendMap.get(key) || {
      _id: row._id,
      commission: 0,
      deals: 0,
      leads: 0,
    };
    existing.leads = row.leads;
    trendMap.set(key, existing);
  });
  const earningsOverTime = Array.from(trendMap.values()).sort((a, b) => {
    const ad = new Date(a._id.year, a._id.month - 1, a._id.day).getTime();
    const bd = new Date(b._id.year, b._id.month - 1, b._id.day).getTime();
    return ad - bd;
  });

  const [
    totalLeads,
    convertedLeads,
    sourceRows,
    activeSubscriptions,
    commissionPlans,
    partnerEarnings,
  ] = await Promise.all([
    Lead.countDocuments({ owner_id: partnerId }),
    Lead.countDocuments({
      owner_id: partnerId,
      converted_to_customer_id: { $ne: null },
    }),
    Lead.aggregate([
      { $match: { owner_id: partnerId } },
      {
        $group: {
          _id: "$source",
          leads: { $sum: 1 },
          customers: {
            $sum: {
              $cond: [{ $ne: ["$converted_to_customer_id", null] }, 1, 0],
            },
          },
          revenue: { $sum: "$estimatedValue" },
          convertedCustomerIds: { $push: "$converted_to_customer_id" },
        },
      },
      { $sort: { customers: -1, leads: -1 } },
    ]),
    Subscription.find({
      referredByPartner_id: partnerId,
      status: "active",
    })
      .populate("owner_id", "name email")
      .populate("plan_id", "name slug monthlyPrice partnerCommission")
      .lean(),
    SubscriptionPlan.find({ isActive: true })
      .select("name slug monthlyPrice partnerCommission sortOrder")
      .sort({ sortOrder: 1, monthlyPrice: 1 })
      .lean(),
    Earning.find({ partner_id: partnerId }).select("customer_id amount commission").lean(),
  ]);

  const sourceAnalytics = sourceRows.map((row) => {
    const customerIds = new Set(
      (row.convertedCustomerIds || [])
        .filter(Boolean)
        .map((id) => String(id))
    );
    const relatedEarnings = partnerEarnings.filter((earning) =>
      customerIds.has(String(earning.customer_id || ""))
    );

    return {
      source: row._id || "other",
      label: sourceLabel(row._id || "other"),
      leads: row.leads || 0,
      customers: row.customers || 0,
      revenue:
        relatedEarnings.reduce((sum, earning) => sum + (earning.amount || 0), 0) ||
        row.revenue ||
        0,
      commission: relatedEarnings.reduce(
        (sum, earning) => sum + (earning.commission || 0),
        0
      ),
      conversionRate: row.leads ? Number(((row.customers / row.leads) * 100).toFixed(1)) : 0,
    };
  });

  const forecastMap = new Map();
  activeSubscriptions.forEach((subscription) => {
    const plan = subscription.plan_id;
    const key = String(plan?._id || "unknown");
    const current = forecastMap.get(key) || {
      planId: key,
      plan: plan?.name || "Unknown plan",
      slug: plan?.slug || "",
      customers: 0,
      monthlySubscriptionValue: 0,
      monthlyCommission: plan?.partnerCommission || 0,
      projectedMonthly: 0,
    };
    current.customers += 1;
    current.monthlySubscriptionValue += subscription.amount || plan?.monthlyPrice || 0;
    current.projectedMonthly += plan?.partnerCommission || 0;
    forecastMap.set(key, current);
  });

  const forecast = Array.from(forecastMap.values());
  const projectedMonthly = forecast.reduce(
    (sum, row) => sum + row.projectedMonthly,
    0
  );
  const currentMonthTotal = thisMonth[0]?.total || 0;
  const lastMonthTotal = lastMonth[0]?.total || 0;
  const pendingTotal = pendingPayout[0]?.total || 0;
  const avgCommissionValue = avgCommission[0]?.avg || 0;
  const totalEarningsValue = totalEarnings[0]?.total || 0;
  const conversionRate = totalLeads
    ? Number(((convertedLeads / totalLeads) * 100).toFixed(1))
    : 0;

  const insights = [];
  if (currentMonthTotal || lastMonthTotal) {
    const diff = currentMonthTotal - lastMonthTotal;
    insights.push({
      type: "growth",
      title: "Monthly earnings",
      message:
        diff >= 0
          ? `You earned €${diff.toLocaleString("en-US")} more than last month.`
          : `You earned €${Math.abs(diff).toLocaleString("en-US")} less than last month.`,
      value: diff,
    });
  }
  const bestSource = [...sourceAnalytics].sort(
    (a, b) => b.customers - a.customers
  )[0];
  if (bestSource?.customers) {
    insights.push({
      type: "source",
      title: "Best source",
      message: `${bestSource.label} generated ${bestSource.customers} converted customer${bestSource.customers === 1 ? "" : "s"}.`,
      value: bestSource.customers,
    });
  }
  const qualifiedLeads = await Lead.countDocuments({
    owner_id: partnerId,
    status: "qualified",
    converted_to_customer_id: null,
  });
  if (qualifiedLeads) {
    insights.push({
      type: "opportunity",
      title: "Opportunity",
      message: `Follow up with ${qualifiedLeads} qualified lead${qualifiedLeads === 1 ? "" : "s"} to increase earnings.`,
      value: qualifiedLeads,
    });
  }

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Earnings dashboard fetched",
    data: {
      totalEarnings: totalEarningsValue,
      thisMonth: currentMonthTotal,
      lastMonth: lastMonthTotal,
      pendingPayout: pendingTotal,
      avgCommission: avgCommissionValue,
      activeCustomers: activeSubscriptions.length,
      conversionRate,
      growth: {
        totalEarnings: 0,
        thisMonth: growthPercent(currentMonthTotal, lastMonthTotal),
        pendingPayout: 0,
        avgCommission: 0,
        conversionRate: 0,
      },
      earningsOverTime,
      sourceAnalytics,
      forecast,
      projectedMonthly,
      commissionPlans: commissionPlans.map((plan) => ({
        id: plan._id,
        name: plan.name,
        slug: plan.slug,
        monthlyPrice: plan.monthlyPrice || 0,
        partnerCommission: plan.partnerCommission || 0,
      })),
      insights,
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
      .populate("plan_id", "name slug monthlyPrice partnerCommission")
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
  const earning = await Earning.findOne({ _id: req.params.id, ...(req.user.role === "admin" ? {} : { partner_id: req.user._id }) })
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
  const { partner_id, deal_id, customer_id, plan_id, amount, commission, commissionRate } =
    req.body;

  const earning = await Earning.create({
    partner_id,
    deal_id,
    customer_id,
    plan_id,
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
