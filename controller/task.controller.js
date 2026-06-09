import mongoose from "mongoose";
import httpStatus from "http-status";
import Task from "../model/task.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

export const createTask = catchAsync(async (req, res) => {
  const { employees_id, title, description, priority, dueDate } = req.body;
  const userId = req.user._id;

  if (!employees_id || !title) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: employees_id and title must be provided"
    );
  }

  if (!mongoose.Types.ObjectId.isValid(employees_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  const task = await Task.create({
    owner_id: userId,
    employees_id,
    title: title.trim(),
    description: description?.trim(),
    priority,
    dueDate: dueDate ? new Date(dueDate) : undefined,
    status: "pending",
  });

  const populatedTask = await Task.findById(task._id)
    .populate("employees_id", "name profileImage")
    .populate("owner_id", "name email");

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Task assigned successfully",
    data: populatedTask,
  });
});

export const getTasks = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, employees_id, status, priority } = req.query;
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

  if (status) filter.status = status;
  if (priority) filter.priority = priority;

  const skip = (Number(page) - 1) * Number(limit);

  const [tasks, total] = await Promise.all([
    Task.find(filter)
      .populate("employees_id", "name profileImage")
      .populate("owner_id", "name email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Task.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Tasks fetched successfully",
    data: tasks,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit),
    },
  });
});

export const getTaskById = catchAsync(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid task ID");
  }

  const task = await Task.findById(id)
    .populate("employees_id", "name profileImage")
    .populate("owner_id", "name email");

  if (!task) {
    throw new AppError(httpStatus.NOT_FOUND, "Task not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Task fetched successfully",
    data: task,
  });
});

export const updateTask = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = { ...req.body };

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid task ID");
  }

  if (updateData.employees_id && !mongoose.Types.ObjectId.isValid(updateData.employees_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  if (updateData.title) updateData.title = updateData.title.trim();
  if (updateData.description) updateData.description = updateData.description.trim();
  if (updateData.dueDate) updateData.dueDate = new Date(updateData.dueDate);

  const task = await Task.findByIdAndUpdate(id, updateData, {
    new: true,
    runValidators: true,
  })
    .populate("employees_id", "name profileImage")
    .populate("owner_id", "name email");

  if (!task) {
    throw new AppError(httpStatus.NOT_FOUND, "Task not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Task updated successfully",
    data: task,
  });
});

export const updateTaskStatus = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid task ID");
  }

  if (!status) {
    throw new AppError(httpStatus.BAD_REQUEST, "Status is required");
  }

  const task = await Task.findByIdAndUpdate(
    id,
    { status },
    { new: true, runValidators: true }
  )
    .populate("employees_id", "name profileImage")
    .populate("owner_id", "name email");

  if (!task) {
    throw new AppError(httpStatus.NOT_FOUND, "Task not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Task status updated successfully",
    data: task,
  });
});

export const deleteTask = catchAsync(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid task ID");
  }

  const task = await Task.findByIdAndDelete(id);

  if (!task) {
    throw new AppError(httpStatus.NOT_FOUND, "Task not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Task deleted successfully",
    data: task,
  });
});