import mongoose from "mongoose";
import httpStatus from "http-status";
import SupportTicket from "../model/supportTicket.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

// A ticket is for staff and for the people it belongs to; internal notes are for staff only.
const assertTicketAccess = (ticket, user) => {
  if (user.role === "admin") return;
  const mine = [ticket.created_by_partner_id, ticket.created_by_employee_id, ticket.assigned_to_owner_id]
    .some((person) => person && String(person._id || person) === String(user._id));
  if (!mine) throw new AppError(404, "Ticket not found");
};

// ─── createTicket ─────────────────────────────────────────────────────────────
export const createTicket = catchAsync(async (req, res) => {
  const { subject, type, priority, description } = req.body;

  const ticketData = {
    subject,
    type: type || "other",
    priority: priority || "medium",
    replies: description
      ? [{ sender_id: req.user._id, message: description }]
      : [],
  };

  if (req.user.role === "sale_partner") {
    ticketData.created_by_partner_id = req.user._id;
  } else if (req.user.role === "employee") {
    ticketData.created_by_employee_id = req.user._id;
  } else {
    ticketData.created_by_partner_id = req.user._id;
  }

  const ticket = await SupportTicket.create(ticketData);

  sendResponse(res, {
    statusCode: 201,
    success: true,
    message: "Support ticket created",
    data: ticket,
  });
});

// ─── getAllTickets ────────────────────────────────────────────────────────────
export const getAllTickets = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status, priority, type } = req.query;

  const filter = {};

  if (req.user.role === "sale_partner") {
    filter.created_by_partner_id = req.user._id;
  } else if (req.user.role === "business_owner") {
    filter.assigned_to_owner_id = req.user._id;
  } else if (req.user.role === "employee") {
    filter.created_by_employee_id = req.user._id;
  }

  if (status) filter.status = status;
  if (priority) filter.priority = priority;
  if (type) filter.type = type;

  const skip = (Number(page) - 1) * Number(limit);
  const [tickets, total] = await Promise.all([
    SupportTicket.find(filter)
      .populate("created_by_partner_id", "name email")
      .populate("created_by_employee_id", "name email")
      .populate("assigned_to_admin_id", "name email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    SupportTicket.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Tickets fetched",
    data: tickets,
    meta: { total, page: Number(page), limit: Number(limit) },
  });
});

// ─── getTicketById ────────────────────────────────────────────────────────────
export const getTicketById = catchAsync(async (req, res) => {
  const ticket = await SupportTicket.findById(req.params.id)
    .populate("created_by_partner_id", "name email profileImage")
    .populate("created_by_employee_id", "name email profileImage")
    .populate("assigned_to_admin_id", "name email profileImage")
    .populate("replies.sender_id", "name profileImage role");
  if (!ticket) throw new AppError(404, "Ticket not found");

  assertTicketAccess(ticket, req.user);
  if (req.user.role !== "admin") ticket.replies = ticket.replies.filter((reply) => !reply.isInternal);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Ticket fetched",
    data: ticket,
  });
});

// ─── updateTicket ─────────────────────────────────────────────────────────────
export const updateTicket = catchAsync(async (req, res) => {
  const { status, priority, assigned_to_admin_id } = req.body;

  const ticket = await SupportTicket.findByIdAndUpdate(
    req.params.id,
    { status, priority, assigned_to_admin_id },
    { returnDocument: 'after', runValidators: true }
  );
  if (!ticket) throw new AppError(404, "Ticket not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Ticket updated",
    data: ticket,
  });
});

// ─── closeTicket ──────────────────────────────────────────────────────────────
export const closeTicket = catchAsync(async (req, res) => {
  const ticket = await SupportTicket.findByIdAndUpdate(
    req.params.id,
    { status: "closed" },
    { returnDocument: 'after' }
  );
  if (!ticket) throw new AppError(404, "Ticket not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Ticket closed",
    data: ticket,
  });
});

// ─── replyToTicket ────────────────────────────────────────────────────────────
export const replyToTicket = catchAsync(async (req, res) => {
  const { message, isInternal } = req.body;

  const ticket = await SupportTicket.findById(req.params.id);
  if (!ticket) throw new AppError(404, "Ticket not found");

  assertTicketAccess(ticket, req.user);

  ticket.replies.push({
    sender_id: req.user._id,
    message,
    isInternal: req.user.role === "admin" && Boolean(isInternal),
  });

  if (ticket.status === "open") ticket.status = "in_progress";
  await ticket.save();

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Reply added",
    data: ticket.replies[ticket.replies.length - 1],
  });
});

// ─── assignTicketToAgent ──────────────────────────────────────────────────────
export const assignTicketToAgent = catchAsync(async (req, res) => {
  const { admin_id } = req.body;

  const ticket = await SupportTicket.findByIdAndUpdate(
    req.params.id,
    { assigned_to_admin_id: admin_id, status: "in_progress" },
    { returnDocument: 'after' }
  );
  if (!ticket) throw new AppError(404, "Ticket not found");

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Ticket assigned to agent",
    data: ticket,
  });
});

// ─── getTicketStats ───────────────────────────────────────────────────────────
export const getTicketStats = catchAsync(async (req, res) => {
  const stats = await SupportTicket.aggregate([
    { $group: { _id: "$status", count: { $sum: 1 } } },
  ]);

  const priorityStats = await SupportTicket.aggregate([
    { $group: { _id: "$priority", count: { $sum: 1 } } },
  ]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Ticket stats fetched",
    data: { byStatus: stats, byPriority: priorityStats },
  });
});
