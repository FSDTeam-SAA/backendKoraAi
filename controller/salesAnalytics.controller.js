import mongoose from "mongoose";
import httpStatus from "http-status";
import Lead from "../model/lead.model.js";
import Deal from "../model/deal.model.js";
import Customer from "../model/customer.model.js";
import SalePartner from "../model/salePartner.model.js";
import Territory from "../model/territory.model.js";
import Earning from "../model/earning.model.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

// ─── getAdminAnalyticsDashboard ───────────────────────────────────────────────
export const getAdminAnalyticsDashboard = catchAsync(async (req, res) => {
  const [
    totalRevenue,
    conversionData,
    leadsToCustomers,
    avgDealValue,
  ] = await Promise.all([
    Deal.aggregate([
      { $match: { status: "won" } },
      { $group: { _id: null, total: { $sum: "$amount" } } },
    ]),
    Lead.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          won: { $sum: { $cond: [{ $eq: ["$status", "won"] }, 1, 0] } },
        },
      },
    ]),
    Lead.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Deal.aggregate([
      { $match: { status: "won" } },
      { $group: { _id: null, avg: { $avg: "$amount" } } },
    ]),
  ]);

  const convRate =
    conversionData[0]?.total > 0
      ? ((conversionData[0].won / conversionData[0].total) * 100).toFixed(1)
      : 0;

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Admin analytics dashboard fetched",
    data: {
      totalRevenue: totalRevenue[0]?.total || 0,
      conversionRate: Number(convRate),
      avgDealValue: avgDealValue[0]?.avg || 0,
      leadsFunnel: leadsToCustomers,
    },
  });
});

// ─── getRevenueByPeriod ───────────────────────────────────────────────────────
export const getRevenueByPeriod = catchAsync(async (req, res) => {
  const { period = "30d", partner_id, territory_id } = req.query;

  const days = period === "7d" ? 7 : period === "90d" ? 90 : 30;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

  const matchStage = {
    status: "won",
    closedAt: { $gte: startDate },
  };
  if (partner_id) matchStage.partner_id = partner_id;

  const data = await Deal.aggregate([
    { $match: matchStage },
    {
      $group: {
        _id: {
          year: { $year: "$closedAt" },
          month: { $month: "$closedAt" },
          day: { $dayOfMonth: "$closedAt" },
        },
        revenue: { $sum: "$amount" },
        deals: { $sum: 1 },
      },
    },
    { $sort: { "_id.year": 1, "_id.month": 1, "_id.day": 1 } },
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Revenue by period fetched",
    data,
  });
});

// ─── getPartnerPerformanceTable ────────────────────────────────────────────────
export const getPartnerPerformanceTable = catchAsync(async (req, res) => {
  const partners = await SalePartner.find()
    .populate("userId", "name email profileImage")
    .populate("territory_id", "name")
    .sort({ totalEarnings: -1 });

  const enriched = await Promise.all(
    partners.map(async (p) => {
      const [leads, deals, revenue] = await Promise.all([
        Lead.countDocuments({ owner_id: p.userId }),
        Deal.countDocuments({ partner_id: p.userId, status: "won" }),
        Deal.aggregate([
          { $match: { partner_id: p.userId, status: "won" } },
          { $group: { _id: null, total: { $sum: "$amount" } } },
        ]),
      ]);

      const totalLeads = await Lead.countDocuments({ owner_id: p.userId });
      const wonLeads = await Lead.countDocuments({
        owner_id: p.userId,
        status: "won",
      });
      const convRate =
        totalLeads > 0 ? ((wonLeads / totalLeads) * 100).toFixed(1) : 0;

      return {
        partner: p,
        leads,
        dealsWon: deals,
        revenue: revenue[0]?.total || 0,
        conversionRate: Number(convRate),
      };
    })
  );

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Partner performance table fetched",
    data: enriched,
  });
});

// ─── getTerritoryPerformance ──────────────────────────────────────────────────
export const getTerritoryPerformance = catchAsync(async (req, res) => {
  const territories = await Territory.find().populate(
    "assigned_partner_id",
    "name email"
  );

  const enriched = await Promise.all(
    territories.map(async (t) => {
      const leads = await Lead.countDocuments({ territory_id: t._id });
      const customers = await Customer.countDocuments({
        partner_id: t.assigned_partner_id,
      });
      return {
        territory: t,
        leads,
        customers,
        revenue: t.totalRevenue,
      };
    })
  );

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Territory performance fetched",
    data: enriched,
  });
});

// ─── getSalesFunnel ────────────────────────────────────────────────────────────
export const getSalesFunnel = catchAsync(async (req, res) => {
  const funnel = await Lead.aggregate([
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);

  const order = ["new", "contacted", "qualified", "proposal", "won", "lost"];
  const sorted = order.map((status) => ({
    status,
    count: funnel.find((f) => f._id === status)?.count || 0,
  }));

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Sales funnel fetched",
    data: sorted,
  });
});

// ─── getTopPerformers ─────────────────────────────────────────────────────────
export const getTopPerformers = catchAsync(async (req, res) => {
  const { type = "partners", limit = 5 } = req.query;

  let data;

  if (type === "partners") {
    data = await SalePartner.find()
      .populate("userId", "name email profileImage")
      .sort({ totalEarnings: -1, dealsClosedCount: -1 })
      .limit(Number(limit));
  } else {
    data = await Deal.aggregate([
      { $match: { status: "won" } },
      {
        $group: {
          _id: "$partner_id",
          revenue: { $sum: "$amount" },
          deals: { $sum: 1 },
        },
      },
      { $sort: { revenue: -1 } },
      { $limit: Number(limit) },
    ]);
  }

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Top performers fetched",
    data,
  });
});

// ─── getConversionTrends ──────────────────────────────────────────────────────
export const getConversionTrends = catchAsync(async (req, res) => {
  const sixMonthsAgo = new Date();
  sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 6);

  const trends = await Lead.aggregate([
    { $match: { createdAt: { $gte: sixMonthsAgo } } },
    {
      $group: {
        _id: {
          year: { $year: "$createdAt" },
          month: { $month: "$createdAt" },
          status: "$status",
        },
        count: { $sum: 1 },
      },
    },
    { $sort: { "_id.year": 1, "_id.month": 1 } },
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Conversion trends fetched",
    data: trends,
  });
});

// ─── exportAnalyticsReport ────────────────────────────────────────────────────
export const exportAnalyticsReport = catchAsync(async (req, res) => {
  const deals = await Deal.find({ status: "won" })
    .populate("partner_id", "name")
    .sort({ closedAt: -1 })
    .lean();

  const header = "Date,Partner,Amount,Commission Rate,Commission\n";
  const rows = deals
    .map(
      (d) =>
        `${d.closedAt ? new Date(d.closedAt).toLocaleDateString() : ""},${d.partner_id?.name || ""},${d.amount},${d.commissionRate}%,${d.commission}`
    )
    .join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader(
    "Content-Disposition",
    "attachment; filename=analytics-report.csv"
  );
  res.send(header + rows);
});
