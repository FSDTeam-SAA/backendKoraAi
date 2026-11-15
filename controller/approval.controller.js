import mongoose from "mongoose";
import httpStatus from "http-status";
import Approval from "../model/approval.model.js";
import Notification from "../model/notification.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

// ─── getPendingApprovals ──────────────────────────────────────────────────────
export const getPendingApprovals = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, type, priority } = req.query;

  const filter = { status: "pending" };
  if (type) filter.type = type;
  if (priority) filter.priority = priority;

  const skip = (Number(page) - 1) * Number(limit);
  const [approvals, total] = await Promise.all([
    Approval.find(filter)
      .populate("requester_id", "name email role profileImage")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Approval.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Pending approvals fetched",
    data: approvals,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── getApprovalById ──────────────────────────────────────────────────────────
export const getApprovalById = catchAsync(async (req, res) => {
  const approval = await Approval.findById(req.params.id).populate(
    "requester_id",
    "name email role profileImage"
  );
  if (!approval) throw new AppError(404, "Approval not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Approval fetched",
    data: approval,
  });
});

// ─── approveItem ──────────────────────────────────────────────────────────────
export const approveItem = catchAsync(async (req, res) => {
  const { adminNote } = req.body;

  const approval = await Approval.findByIdAndUpdate(
    req.params.id,
    {
      status: "approved",
      approved_by_admin_id: req.user._id,
      adminNote: adminNote || "",
    },
    { returnDocument: 'after' }
  ).populate("requester_id", "name");

  if (!approval) throw new AppError(404, "Approval not found");

  // Notify requester
  await Notification.create({
    recipient: approval.requester_id._id,
    sender: req.user._id,
    title: "Request Approved",
    body: `Your ${approval.type.replace("_", " ")} request has been approved`,
    type: "system",
    metadata: {
      category: "approval",
      approvalId: approval._id,
      status: "approved",
    },
  });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Approval approved",
    data: approval,
  });
});

// ─── rejectItem ───────────────────────────────────────────────────────────────
export const rejectItem = catchAsync(async (req, res) => {
  const { adminNote } = req.body;

  const approval = await Approval.findByIdAndUpdate(
    req.params.id,
    {
      status: "rejected",
      approved_by_admin_id: req.user._id,
      adminNote: adminNote || "",
    },
    { returnDocument: 'after' }
  ).populate("requester_id", "name");

  if (!approval) throw new AppError(404, "Approval not found");

  await Notification.create({
    recipient: approval.requester_id._id,
    sender: req.user._id,
    title: "Request Rejected",
    body: `Your ${approval.type.replace("_", " ")} request was rejected`,
    type: "system",
    metadata: {
      category: "approval",
      approvalId: approval._id,
      status: "rejected",
    },
  });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Approval rejected",
    data: approval,
  });
});

// ─── getApprovalStats ─────────────────────────────────────────────────────────
export const getApprovalStats = catchAsync(async (req, res) => {
  const [byStatus, byPriority, byType, todayCount] = await Promise.all([
    Approval.aggregate([
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Approval.aggregate([
      { $group: { _id: "$priority", count: { $sum: 1 } } },
    ]),
    Approval.aggregate([
      { $group: { _id: "$type", count: { $sum: 1 } } },
    ]),
    Approval.countDocuments({
      createdAt: {
        $gte: new Date(new Date().setHours(0, 0, 0, 0)),
        $lte: new Date(new Date().setHours(23, 59, 59, 999)),
      },
    }),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Approval stats fetched",
    data: { byStatus, byPriority, byType, todayCount },
  });
});

// ─── getApprovalHistory ───────────────────────────────────────────────────────
export const getApprovalHistory = catchAsync(async (req, res) => {
  const { page = 1, limit = 10 } = req.query;

  const skip = (Number(page) - 1) * Number(limit);
  const [approvals, total] = await Promise.all([
    Approval.find({ status: { $in: ["approved", "rejected"] } })
      .populate("requester_id", "name email role")
      .populate("approved_by_admin_id", "name")
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Approval.countDocuments({ status: { $in: ["approved", "rejected"] } }),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Approval history fetched",
    data: approvals,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── bulkApprove ──────────────────────────────────────────────────────────────
export const bulkApprove = catchAsync(async (req, res) => {
  const { approvalIds } = req.body;

  if (!Array.isArray(approvalIds) || approvalIds.length === 0)
    throw new AppError(400, "Provide at least one approval ID");

  const result = await Approval.updateMany(
    { _id: { $in: approvalIds }, status: "pending" },
    { status: "approved", approved_by_admin_id: req.user._id }
  );

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: `${result.modifiedCount} approvals processed`,
    data: { approved: result.modifiedCount },
  });
});
