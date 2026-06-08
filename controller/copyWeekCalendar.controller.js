import mongoose from "mongoose";
import httpStatus from "http-status";
import Appointment from "../model/appointment.model.js";
import Block from "../model/block.model.js";
import Task from "../model/task.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

const addDays = (date, days) => {
  return new Date(new Date(date).getTime() + days * 24 * 60 * 60 * 1000);
};

export const copyWeekCalendar = catchAsync(async (req, res) => {
  const {
    sourceWeekStart,
    targetWeekStart,
    employees_id,
    copyAppointments = true,
    copyBlocks = true,
    copyTasks = true,
  } = req.body;

  const userId = req.user._id;

  if (!sourceWeekStart || !targetWeekStart) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: sourceWeekStart and targetWeekStart must be provided"
    );
  }

  if (employees_id && !mongoose.Types.ObjectId.isValid(employees_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  const sourceStart = new Date(sourceWeekStart);
  const sourceEnd = addDays(sourceStart, 7);
  const targetStart = new Date(targetWeekStart);

  const dayDiff = (targetStart - sourceStart) / (1000 * 60 * 60 * 24);

  const baseFilter = {
    owner_id: userId,
  };

  if (employees_id) {
    baseFilter.employees_id = employees_id;
  }

  let insertedAppointments = [];
  let insertedBlocks = [];
  let insertedTasks = [];

  if (copyAppointments) {
    const appointments = await Appointment.find({
      ...baseFilter,
      date_time: {
        $gte: sourceStart,
        $lt: sourceEnd,
      },
    });

    const copiedAppointments = appointments.map((item) => {
      const appointment = item.toObject();

      delete appointment._id;
      delete appointment.createdAt;
      delete appointment.updatedAt;

      appointment.date_time = addDays(item.date_time, dayDiff);
      appointment.status = "pending";

      return appointment;
    });

    if (copiedAppointments.length) {
      insertedAppointments = await Appointment.insertMany(copiedAppointments);
    }
  }

  if (copyBlocks) {
    const blocks = await Block.find({
      ...baseFilter,
      startDateTime: {
        $gte: sourceStart,
        $lt: sourceEnd,
      },
    });

    const copiedBlocks = blocks.map((item) => {
      const block = item.toObject();

      delete block._id;
      delete block.createdAt;
      delete block.updatedAt;

      block.startDateTime = addDays(item.startDateTime, dayDiff);
      block.endDateTime = addDays(item.endDateTime, dayDiff);

      return block;
    });

    if (copiedBlocks.length) {
      insertedBlocks = await Block.insertMany(copiedBlocks);
    }
  }

  if (copyTasks) {
    const tasks = await Task.find({
      ...baseFilter,
      dueDate: {
        $gte: sourceStart,
        $lt: sourceEnd,
      },
    });

    const copiedTasks = tasks.map((item) => {
      const task = item.toObject();

      delete task._id;
      delete task.createdAt;
      delete task.updatedAt;

      task.dueDate = item.dueDate ? addDays(item.dueDate, dayDiff) : undefined;
      task.status = "pending";

      return task;
    });

    if (copiedTasks.length) {
      insertedTasks = await Task.insertMany(copiedTasks);
    }
  }

  const totalCopied =
    insertedAppointments.length + insertedBlocks.length + insertedTasks.length;

  if (!totalCopied) {
    throw new AppError(httpStatus.NOT_FOUND, "No calendar data found in source week");
  }

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Week calendar copied successfully",
    data: {
      appointments: insertedAppointments,
      blocks: insertedBlocks,
      tasks: insertedTasks,
    },
    meta: {
      totalAppointmentsCopied: insertedAppointments.length,
      totalBlocksCopied: insertedBlocks.length,
      totalTasksCopied: insertedTasks.length,
      totalCopied,
    },
  });
});