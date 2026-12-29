import mongoose from "mongoose";
import httpStatus from "http-status";
import Request from "../model/request.model.js";
import Notification from "../model/notification.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { assertPermission } from "../utils/novyaPermissions.js";
import sendResponse from "../utils/sendResponse.js";


export const createRequest = catchAsync(async (req, res) => {
  const { type, dateRange, durationMinutes, reason, owner_id } = req.body;

  const request = await Request.create({
    employees_id: req.user._id,
    owner_id,
    type,
    dateRange,
    durationMinutes,
    reason,
  });

 
  await Notification.create({
    recipient: owner_id,
    sender: req.user._id,
    title: "New Employee Request",
    body: `An employee submitted a ${type.replace("_", " ")} request`,
    type: "system",
    metadata: {
      category: "request",
      requestType: type,
    },
  });

  sendResponse(res, {
    statusCode: 201,
    success: true,
    message: "Request submitted successfully",
    data: request,
  });
});


// Which requests a caller may read: an owner's business, an employee's own, or (for platform administrators) all.
const readScope = async (user) => {
  if (user.role === "business_owner") return { owner_id: user._id };
  if (user.role === "employee") return { employees_id: user._id };
  if (user.role === "admin") {
    await assertPermission(user, "platform.administer");
    return {};
  }
  throw new AppError(403, "You do not have access to these requests");
};

export const getAllRequests = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status, type } = req.query;

  const filter = await readScope(req.user);

  if (status) filter.status = status;
  if (type) filter.type = type;

  const skip = (Number(page) - 1) * Number(limit);
  const [requests, total] = await Promise.all([
    Request.find(filter)
      .populate("employees_id", "name email profileImage")
      .populate("owner_id", "name email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Request.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Requests fetched",
    data: requests,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── getRequestById ───────────────────────────────────────────────────────────
export const getRequestById = catchAsync(async (req, res) => {
  const request = await Request.findOne({ _id: req.params.id, ...(await readScope(req.user)) })
    .populate("employees_id", "name email profileImage")
    .populate("owner_id", "name email");
  if (!request) throw new AppError(404, "Request not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Request fetched",
    data: request,
  });
});

// ─── approveRequest ───────────────────────────────────────────────────────────
export const approveRequest = catchAsync(async (req, res) => {
  const { adminNote } = req.body;

  const request = await Request.findOneAndUpdate(
    { _id: req.params.id, owner_id: req.user._id },
    { status: "approved", adminNote: adminNote || "" },
    { returnDocument: 'after' }
  ).populate("employees_id", "name");

  if (!request) throw new AppError(404, "Request not found");

  // Notify employee
  await Notification.create({
    recipient: request.employees_id._id,
    sender: req.user._id,
    title: "Request Approved",
    body: `Your ${request.type.replace("_", " ")} request has been approved`,
    type: "system",
    metadata: {
      category: "request",
      requestId: request._id,
      status: "approved",
    },
  });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Request approved",
    data: request,
  });
});

// ─── rejectRequest ────────────────────────────────────────────────────────────
export const rejectRequest = catchAsync(async (req, res) => {
  const { adminNote } = req.body;

  const request = await Request.findOneAndUpdate(
    { _id: req.params.id, owner_id: req.user._id },
    { status: "rejected", adminNote: adminNote || "" },
    { returnDocument: 'after' }
  ).populate("employees_id", "name");

  if (!request) throw new AppError(404, "Request not found");

  // Notify employee
  await Notification.create({
    recipient: request.employees_id._id,
    sender: req.user._id,
    title: "Request Rejected",
    body: `Your ${request.type.replace("_", " ")} request was rejected`,
    type: "system",
    metadata: {
      category: "request",
      requestId: request._id,
      status: "rejected",
    },
  });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Request rejected",
    data: request,
  });
});

// ─── getRequestHistory ────────────────────────────────────────────────────────
export const getRequestHistory = catchAsync(async (req, res) => {
  const filter = await readScope(req.user);

  const requests = await Request.find({
    ...filter,
    status: { $in: ["approved", "rejected"] },
  })
    .populate("employees_id", "name email profileImage")
    .sort({ updatedAt: -1 });

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Request history fetched",
    data: requests,
  });
});
