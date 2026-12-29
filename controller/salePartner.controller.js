import mongoose from "mongoose";
import httpStatus from "http-status";
import User from "../model/user.model.js";
import SalePartner from "../model/salePartner.model.js";
import Territory from "../model/territory.model.js";
import Customer from "../model/customer.model.js";
import Lead from "../model/lead.model.js";
import Deal from "../model/deal.model.js";
import Earning from "../model/earning.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { sendEmail } from "../utils/sendEmail.js";

export const getPartnerDashboard = catchAsync(async (req, res) => {
  const partnerId = req.user._id;

  // Validate partner ID
  if (!mongoose.Types.ObjectId.isValid(partnerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid partner ID");
  }

  // Month boundaries (this month vs last month for growth comparisons)
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);

  // 14-day UTC day buckets for the KPI sparklines
  const trendDays = 14;
  const trendStart = new Date(now);
  trendStart.setUTCHours(0, 0, 0, 0);
  trendStart.setUTCDate(trendStart.getUTCDate() - (trendDays - 1));

  const dayKeys = [];
  for (let i = 0; i < trendDays; i += 1) {
    const day = new Date(trendStart);
    day.setUTCDate(trendStart.getUTCDate() + i);
    dayKeys.push(day.toISOString().slice(0, 10));
  }

  const toTrend = (rows) => {
    const map = {};
    for (const row of rows) map[row._id] = row.value || 0;
    return dayKeys.map((key) => map[key] || 0);
  };

  const countTrend = (match) => [
    { $match: { ...match, createdAt: { $gte: trendStart } } },
    {
      $group: {
        _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
        value: { $sum: 1 },
      },
    },
  ];

  const sumCommission = (match) => [
    { $match: match },
    { $group: { _id: null, total: { $sum: "$commission" } } },
  ];

  // Fetch all dashboard data in parallel
  const [
    partner,
    totalCustomers,
    customersThisMonth,
    customersLastMonth,
    totalLeads,
    leadsThisMonth,
    leadsLastMonth,
    leadsGenerated,
    generatedThisMonth,
    generatedLastMonth,
    dealsClosed,
    dealsThisMonth,
    dealsLastMonth,
    commissionAgg,
    monthlyCommissionAgg,
    lastMonthCommissionAgg,
    pendingPayoutAgg,
    activeLeads,
    customersTrendRows,
    leadsTrendRows,
    generatedTrendRows,
    dealsTrendRows,
    commissionTrendRows,
  ] = await Promise.all([
    SalePartner.findOne({ userId: partnerId })
      .populate("territory_id", "name region manager")
      .populate("userId", "name email profileImage"),

    Customer.countDocuments({ partner_id: partnerId }),
    Customer.countDocuments({ partner_id: partnerId, createdAt: { $gte: monthStart } }),
    Customer.countDocuments({ partner_id: partnerId, createdAt: { $gte: lastMonthStart, $lt: monthStart } }),

    Lead.countDocuments({ owner_id: partnerId }),
    Lead.countDocuments({ owner_id: partnerId, createdAt: { $gte: monthStart } }),
    Lead.countDocuments({ owner_id: partnerId, createdAt: { $gte: lastMonthStart, $lt: monthStart } }),

    Lead.countDocuments({ owner_id: partnerId, source: "lead_generator" }),
    Lead.countDocuments({ owner_id: partnerId, source: "lead_generator", createdAt: { $gte: monthStart } }),
    Lead.countDocuments({ owner_id: partnerId, source: "lead_generator", createdAt: { $gte: lastMonthStart, $lt: monthStart } }),

    Deal.countDocuments({ partner_id: partnerId, status: "won" }),
    Deal.countDocuments({ partner_id: partnerId, status: "won", createdAt: { $gte: monthStart } }),
    Deal.countDocuments({ partner_id: partnerId, status: "won", createdAt: { $gte: lastMonthStart, $lt: monthStart } }),

    Earning.aggregate(sumCommission({ partner_id: partnerId })),
    Earning.aggregate(sumCommission({ partner_id: partnerId, createdAt: { $gte: monthStart } })),
    Earning.aggregate(sumCommission({ partner_id: partnerId, createdAt: { $gte: lastMonthStart, $lt: monthStart } })),
    Earning.aggregate(sumCommission({ partner_id: partnerId, status: "pending" })),

    Lead.find({
      owner_id: partnerId,
      status: { $in: ["new", "contacted", "qualified", "proposal"] },
    })
      .sort({ createdAt: -1 })
      .limit(5)
      .select("name email company status estimatedValue source createdAt"),

    Customer.aggregate(countTrend({ partner_id: partnerId })),
    Lead.aggregate(countTrend({ owner_id: partnerId })),
    Lead.aggregate(countTrend({ owner_id: partnerId, source: "lead_generator" })),
    Deal.aggregate(countTrend({ partner_id: partnerId, status: "won" })),
    Earning.aggregate([
      { $match: { partner_id: partnerId, createdAt: { $gte: trendStart } } },
      {
        $group: {
          _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } },
          value: { $sum: "$commission" },
        },
      },
    ]),
  ]);

  const growth = (current, previous) => {
    if (previous > 0) return Number((((current - previous) / previous) * 100).toFixed(1));
    if (current > 0) return 100;
    return 0;
  };

  const totalCommission = commissionAgg[0]?.total || 0;
  const monthlyCommission = monthlyCommissionAgg[0]?.total || 0;
  const lastMonthCommission = lastMonthCommissionAgg[0]?.total || 0;

  // Calculate conversion rate
  const conversionRate = totalLeads > 0
    ? Number(((dealsClosed / totalLeads) * 100).toFixed(1))
    : 0;

  // Prepare dashboard data
  const dashboardData = {
    partner: {
      id: partner?._id,
      businessName: partner?.businessName,
      tier: partner?.tier,
      status: partner?.status,
      commissionRate: partner?.commissionRate,
      territory: partner?.territory_id,
      user: partner?.userId
    },
    metrics: {
      totalCustomers,
      totalLeads,
      leadsGenerated,
      dealsClosed,
      totalCommission,
      monthlyCommission,
      pendingPayout: pendingPayoutAgg[0]?.total || 0,
      conversionRate
    },
    growth: {
      customers: growth(customersThisMonth, customersLastMonth),
      leads: growth(leadsThisMonth, leadsLastMonth),
      leadsGenerated: growth(generatedThisMonth, generatedLastMonth),
      deals: growth(dealsThisMonth, dealsLastMonth),
      commission: growth(monthlyCommission, lastMonthCommission)
    },
    trends: {
      customers: toTrend(customersTrendRows),
      leads: toTrend(leadsTrendRows),
      leadsGenerated: toTrend(generatedTrendRows),
      deals: toTrend(dealsTrendRows),
      commission: toTrend(commissionTrendRows)
    },
    activeLeads,
    lastUpdated: new Date()
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Partner dashboard fetched successfully",
    data: dashboardData
  });
});

export const createPartner = catchAsync(async (req, res) => {
  const { name, email, password, phoneNumber, businessName, commissionRate, territory_id } = req.body;
  const adminId = req.user._id;

  // Validate required fields
  if (
    !name?.trim() ||
    !email?.trim() ||
    !password ||
    !phoneNumber?.trim() ||
    !businessName?.trim()
  ) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: name, email, password, phoneNumber, and businessName must be provided"
    );
  }

  // Validate email format
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid email format");
  }

  // Check if email already exists
  const existingUser = await User.findOne({
    email: email.toLowerCase().trim(),
  });
  if (existingUser) {
    throw new AppError(httpStatus.CONFLICT, "Email already registered");
  }

  // Validate commission rate
  const commissionRateValue =
    commissionRate === undefined || commissionRate === null || commissionRate === ""
      ? 20
      : Number(commissionRate);

  if (Number.isNaN(commissionRateValue)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Commission rate must be a valid number");
  }

  if (commissionRateValue < 0 || commissionRateValue > 100) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Commission rate must be between 0 and 100"
    );
  }

  // Validate territory ID if provided
  if (territory_id && !mongoose.Types.ObjectId.isValid(territory_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Create user account
  const user = new User({
    name: name.trim(),
    email: email.toLowerCase().trim(),
    password,
    phoneNumber: phoneNumber.trim(),
    role: "sale_partner",
    addedBy: adminId,
    verificationInfo: {
      verified: true,
    },
  });

  await user.save();

  // Create sale partner profile
  const partner = await SalePartner.create({
    userId: user._id,
    businessName: businessName.trim(),
    commissionRate: commissionRateValue,
    territory_id: territory_id || null,
    created_by_admin_id: adminId,
    status: "active",
    tier: "basic",
    dealsClosedCount: 0,
    totalEarnings: 0
  });

  // Assign territory if provided
  if (territory_id) {
    await Territory.findByIdAndUpdate(territory_id, {
      assigned_partner_id: user._id,
      status: "active"
    });
  }

  // Admin-created partner accounts are ready to use immediately.
  // Email delivery should not block account creation.
  try {
    await sendEmail(
      user.email,
      "Your KoraAI sales partner account is ready",
      `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #ffffff; border: 1px solid #e5e7eb; border-radius: 12px;">
          <h2 style="margin: 0 0 12px; color: #111827;">Welcome to KoraAI</h2>
          <p style="margin: 0 0 12px; color: #4b5563; line-height: 1.6;">
            Hi ${user.name}, your sales partner account has been created by the admin team.
          </p>
          <p style="margin: 0 0 12px; color: #4b5563; line-height: 1.6;">
            You can now sign in to the sales partner dashboard using the email address shared with you and the temporary password provided by admin.
          </p>
          <p style="margin: 0; color: #6b7280; font-size: 13px;">
            For security, please change your password after your first login.
          </p>
        </div>
      `
    );
  } catch (error) {
    console.error("Failed to send sales partner welcome email:", error);
  }

  // Populate partner data
  const populatedPartner = await SalePartner.findById(partner._id)
    .populate("userId", "name email phoneNumber profileImage")
    .populate("territory_id", "name region");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Partner created successfully",
    data: populatedPartner
  });
});


export const getAllPartners = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status, tier, search = "" } = req.query;

  // Build filter object
  const filter = {};
  
  if (status) {
    const validStatuses = ["active", "inactive", "suspended"];
    if (!validStatuses.includes(status)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Status must be one of: ${validStatuses.join(", ")}`
      );
    }
    filter.status = status;
  }
  
  if (tier) {
    const validTiers = ["basic", "standard", "premium", "elite"];
    if (!validTiers.includes(tier)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Tier must be one of: ${validTiers.join(", ")}`
      );
    }
    filter.tier = tier;
  }

  // Validate pagination
  const pageNum = Number(page);
  const limitNum = Number(limit);
  
  if (pageNum < 1 || limitNum < 1) {
    throw new AppError(httpStatus.BAD_REQUEST, "Page and limit must be positive numbers");
  }

  const skip = (pageNum - 1) * limitNum;

  // Fetch partners and total count
  const [partners, total] = await Promise.all([
    SalePartner.find(filter)
      .populate("userId", "name email phoneNumber profileImage")
      .populate("territory_id", "name region")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum),
    SalePartner.countDocuments(filter)
  ]);

  // Calculate summary statistics
  const summary = {
    totalPartners: total,
    activePartners: partners.filter(p => p.status === "active").length,
    totalEarnings: partners.reduce((sum, p) => sum + (p.totalEarnings || 0), 0),
    byTier: {
      basic: partners.filter(p => p.tier === "basic").length,
      standard: partners.filter(p => p.tier === "standard").length,
      premium: partners.filter(p => p.tier === "premium").length,
      elite: partners.filter(p => p.tier === "elite").length
    }
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Partners fetched successfully",
    data: partners,
    meta: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
      summary
    }
  });
});

export const getPartnerById = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid partner ID");
  }

  // Find partner with populated data
  const partner = await SalePartner.findById(id)
    .populate("userId", "name email phoneNumber profileImage createdAt")
    .populate("territory_id", "name region zipCodes")
    .populate("created_by_admin_id", "name email");

  // Check if partner exists
  if (!partner) {
    throw new AppError(httpStatus.NOT_FOUND, "Partner not found");
  }

  // Get additional statistics
  if (req.user.role === "sale_partner" && String(partner.userId?._id || partner.userId) !== String(req.user._id)) {
    throw new AppError(httpStatus.NOT_FOUND, "Partner not found");
  }

  const [
    totalCustomers,
    totalLeads,
    totalDeals,
    totalEarnings
  ] = await Promise.all([
    Customer.countDocuments({ partner_id: partner.userId?._id }),
    Lead.countDocuments({ owner_id: partner.userId?._id }),
    Deal.countDocuments({ partner_id: partner.userId?._id, status: "won" }),
    Earning.aggregate([
      { $match: { partner_id: partner.userId?._id } },
      { $group: { _id: null, total: { $sum: "$commission" } } }
    ])
  ]);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Partner fetched successfully",
    data: {
      ...partner.toObject(),
      stats: {
        totalCustomers,
        totalLeads,
        totalDeals,
        totalEarnings: totalEarnings[0]?.total || 0
      }
    }
  });
});

export const updatePartner = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid partner ID");
  }

  // Check if partner exists
  const existingPartner = await SalePartner.findById(id);
  if (!existingPartner) {
    throw new AppError(httpStatus.NOT_FOUND, "Partner not found");
  }

  // Validate commission rate
  if (updateData.commissionRate !== undefined) {
    if (updateData.commissionRate < 0 || updateData.commissionRate > 100) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "Commission rate must be between 0 and 100"
      );
    }
  }

  // Validate tier
  if (updateData.tier) {
    const validTiers = ["basic", "standard", "premium", "elite"];
    if (!validTiers.includes(updateData.tier)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Tier must be one of: ${validTiers.join(", ")}`
      );
    }
  }

  // Validate status
  if (updateData.status) {
    const validStatuses = ["active", "inactive", "suspended"];
    if (!validStatuses.includes(updateData.status)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Status must be one of: ${validStatuses.join(", ")}`
      );
    }
  }

  // Validate territory ID if provided
  if (updateData.territory_id && !mongoose.Types.ObjectId.isValid(updateData.territory_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid territory ID");
  }

  // Sanitize inputs
  if (updateData.businessName) {
    updateData.businessName = updateData.businessName.trim();
  }

  // Update partner
  const partner = await SalePartner.findByIdAndUpdate(
    id,
    updateData,
    { returnDocument: 'after', runValidators: true }
  )
    .populate("userId", "name email phoneNumber")
    .populate("territory_id", "name region");

  // If status changed to suspended, update user account
  if (updateData.status === "suspended" && partner.userId) {
    await User.findByIdAndUpdate(partner.userId._id, { isBlocked: true });
  } else if (updateData.status === "active" && partner.userId) {
    await User.findByIdAndUpdate(partner.userId._id, { isBlocked: false });
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Partner updated successfully",
    data: partner
  });
});

export const deletePartner = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid partner ID");
  }

  // Find partner
  const partner = await SalePartner.findById(id);
  if (!partner) {
    throw new AppError(httpStatus.NOT_FOUND, "Partner not found");
  }

  // Check for existing data
  const [customersCount, leadsCount, dealsCount, earningsCount] = await Promise.all([
    Customer.countDocuments({ partner_id: partner.userId }),
    Lead.countDocuments({ owner_id: partner.userId }),
    Deal.countDocuments({ partner_id: partner.userId }),
    Earning.countDocuments({ partner_id: partner.userId })
  ]);

  if (customersCount > 0 || leadsCount > 0 || dealsCount > 0 || earningsCount > 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Cannot delete partner with existing data: ${customersCount} customers, ${leadsCount} leads, ${dealsCount} deals, ${earningsCount} earnings. Archive instead.`
    );
  }

  // Remove territory assignment if exists
  if (partner.territory_id) {
    await Territory.findByIdAndUpdate(partner.territory_id, {
      assigned_partner_id: null,
      status: "unassigned"
    });
  }

  // Delete partner and associated user
  await User.findByIdAndDelete(partner.userId);
  await SalePartner.findByIdAndDelete(id);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Partner deleted successfully",
    data: null
  });
});

export const getPartnerPerformance = catchAsync(async (req, res) => {
  const partnerId = req.params.id || req.user._id;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(partnerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid partner ID");
  }

  // Check if partner exists
  if (req.user.role === "sale_partner" && String(partnerId) !== String(req.user._id)) {
    throw new AppError(httpStatus.NOT_FOUND, "Partner not found");
  }

  const partner = await SalePartner.findOne({ userId: partnerId });
  if (!partner) {
    throw new AppError(httpStatus.NOT_FOUND, "Partner not found");
  }

  // Get current and previous month dates
  const now = new Date();
  const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const previousMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const previousMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0);

  // Fetch performance data in parallel
  const [
    customers,
    leadsByStatus,
    dealsByStatus,
    totalEarnings,
    monthlyEarnings,
    monthlyDeals,
    topCustomers
  ] = await Promise.all([
    Customer.countDocuments({ partner_id: partnerId }),
    Lead.aggregate([
      { $match: { owner_id: partnerId } },
      { $group: { _id: "$status", count: { $sum: 1 } } }
    ]),
    Deal.aggregate([
      { $match: { partner_id: partnerId } },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
          totalAmount: { $sum: "$amount" }
        }
      }
    ]),
    Earning.aggregate([
      { $match: { partner_id: partnerId } },
      { $group: { _id: null, totalCommission: { $sum: "$commission" } } }
    ]),
    Earning.aggregate([
      { 
        $match: { 
          partner_id: partnerId,
          createdAt: { $gte: currentMonthStart }
        } 
      },
      { $group: { _id: null, monthlyCommission: { $sum: "$commission" } } }
    ]),
    Deal.countDocuments({
      partner_id: partnerId,
      status: "won",
      closedAt: { $gte: currentMonthStart }
    }),
    Customer.find({ partner_id: partnerId })
      .sort({ totalSpend: -1 })
      .limit(5)
      .select("name email totalSpend")
  ]);

  // Calculate growth metrics
  const previousMonthEarnings = await Earning.aggregate([
    {
      $match: {
        partner_id: partnerId,
        createdAt: { $gte: previousMonthStart, $lte: previousMonthEnd }
      }
    },
    { $group: { _id: null, total: { $sum: "$commission" } } }
  ]);

  const earningsGrowth = previousMonthEarnings[0]?.total
    ? (((monthlyEarnings[0]?.monthlyCommission || 0) - previousMonthEarnings[0].total) / previousMonthEarnings[0].total) * 100
    : 0;

  // Prepare performance data
  const performanceData = {
    partner: {
      id: partner._id,
      businessName: partner.businessName,
      tier: partner.tier,
      commissionRate: partner.commissionRate
    },
    summary: {
      totalCustomers: customers,
      totalLeads: leadsByStatus.reduce((sum, l) => sum + l.count, 0),
      totalDeals: dealsByStatus.reduce((sum, d) => sum + d.count, 0),
      totalCommission: totalEarnings[0]?.totalCommission || 0,
      wonDeals: dealsByStatus.find(d => d._id === "won")?.count || 0,
      lostDeals: dealsByStatus.find(d => d._id === "lost")?.count || 0
    },
    monthlyPerformance: {
      commissions: monthlyEarnings[0]?.monthlyCommission || 0,
      dealsClosed: monthlyDeals,
      earningsGrowth: Number(earningsGrowth.toFixed(1))
    },
    leadsByStatus,
    dealsByStatus,
    topCustomers,
    lastUpdated: new Date()
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Partner performance fetched successfully",
    data: performanceData
  });
});

export const assignTerritoryToPartner = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { territory_id } = req.body;

  // Validate IDs
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid partner ID");
  }

  if (!territory_id || !mongoose.Types.ObjectId.isValid(territory_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid territory ID is required");
  }

  // Find partner and territory in parallel
  const [partner, territory] = await Promise.all([
    SalePartner.findById(id),
    Territory.findById(territory_id)
  ]);

  // Validate partner exists
  if (!partner) {
    throw new AppError(httpStatus.NOT_FOUND, "Partner not found");
  }

  // Validate territory exists
  if (!territory) {
    throw new AppError(httpStatus.NOT_FOUND, "Territory not found");
  }

  // Check if territory is already assigned
  if (territory.assigned_partner_id && territory.status === "active") {
    throw new AppError(
      httpStatus.CONFLICT,
      "Territory is already assigned to another partner"
    );
  }

  // Update partner with territory
  partner.territory_id = territory_id;
  await partner.save();

  // Update territory with partner
  territory.assigned_partner_id = partner.userId;
  territory.status = "active";
  await territory.save();

  // Populate updated data
  const updatedPartner = await SalePartner.findById(id)
    .populate("userId", "name email")
    .populate("territory_id", "name region");

  const updatedTerritory = await Territory.findById(territory_id)
    .populate("assigned_partner_id", "name email");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Territory assigned to partner successfully",
    data: {
      partner: updatedPartner,
      territory: updatedTerritory,
      assignedAt: new Date()
    }
  });
});
