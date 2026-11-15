import mongoose from "mongoose";
import httpStatus from "http-status";
import Notification from "../model/notification.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { emitNotificationUnreadCount } from "../utils/notification.service.js";

const ensureValidObjectId = (id, fieldName = "id") => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
};

export const getNotifications = catchAsync(async (req, res) => {
  const {
    page = 1,
    limit = 20,
    type,
    isRead,
  } = req.query;

  const query = {
    recipient: req.user._id,
  };

  if (type) {
    query.type = type;
  }

  if (isRead === "true") {
    query.isRead = true;
  }

  if (isRead === "false") {
    query.isRead = false;
  }

  const pageNumber = Math.max(Number(page) || 1, 1);
  const limitNumber = Math.max(Number(limit) || 20, 1);
  const skip = (pageNumber - 1) * limitNumber;

  const notifications = await Notification.find(query)
    .populate("sender", "name email profileImage role")
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(limitNumber);

  const total = await Notification.countDocuments(query);
  const unreadCount = await Notification.countDocuments({
    recipient: req.user._id,
    isRead: false,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Notifications retrieved successfully",
    data: {
      notifications,
      unreadCount,
      pagination: {
        page: pageNumber,
        limit: limitNumber,
        total,
        totalPages: Math.ceil(total / limitNumber),
      },
    },
  });
});

export const getUnreadNotificationCount = catchAsync(async (req, res) => {
  const unreadCount = await Notification.countDocuments({
    recipient: req.user._id,
    isRead: false,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Unread notification count retrieved successfully",
    data: {
      unreadCount,
    },
  });
});

export const markNotificationAsRead = catchAsync(async (req, res) => {
  const { id } = req.params;

  ensureValidObjectId(id, "notification id");

  const notification = await Notification.findOne({
    _id: id,
    recipient: req.user._id,
  }).populate("sender", "name email profileImage role");

  if (!notification) {
    throw new AppError(httpStatus.NOT_FOUND, "Notification not found");
  }

  if (!notification.isRead) {
    notification.isRead = true;
    notification.readAt = new Date();
    await notification.save();
  }

  const unreadCount = await emitNotificationUnreadCount(req.user._id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Notification marked as read successfully",
    data: {
      notification,
      unreadCount,
    },
  });
});

export const markAllNotificationsAsRead = catchAsync(async (req, res) => {
  await Notification.updateMany(
    {
      recipient: req.user._id,
      isRead: false,
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    }
  );

  const unreadCount = await emitNotificationUnreadCount(req.user._id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "All notifications marked as read successfully",
    data: {
      unreadCount,
    },
  });
});

export const deleteNotification = catchAsync(async (req, res) => {
  const { id } = req.params;

  ensureValidObjectId(id, "notification id");

  const notification = await Notification.findOneAndDelete({
    _id: id,
    recipient: req.user._id,
  });

  if (!notification) {
    throw new AppError(httpStatus.NOT_FOUND, "Notification not found");
  }

  const unreadCount = await emitNotificationUnreadCount(req.user._id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Notification deleted successfully",
    data: {
      unreadCount,
    },
  });
});
