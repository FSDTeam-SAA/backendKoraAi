import mongoose from "mongoose";
import httpStatus from "http-status";
import Activity from "../model/activity.model.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

// ─── getActivityFeed ──────────────────────────────────────────────────────────
export const getActivityFeed = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, type, startDate, endDate } = req.query;

  const filter = {};
  if (type) filter.type = type;
  if (startDate && endDate) {
    filter.timestamp = {
      $gte: new Date(startDate),
      $lte: new Date(endDate),
    };
  }

  const skip = (Number(page) - 1) * Number(limit);
  const [activities, total] = await Promise.all([
    Activity.find(filter)
      .populate("user_id", "name email profileImage role")
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Activity.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Activity feed fetched",
    data: activities,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── getActivityByEntity ──────────────────────────────────────────────────────
export const getActivityByEntity = catchAsync(async (req, res) => {
  const { entityType, entityId } = req.params;
  const { page = 1, limit = 10 } = req.query;

  const filter = {
    "entity.entityType": entityType,
    "entity.entityId": entityId,
  };

  const skip = (Number(page) - 1) * Number(limit);
  const [activities, total] = await Promise.all([
    Activity.find(filter)
      .populate("user_id", "name email profileImage role")
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Activity.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Entity activity fetched",
    data: activities,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── getActivityStats ─────────────────────────────────────────────────────────
export const getActivityStats = catchAsync(async (req, res) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const [byType, todayTotal, activeUsers] = await Promise.all([
    Activity.aggregate([
      { $group: { _id: "$type", count: { $sum: 1 } } },
    ]),
    Activity.countDocuments({ timestamp: { $gte: today } }),
    Activity.aggregate([
      {
        $match: { timestamp: { $gte: today }, user_id: { $ne: null } },
      },
      { $group: { _id: "$user_id" } },
      { $count: "activeUsers" },
    ]),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Activity stats fetched",
    data: {
      byType,
      todayTotal,
      activeUsers: activeUsers[0]?.activeUsers || 0,
    },
  });
});

// ─── filterActivity ───────────────────────────────────────────────────────────
export const filterActivity = catchAsync(async (req, res) => {
  const { type, userId, entityType, startDate, endDate, page = 1, limit = 10 } =
    req.query;

  const filter = {};
  if (type) filter.type = type;
  if (userId) filter.user_id = userId;
  if (entityType) filter["entity.entityType"] = entityType;
  if (startDate && endDate) {
    filter.timestamp = {
      $gte: new Date(startDate),
      $lte: new Date(endDate),
    };
  }

  const skip = (Number(page) - 1) * Number(limit);
  const [activities, total] = await Promise.all([
    Activity.find(filter)
      .populate("user_id", "name email profileImage role")
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Activity.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Filtered activity fetched",
    data: activities,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── exportActivity ───────────────────────────────────────────────────────────
export const exportActivity = catchAsync(async (req, res) => {
  const activities = await Activity.find()
    .populate("user_id", "name")
    .sort({ timestamp: -1 })
    .limit(1000)
    .lean();

  const header = "Time,User,Action,Type,Entity\n";
  const rows = activities
    .map(
      (a) =>
        `${new Date(a.timestamp).toLocaleString()},${a.user_id?.name || "System"},${a.action},${a.type},${a.entity?.entityName || ""}`
    )
    .join("\n");

  res.setHeader("Content-Type", "text/csv");
  res.setHeader(
    "Content-Disposition",
    "attachment; filename=activity-log.csv"
  );
  res.send(header + rows);
});
