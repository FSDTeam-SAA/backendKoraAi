import mongoose from "mongoose";
import httpStatus from "http-status";
import User from "../model/user.model.js";
import SalePartner from "../model/salePartner.model.js";
import Customer from "../model/customer.model.js";
import Lead from "../model/lead.model.js";
import Deal from "../model/deal.model.js";
import Activity from "../model/activity.model.js";
import Approval from "../model/approval.model.js";
import PlatformSetting from "../model/platformSetting.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import crypto from "node:crypto";
import { sendOwnerInvitation } from "../utils/ownerInvitation.js";
import { assertCanGrant } from "../utils/novyaPermissions.js";

// The legacy /admin/users actions only manage customer-facing accounts (owners, partners, employees).
// Staff (admin) accounts are managed through Team roles, and nobody changes their own account here.
const assertManageableAccount = (req, user) => {
  if (String(user._id) === String(req.user._id)) throw new AppError(httpStatus.FORBIDDEN, "You cannot change your own account here");
  if (user.role === "admin") throw new AppError(httpStatus.FORBIDDEN, "Staff accounts are managed in Team");
};

export const createBusinessOwner = catchAsync(async (req, res) => {
  const { name, email, password, phoneNumber } = req.body;

  if (!name || !email || !phoneNumber) {
    throw new AppError(httpStatus.BAD_REQUEST, "Name, email, and phone number are required");
  }
  // Without a password the owner is invited by email and chooses their own.
  const invite = !password;

  const normalizedEmail = email.toLowerCase().trim();
  const exists = await User.findOne({ email: normalizedEmail });
  if (exists) {
    throw new AppError(httpStatus.CONFLICT, "Email already exists");
  }

  const owner = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    password: invite ? crypto.randomBytes(32).toString("base64url") : password,
    phoneNumber: phoneNumber.trim(),
    role: "business_owner",
    addedBy: req.user?._id,
    verificationInfo: { verified: true },
  });
  const invitation = invite
    ? await sendOwnerInvitation(owner, { invitedBy: req.user?.name })
    : undefined;

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Business owner created successfully",
    // Never echo the created document: it carries the password hash and OTP state.
    data: {
      _id: owner._id,
      name: owner.name,
      email: owner.email,
      phoneNumber: owner.phoneNumber,
      role: owner.role,
      createdAt: owner.createdAt,
      invitation,
    },
  });
});

export const getDashboardStats = catchAsync(async (req, res) => {
  // Calculate month start date
  const currentDate = new Date();
  const monthStart = new Date(currentDate.getFullYear(), currentDate.getMonth(), 1);

  // Fetch all dashboard data in parallel
  const [
    totalCustomers,
    activeCustomers,
    totalPartners,
    totalLeads,
    totalRevenueAgg,
    monthlyRevenueAgg,
    conversionData,
    topPartners,
    recentActivity,
    leadsFunnelAgg,
    revenueTrendAgg
  ] = await Promise.all([
    Customer.countDocuments(),
    Customer.countDocuments({ status: "active" }),
    SalePartner.countDocuments(),
    Lead.countDocuments(),
    Deal.aggregate([
      { $match: { status: "won" } },
      { $group: { _id: null, total: { $sum: "$amount" } } }
    ]),
    Deal.aggregate([
      { 
        $match: { 
          status: "won", 
          closedAt: { $gte: monthStart } 
        } 
      },
      { $group: { _id: null, total: { $sum: "$amount" } } }
    ]),
    Lead.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          won: {
            $sum: {
              $cond: [{ $eq: ["$status", "won"] }, 1, 0]
            }
          }
        }
      }
    ]),
    SalePartner.find({ status: "active" })
      .populate("userId", "name email profileImage")
      .sort({ totalEarnings: -1 })
      .limit(5),
    Activity.find()
      .sort({ createdAt: -1 })
      .limit(10)
      .populate("user_id", "name role profileImage"),
    Lead.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          contacted: {
            $sum: {
              $cond: [{ $in: ["$status", ["contacted", "qualified", "proposal", "won"]] }, 1, 0]
            }
          },
          interested: {
            $sum: {
              $cond: [{ $in: ["$status", ["qualified", "proposal", "won"]] }, 1, 0]
            }
          },
          closed: {
            $sum: { $cond: [{ $eq: ["$status", "won"] }, 1, 0] }
          }
        }
      }
    ]),
    Deal.aggregate([
      {
        $match: {
          status: "won",
          closedAt: { $gte: monthStart }
        }
      },
      {
        $group: {
          _id: { $week: "$closedAt" },
          weekStart: { $min: "$closedAt" },
          total: { $sum: "$amount" }
        }
      },
      { $sort: { weekStart: 1 } }
    ])
  ]);

  // Calculate conversion rate
  const totalLeadsCount = conversionData[0]?.total || 0;
  const wonLeadsCount = conversionData[0]?.won || 0;
  const conversionRate = totalLeadsCount > 0 
    ? Number(((wonLeadsCount / totalLeadsCount) * 100).toFixed(1))
    : 0;

  // Extract revenue values
  const totalRevenue = totalRevenueAgg[0]?.total || 0;
  const monthlyRevenue = monthlyRevenueAgg[0]?.total || 0;

  // Leads funnel
  const funnel = leadsFunnelAgg[0] || { total: 0, contacted: 0, interested: 0, closed: 0 };
  const leadsFunnel = {
    total: funnel.total || 0,
    contacted: funnel.contacted || 0,
    interested: funnel.interested || 0,
    closed: funnel.closed || 0
  };

  // Revenue trend (weekly, current month)
  const revenueTrend = revenueTrendAgg.map((week) => ({
    label: week.weekStart,
    total: week.total
  }));

  // Prepare response data
  const dashboardStats = {
    totalCustomers,
    activeCustomers,
    totalPartners,
    totalLeads,
    totalRevenue,
    monthlyRevenue,
    conversionRate,
    topPartners,
    recentActivity,
    leadsFunnel,
    revenueTrend
  };

  // Send success response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Dashboard statistics fetched successfully",
    data: dashboardStats
  });
});

export const getAllUsers = catchAsync(async (req, res) => {
  const { role, page = 1, limit = 10, search = "" } = req.query;
  
  // Build filter object
  const filter = {};
  if (role) {
    filter.role = role;
  }
  if (search) {
    filter.$or = [
      { name: { $regex: search, $options: "i" } },
      { email: { $regex: search, $options: "i" } }
    ];
  }
  
  // Calculate pagination
  const skip = (Number(page) - 1) * Number(limit);
  
  // Fetch users and total count in parallel
  const [users, total] = await Promise.all([
    User.find(filter)
      .skip(skip)
      .limit(Number(limit))
      .sort({ createdAt: -1 }),
    User.countDocuments(filter)
  ]);
  
  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Users fetched successfully",
    data: users,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit)
    }
  });
});

export const getUserById = catchAsync(async (req, res) => {
  const { id } = req.params;
  
  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid user ID");
  }
  
  // Find user
  const user = await User.findById(id);
  
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }
  
  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "User fetched successfully",
    data: user
  });
});

export const updateUser = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { name, email, phoneNumber } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid user ID");
  }

  const user = await User.findById(id);
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }
  assertManageableAccount(req, user);

  if (email && email.toLowerCase().trim() !== user.email) {
    const existing = await User.findOne({ email: email.toLowerCase().trim(), _id: { $ne: id } });
    if (existing) {
      throw new AppError(httpStatus.CONFLICT, "Email already exists");
    }
    user.email = email.toLowerCase().trim();
  }

  if (name !== undefined) user.name = name.trim();
  if (phoneNumber !== undefined) user.phoneNumber = phoneNumber.trim();

  await user.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "User updated successfully",
    data: user,
  });
});

export const updateUserRole = catchAsync(async (req, res) => {
  const { id } = req.params;
  // Retired: a raw role switch skips the partner / owner / staff setup that each role needs
  // (and could promote anyone to admin). Roles are assigned when the account is created or invited.
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid user ID");
  }
  throw new AppError(httpStatus.GONE, "Changing an account role directly is no longer supported. Invite staff through Team, partners through Sales Partners, and owners through Create Business Owner.");
});

export const suspendUser = catchAsync(async (req, res) => {
  const { id } = req.params;
  
  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid user ID");
  }
  
  // Find user
  const user = await User.findById(id);
  
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }
  assertManageableAccount(req, user);
  
  // Toggle suspension status
  user.isBlocked = !user.isBlocked;
  await user.save();
  
  // Prepare message
  const action = user.isBlocked ? "suspended" : "unsuspended";
  
  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `User ${action} successfully`,
    data: { isBlocked: user.isBlocked }
  });
});

export const deleteUser = catchAsync(async (req, res) => {
  const { id } = req.params;
  
  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid user ID");
  }
  
  // Permanent deletion is reserved for full administrators (holders of every permission).
  try { await assertCanGrant(req.user, ["*"]); } catch { throw new AppError(httpStatus.FORBIDDEN, "Only a full administrator can permanently delete an account. Suspend it instead."); }
  const target = await User.findById(id);
  if (!target) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }
  assertManageableAccount(req, target);
  const user = await User.findByIdAndDelete(id);
  
  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }
  
  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "User deleted successfully",
    data: null
  });
});

export const getSystemActivity = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, type, userId } = req.query;
  
  // Build filter object
  const filter = {};
  if (type) {
    filter.type = type;
  }
  if (userId) {
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid user ID format");
    }
    filter.user_id = userId;
  }
  
  // Calculate pagination
  const skip = (Number(page) - 1) * Number(limit);
  
  // Fetch activities and total count in parallel
  const [activities, total] = await Promise.all([
    Activity.find(filter)
      .populate("user_id", "name role profileImage")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Activity.countDocuments(filter)
  ]);
  
  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "System activity fetched successfully",
    data: activities,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit)
    }
  });
});

const getOrCreateSettings = async () => {
  let settings = await PlatformSetting.findOne({ key: "global" });
  if (!settings) settings = await PlatformSetting.create({ key: "global" });
  return settings;
};

export const getPlatformSettings = catchAsync(async (req, res) => {
  const settings = await getOrCreateSettings();
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Platform settings fetched successfully",
    data: settings,
  });
});

export const updatePlatformSettings = catchAsync(async (req, res) => {
  const settings = await getOrCreateSettings();
  const updates = req.body || {};

  // Whitelist editable fields — never let arbitrary keys overwrite document.
  const editable = [
    "platformName",
    "defaultLanguage",
    "timezone",
    "primaryColor",
    "maintenanceMode",
    "showAnnouncements",
    "platformLogo",
    "email",
    "partner",
    "customer",
    "sales",
    "territory",
    "workflows",
    "support",
    "security",
    "integrations",
  ];

  editable.forEach((field) => {
    if (updates[field] === undefined) return;
    if (typeof settings[field] === "object" && settings[field] !== null && !Array.isArray(settings[field])) {
      // shallow merge for nested groups
      settings[field] = { ...settings[field].toObject?.() || settings[field], ...updates[field] };
    } else {
      settings[field] = updates[field];
    }
  });

  settings.lastUpdatedBy = req.user?._id || null;
  await settings.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Platform settings updated successfully",
    data: settings,
  });
});
