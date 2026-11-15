import mongoose from "mongoose";
import httpStatus from "http-status";
import Block from "../model/block.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

export const createBlock = catchAsync(async (req, res) => {
  const { employees_id, title, type, startDateTime, endDateTime, note } = req.body;
  const userId = req.user._id;

  if (!employees_id || !title || !startDateTime || !endDateTime) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: employees_id, title, startDateTime, endDateTime must be provided"
    );
  }

  if (!mongoose.Types.ObjectId.isValid(employees_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  if (new Date(startDateTime) >= new Date(endDateTime)) {
    throw new AppError(httpStatus.BAD_REQUEST, "End time must be greater than start time");
  }

  const block = await Block.create({
    owner_id: userId,
    employees_id,
    title: title.trim(),
    type,
    startDateTime: new Date(startDateTime),
    endDateTime: new Date(endDateTime),
    note: note?.trim(),
  });

  const populatedBlock = await Block.findById(block._id)
    .populate("employees_id", "name profileImage")
    .populate("owner_id", "name email");

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Block created successfully",
    data: populatedBlock,
  });
});

export const getBlocks = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, employees_id, startDate, endDate, type } = req.query;
  const userId = req.user._id;
  const userRole = req.user.role;

  const filter = {};

  if (userRole === "business_owner") {
    filter.owner_id = userId;
  }

  if (userRole === "employee") {
    filter.employees_id = userId;
  }

  if (employees_id) {
    if (!mongoose.Types.ObjectId.isValid(employees_id)) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
    }

    filter.employees_id = employees_id;
  }

  if (type) {
    filter.type = type;
  }

  if (startDate && endDate) {
    filter.startDateTime = {
      $gte: new Date(startDate),
      $lte: new Date(endDate),
    };
  }

  const skip = (Number(page) - 1) * Number(limit);

  const [blocks, total] = await Promise.all([
    Block.find(filter)
      .populate("employees_id", "name profileImage")
      .populate("owner_id", "name email")
      .sort({ startDateTime: 1 })
      .skip(skip)
      .limit(Number(limit)),
    Block.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Blocks fetched successfully",
    data: blocks,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit),
    },
  });
});

export const getBlockById = catchAsync(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid block ID");
  }

  const block = await Block.findById(id)
    .populate("employees_id", "name profileImage")
    .populate("owner_id", "name email");

  if (!block) {
    throw new AppError(httpStatus.NOT_FOUND, "Block not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Block fetched successfully",
    data: block,
  });
});

export const updateBlock = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = { ...req.body };

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid block ID");
  }

  if (updateData.employees_id && !mongoose.Types.ObjectId.isValid(updateData.employees_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  if (updateData.title) {
    updateData.title = updateData.title.trim();
  }

  if (updateData.note) {
    updateData.note = updateData.note.trim();
  }

  if (updateData.startDateTime) {
    updateData.startDateTime = new Date(updateData.startDateTime);
  }

  if (updateData.endDateTime) {
    updateData.endDateTime = new Date(updateData.endDateTime);
  }

  if (
    updateData.startDateTime &&
    updateData.endDateTime &&
    updateData.startDateTime >= updateData.endDateTime
  ) {
    throw new AppError(httpStatus.BAD_REQUEST, "End time must be greater than start time");
  }

  const block = await Block.findByIdAndUpdate(id, updateData, {
    returnDocument: 'after',
    runValidators: true,
  })
    .populate("employees_id", "name profileImage")
    .populate("owner_id", "name email");

  if (!block) {
    throw new AppError(httpStatus.NOT_FOUND, "Block not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Block updated successfully",
    data: block,
  });
});

export const deleteBlock = catchAsync(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid block ID");
  }

  const block = await Block.findByIdAndDelete(id);

  if (!block) {
    throw new AppError(httpStatus.NOT_FOUND, "Block not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Block deleted successfully",
    data: block,
  });
});