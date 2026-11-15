import mongoose from "mongoose";
import httpStatus from "http-status";
import Workflow from "../model/workflow.model.js";
import User from "../model/user.model.js";
import SalePartner from "../model/salePartner.model.js";
import Customer from "../model/customer.model.js";
import Territory from "../model/territory.model.js";
import Lead from "../model/lead.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

// ─── getAllWorkflows ───────────────────────────────────────────────────────────
export const getAllWorkflows = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, category, status } = req.query;

  const filter = {};
  if (req.user.role !== "admin") {
    filter.$or = [
      { created_by: req.user._id },
      { admin_id: req.user._id },
      { executedBy: req.user._id },
    ];
  }
  if (category) filter.category = category;
  if (status) filter.status = status;

  const skip = (Number(page) - 1) * Number(limit);
  const [workflows, total] = await Promise.all([
    Workflow.find(filter)
      .populate("executedBy", "name email")
      .populate("created_by", "name email")
      .populate("assigned_to", "name email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Workflow.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Workflows fetched",
    data: workflows,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── getWorkflowById ──────────────────────────────────────────────────────────
export const getWorkflowById = catchAsync(async (req, res) => {
  const workflow = await Workflow.findById(req.params.id).populate(
    "executedBy",
    "name email"
  );
  if (!workflow) throw new AppError(404, "Workflow not found");
  const canView =
    req.user.role === "admin" ||
    String(workflow.created_by || "") === String(req.user._id) ||
    String(workflow.admin_id || "") === String(req.user._id) ||
    String(workflow.executedBy || "") === String(req.user._id);
  if (!canView) throw new AppError(403, "Access denied");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Workflow fetched",
    data: workflow,
  });
});

// ─── executeWorkflow ──────────────────────────────────────────────────────────
export const executeWorkflow = catchAsync(async (req, res) => {
  const { workflowType, payload } = req.body;

  let result = null;
  let status = "completed";
  let errorMsg = null;

  try {
    switch (workflowType) {
      case "create_partner": {
        const { name, email, password, phoneNumber, businessName } = payload;
        const exists = await User.findOne({ email });
        if (exists) throw new Error("Email already exists");
        const user = await User.create({
          name, email, password, phoneNumber,
          role: "sale_partner", isEmailVerified: true,
        });
        await SalePartner.create({
          userId: user._id, businessName,
          created_by_admin_id: req.user._id,
        });
        result = { userId: user._id };
        break;
      }

      case "create_customer": {
        const customer = await Customer.create({
          ...payload,
          partner_id: req.user._id,
        });
        result = { customerId: customer._id };
        break;
      }

      case "assign_territory": {
        const { partnerId, territoryId } = payload;
        await SalePartner.findOneAndUpdate(
          { userId: partnerId },
          { territory_id: territoryId }
        );
        await Territory.findByIdAndUpdate(territoryId, {
          assigned_partner_id: partnerId,
          status: "active",
        });
        result = { assigned: true };
        break;
      }

      case "reassign_leads": {
        const { fromPartnerId, toPartnerId } = payload;
        const updated = await Lead.updateMany(
          { owner_id: fromPartnerId },
          { owner_id: toPartnerId }
        );
        result = { reassigned: updated.modifiedCount };
        break;
      }

      case "bulk_assign_leads": {
        const { leadIds, toPartnerId } = payload;
        const updated = await Lead.updateMany(
          { _id: { $in: leadIds } },
          { owner_id: toPartnerId }
        );
        result = { assigned: updated.modifiedCount };
        break;
      }

      case "change_lead_status": {
        const { leadIds, newStatus } = payload;
        await Lead.updateMany(
          { _id: { $in: leadIds } },
          { status: newStatus }
        );
        result = { updated: leadIds.length };
        break;
      }

      case "reset_password": {
        const user = await User.findById(payload.userId);
        if (!user) throw new Error("User not found");
        user.password = payload.newPassword;
        await user.save();
        result = { reset: true };
        break;
      }

      case "unlock_account": {
        await User.findByIdAndUpdate(payload.userId, { isBlocked: false });
        result = { unlocked: true };
        break;
      }

      case "cancel_subscription": {
        result = { cancelled: true, userId: payload.userId };
        break;
      }

      default:
        throw new Error(`Unknown workflow type: ${workflowType}`);
    }
  } catch (err) {
    status = "failed";
    errorMsg = err.message;
  }

  const workflow = await Workflow.create({
    name: workflowType.replace(/_/g, " "),
    category: payload?.category || "system_operations",
    admin_id: req.user.role === "admin" ? req.user._id : null,
    created_by: req.user._id,
    workflow_type: workflowType,
    status,
    executedAt: new Date(),
    executedBy: req.user._id,
    payload,
    result: errorMsg ? { error: errorMsg } : result,
  });

  if (status === "failed") {
    throw new AppError(400, errorMsg);
  }

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: `Workflow "${workflowType}" executed successfully`,
    data: { workflow, result },
  });
});

// ─── getWorkflowHistory ───────────────────────────────────────────────────────
export const getWorkflowHistory = catchAsync(async (req, res) => {
  const { page = 1, limit = 10 } = req.query;
  const filter =
    req.user.role === "admin"
      ? {}
      : {
          $or: [
            { created_by: req.user._id },
            { admin_id: req.user._id },
            { executedBy: req.user._id },
          ],
        };

  const skip = (Number(page) - 1) * Number(limit);
  const [workflows, total] = await Promise.all([
    Workflow.find(filter)
      .populate("executedBy", "name email")
      .populate("created_by", "name email")
      .populate("assigned_to", "name email")
      .sort({ executedAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Workflow.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Workflow history fetched",
    data: workflows,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── createCustomWorkflow ─────────────────────────────────────────────────────
export const createCustomWorkflow = catchAsync(async (req, res) => {
  const { name, category, payload, workflow_type, priority, status, steps, assigned_to } = req.body;

  const workflow = await Workflow.create({
    name,
    category,
    admin_id: req.user.role === "admin" ? req.user._id : null,
    created_by: req.user._id,
    assigned_to: assigned_to || req.user._id,
    workflow_type,
    priority,
    payload,
    status: status || "open",
    steps: Array.isArray(steps) ? steps : [],
    activities: [{ action: "Workflow created", timestamp: new Date() }],
  });

  sendResponse(res, {
    statusCode: 201,
    success: true,
    message: "Custom workflow created",
    data: workflow,
  });
});

// ─── updateWorkflow ───────────────────────────────────────────────────────────
export const updateWorkflow = catchAsync(async (req, res) => {
  const { name, category, payload, status, priority, assigned_to, steps, activities } = req.body;

  const existing = await Workflow.findById(req.params.id);
  if (!existing) throw new AppError(404, "Workflow not found");
  const canUpdate =
    req.user.role === "admin" ||
    String(existing.created_by || "") === String(req.user._id) ||
    String(existing.admin_id || "") === String(req.user._id);
  if (!canUpdate) throw new AppError(403, "Access denied");

  const workflow = await Workflow.findByIdAndUpdate(
    req.params.id,
    { name, category, payload, status, priority, assigned_to, steps, activities },
    { returnDocument: 'after', runValidators: true }
  );
  if (!workflow) throw new AppError(404, "Workflow not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Workflow updated",
    data: workflow,
  });
});

// ─── getWorkflowStats ─────────────────────────────────────────────────────────
export const getWorkflowStats = catchAsync(async (req, res) => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const filter =
    req.user.role === "admin"
      ? {}
      : {
          $or: [
            { created_by: req.user._id },
            { admin_id: req.user._id },
            { executedBy: req.user._id },
          ],
        };

  const [byStatus, executedToday, pendingApprovals] = await Promise.all([
    Workflow.aggregate([
      { $match: filter },
      { $group: { _id: "$status", count: { $sum: 1 } } },
    ]),
    Workflow.countDocuments({ ...filter, executedAt: { $gte: today } }),
    Workflow.countDocuments({ ...filter, status: { $in: ["pending", "waiting"] } }),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Workflow stats fetched",
    data: { byStatus, executedToday, pendingApprovals },
  });
});
