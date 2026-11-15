import mongoose from "mongoose";
import httpStatus from "http-status";
import KoraGo from "../model/koraGo.model.js";
import Employee from "../model/employee.model.js";
import User from "../model/user.model.js";
import Request from "../model/request.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { inviteEmailTemplate, sendEmail } from "../utils/sendEmail.js";
import crypto from "crypto";

function publicStoreUrl(value, host) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname === host && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export const getKoraGoOverview = catchAsync(async (req, res) => {
  const ownerId = req.user._id;

  // Validate owner ID
  if (!mongoose.Types.ObjectId.isValid(ownerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid owner ID");
  }

  // Get today's start timestamp
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  // Fetch all statistics in parallel
  const [
    totalWithAccess,
    activeNow,
    pendingInvites,
    appActivityToday
  ] = await Promise.all([
    KoraGo.countDocuments({ owner_id: ownerId }),
    KoraGo.countDocuments({ owner_id: ownerId, status: "active" }),
    KoraGo.countDocuments({ owner_id: ownerId, status: "invited" }),
    KoraGo.countDocuments({ 
      owner_id: ownerId, 
      lastActive: { $gte: todayStart } 
    })
  ]);

  // Fetch all employees with access
  const employees = await KoraGo.find({ owner_id: ownerId })
    .populate("old_employee_id", "name email profileImage position")
    .sort({ updatedAt: -1 });

  // Calculate additional statistics
  const activeEmployees = employees.filter(e => e.status === "active");
  const disabledEmployees = employees.filter(e => e.status === "disabled");
  const expiredInvites = employees.filter(e => 
    e.status === "invited" && 
    e.inviteTokenExpiry && 
    new Date(e.inviteTokenExpiry) < new Date()
  );

  // Prepare overview data
  const overviewData = {
    summary: {
      totalWithAccess,
      activeNow,
      pendingInvites,
      appActivityToday,
      activeEmployeesCount: activeEmployees.length,
      disabledCount: disabledEmployees.length,
      expiredInvites: expiredInvites.length
    },
    employees,
    activityRate: totalWithAccess > 0 
      ? ((activeNow / totalWithAccess) * 100).toFixed(1)
      : 0
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "KoraGo overview fetched successfully",
    data: overviewData
  });
});

export const inviteEmployee = catchAsync(async (req, res) => {
  const { employee_id } = req.body;
  const ownerId = req.user._id;

  // Validate employee ID
  if (!employee_id) {
    throw new AppError(httpStatus.BAD_REQUEST, "Employee ID is required");
  }

  if (!mongoose.Types.ObjectId.isValid(employee_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Find employee with user details
  const employee = await Employee.findOne({ _id: employee_id, owner_id: ownerId })
    .populate("userId", "name email phoneNumber");

  if (!employee) {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  if (!employee.userId) {
    throw new AppError(httpStatus.BAD_REQUEST, "Employee has no associated user account");
  }

  // Check if employee already has access
  const existingAccess = await KoraGo.findOne({ 
    owner_id: ownerId, 
    old_employee_id: employee.userId._id 
  });

  if (existingAccess && existingAccess.status !== "disabled") {
    throw new AppError(
      httpStatus.CONFLICT,
      `Employee already has KoraGo access with status: ${existingAccess.status}`
    );
  }

  // Generate invite token and link
  const inviteToken = crypto.randomBytes(32).toString("hex");
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
  const inviteLink = `${frontendUrl}/kora-go/accept?token=${inviteToken}`;
  const inviteExpiry = new Date();
  inviteExpiry.setDate(inviteExpiry.getDate() + 7); // 7 days expiry

  // Create or update access record
  let koraGoAccess;
  if (existingAccess) {
    existingAccess.status = "invited";
    existingAccess.inviteToken = inviteToken;
    existingAccess.inviteTokenExpiry = inviteExpiry;
    existingAccess.role = employee.position;
    koraGoAccess = await existingAccess.save();
  } else {
    koraGoAccess = await KoraGo.create({
      owner_id: ownerId,
      old_employee_id: employee.userId._id,
      status: "invited",
      role: employee.position || "employee",
      inviteToken,
      inviteTokenExpiry: inviteExpiry
    });
  }

  // Update employee record
  await Employee.findByIdAndUpdate(employee_id, { koraGoAccess: true });

  // Send invitation email
  const managerName = req.user.name || "Your Manager";
  try {
    await sendEmail(
      employee.userId.email,
      "You're invited to KoraAI Mobile App",
      inviteEmailTemplate(managerName, inviteLink)
    );
  } catch {
    // A failed delivery must remain retryable, without leaving an enabled account or valid invite.
    koraGoAccess.status = 'disabled';
    koraGoAccess.inviteToken = null;
    koraGoAccess.inviteTokenExpiry = null;
    await koraGoAccess.save();
    await Employee.updateOne({ _id: employee_id, owner_id: ownerId }, { $set: { koraGoAccess: false } });
    throw new AppError(503, 'Invitation email could not be delivered. Check email configuration and try again.');
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Invitation sent successfully",
    data: {
      employee: {
        name: employee.userId.name,
        email: employee.userId.email,
        position: employee.position
      },
      inviteLink,
      expiresAt: inviteExpiry
    }
  });
});

export const updateEmployeeAccess = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid KoraGo entry ID");
  }

  // Validate status
  const validStatuses = ["active", "disabled"];
  if (!status || !validStatuses.includes(status)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Status must be one of: ${validStatuses.join(", ")}`
    );
  }

  // Find and update KoraGo entry
  const koraGoEntry = await KoraGo.findOneAndUpdate(
    { _id: id, owner_id: req.user._id },
    { status },
    { returnDocument: 'after', runValidators: true }
  ).populate("old_employee_id", "name email");

  if (!koraGoEntry) {
    throw new AppError(httpStatus.NOT_FOUND, "KoraGo entry not found");
  }

  // Update employee record
  const hasAccess = status === "active";
  if (koraGoEntry.old_employee_id?._id) {
    await Employee.findOneAndUpdate(
      { userId: koraGoEntry.old_employee_id._id, owner_id: req.user._id },
      { koraGoAccess: hasAccess }
    );
  }

  // If disabling, clear any pending invites
  if (status === "disabled") {
    koraGoEntry.inviteToken = null;
    koraGoEntry.inviteTokenExpiry = null;
    await koraGoEntry.save();
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `Employee access ${status === "active" ? "enabled" : "disabled"} successfully`,
    data: {
      entry: koraGoEntry,
      accessStatus: status,
      employeeName: koraGoEntry.old_employee_id?.name
    }
  });
});

export const getLiveAppActivity = catchAsync(async (req, res) => {
  const ownerId = req.user._id;

  // Validate owner ID
  if (!mongoose.Types.ObjectId.isValid(ownerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid owner ID");
  }

  // Fetch recent activity
  const recentActivity = await KoraGo.find({ 
    owner_id: ownerId, 
    lastActive: { $ne: null } 
  })
    .populate("old_employee_id", "name profileImage position")
    .sort({ lastActive: -1 })
    .limit(10);

  // Get activity statistics
  const activeInLastHour = await KoraGo.countDocuments({
    owner_id: ownerId,
    lastActive: { $gte: new Date(Date.now() - 60 * 60 * 1000) }
  });

  const activeInLastDay = await KoraGo.countDocuments({
    owner_id: ownerId,
    lastActive: { $gte: new Date(Date.now() - 24 * 60 * 60 * 1000) }
  });

  const activeInLastWeek = await KoraGo.countDocuments({
    owner_id: ownerId,
    lastActive: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
  });

  // Format activity data
  const formattedActivity = recentActivity.map(activity => ({
    employee: {
      id: activity.old_employee_id?._id,
      name: activity.old_employee_id?.name,
      profileImage: activity.old_employee_id?.profileImage,
      position: activity.old_employee_id?.position || activity.role
    },
    lastActive: activity.lastActive,
    status: activity.status,
    deviceInfo: activity.deviceInfo || null,
    appVersion: activity.appVersion || null
  }));

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Live app activity fetched successfully",
    data: {
      currentlyActive: formattedActivity,
      activeInLastHour,
      activeInLastDay,
      activeInLastWeek,
      totalActive: recentActivity.length
    }
  });
});

export const getRequestsFromApp = catchAsync(async (req, res) => {
  const { page = 1, limit = 20, type } = req.query;
  const ownerId = req.user._id;

  // Validate owner ID
  if (!mongoose.Types.ObjectId.isValid(ownerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid owner ID");
  }

  // Build filter
  const filter = { 
    owner_id: ownerId, 
    status: "pending" 
  };
  
  if (type) {
    filter.type = type;
  }

  // Calculate pagination
  const skip = (Number(page) - 1) * Number(limit);

  // Fetch requests
  const [requests, total] = await Promise.all([
    Request.find(filter)
      .populate("employees_id", "name email profileImage position")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Request.countDocuments(filter)
  ]);

  // Group requests by type
  const requestsByType = requests.reduce((acc, req) => {
    const requestType = req.type || "other";
    if (!acc[requestType]) acc[requestType] = [];
    acc[requestType].push(req);
    return acc;
  }, {});

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "App requests fetched successfully",
    data: requests,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
      requestsByType,
      types: Object.keys(requestsByType)
    }
  });
});

export const getAppSettings = catchAsync(async (req, res) => {
  const ownerId = req.user._id;

  // Validate owner ID
  if (!mongoose.Types.ObjectId.isValid(ownerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid owner ID");
  }

  // Fetch all KoraGo entries
  const entries = await KoraGo.find({ owner_id: ownerId })
    .populate("old_employee_id", "name email profileImage position phoneNumber");

  // Organize settings by status
  const settingsByStatus = {
    active: entries.filter(e => e.status === "active"),
    invited: entries.filter(e => e.status === "invited"),
    disabled: entries.filter(e => e.status === "disabled")
  };

  // Check for expired invites
  const now = new Date();
  const expiredInvites = settingsByStatus.invited.filter(
    e => e.inviteTokenExpiry && new Date(e.inviteTokenExpiry) < now
  );

  // Prepare app configuration
  const appConfig = {
    version: process.env.APP_VERSION || "1.0.0",
    minVersion: process.env.MIN_APP_VERSION || "1.0.0",
    features: {
      chat: true,
      appointments: true,
      notifications: true,
      offlineMode: true
    },
    downloadLinks: {
      ios: publicStoreUrl(process.env.KORA_GO_APP_STORE_URL, 'apps.apple.com'),
      android: publicStoreUrl(process.env.KORA_GO_PLAY_STORE_URL, 'play.google.com'),
    },
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "App settings fetched successfully",
    data: {
      employees: entries,
      summary: {
        total: entries.length,
        active: settingsByStatus.active.length,
        invited: settingsByStatus.invited.length,
        disabled: settingsByStatus.disabled.length,
        expiredInvites: expiredInvites.length
      },
      settingsByStatus,
      appConfig
    }
  });
});


//OPTIONAL
// Accept KoraGo invitation
export const acceptInvitation = catchAsync(async (req, res) => {
  const { token } = req.params;
  const userId = req.user._id;

  // Validate token
  if (!token) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invitation token is required");
  }

  // Find invitation
  const invitation = await KoraGo.findOne({ 
    inviteToken: token,
    status: "invited"
  });

  if (!invitation) {
    throw new AppError(httpStatus.NOT_FOUND, "Invalid or expired invitation");
  }

  // Check token expiry
  if (invitation.inviteTokenExpiry && new Date(invitation.inviteTokenExpiry) < new Date()) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invitation has expired");
  }

  // Check if user matches the invited employee
  if (invitation.old_employee_id.toString() !== userId.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "This invitation is not for you");
  }

  // Activate access
  invitation.status = "active";
  invitation.inviteToken = null;
  invitation.inviteTokenExpiry = null;
  invitation.activatedAt = new Date();
  await invitation.save();

  // Update employee record
  await Employee.findOneAndUpdate(
    { userId: userId },
    { koraGoAccess: true }
  );

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "KoraGo access activated successfully",
    data: {
      status: "active",
      activatedAt: invitation.activatedAt
    }
  });
});

// Track app activity
export const trackAppActivity = catchAsync(async (req, res) => {
  const userId = req.user._id;
  const { deviceInfo, appVersion, location } = req.body;

  // Find KoraGo entry
  const koraGoEntry = await KoraGo.findOne({ old_employee_id: userId });

  if (!koraGoEntry) {
    throw new AppError(httpStatus.NOT_FOUND, "KoraGo access not found");
  }

  // Update activity
  koraGoEntry.lastActive = new Date();
  koraGoEntry.deviceInfo = deviceInfo || koraGoEntry.deviceInfo;
  koraGoEntry.appVersion = appVersion || koraGoEntry.appVersion;
  koraGoEntry.lastLocation = location || koraGoEntry.lastLocation;
  
  await koraGoEntry.save();

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "App activity tracked successfully",
    data: {
      lastActive: koraGoEntry.lastActive,
      status: koraGoEntry.status
    }
  });
});

// Resend invitation
export const resendInvitation = catchAsync(async (req, res) => {
  const { id } = req.params;
  const ownerId = req.user._id;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid KoraGo entry ID");
  }

  // Find KoraGo entry
  const koraGoEntry = await KoraGo.findOne({
    _id: id,
    owner_id: ownerId
  }).populate("old_employee_id", "name email");

  if (!koraGoEntry) {
    throw new AppError(httpStatus.NOT_FOUND, "KoraGo entry not found");
  }

  // Generate new token
  const newToken = crypto.randomBytes(32).toString("hex");
  const frontendUrl = process.env.FRONTEND_URL || "http://localhost:3000";
  const inviteLink = `${frontendUrl}/kora-go/accept?token=${newToken}`;
  const inviteExpiry = new Date();
  inviteExpiry.setDate(inviteExpiry.getDate() + 7);

  // Update invitation
  koraGoEntry.inviteToken = newToken;
  koraGoEntry.inviteTokenExpiry = inviteExpiry;
  koraGoEntry.status = "invited";
  await koraGoEntry.save();

  // Resend email
  const managerName = req.user.name || "Your Manager";
  await sendEmail(
    koraGoEntry.old_employee_id.email,
    "Your KoraAI Invitation (Resent)",
    inviteEmailTemplate(managerName, inviteLink)
  );

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Invitation resent successfully",
    data: {
      email: koraGoEntry.old_employee_id.email,
      inviteLink,
      expiresAt: inviteExpiry
    }
  });
});


