import jwt from "jsonwebtoken";
import httpStatus from "http-status";
import AppError from "../errors/AppError.js";
import User from "../model/user.model.js";
import catchAsync from "../utils/catchAsync.js";

export const protect = catchAsync(async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];

  if (!token) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Token not found");
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
  } catch (error) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Invalid or expired token");
  }

  const user = await User.findById(decoded._id);
  if (!user) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not found");
  }

  if (user.isBlocked) {
    throw new AppError(httpStatus.FORBIDDEN, "User is blocked");
  }

  req.user = user;
  next();
});

// only employee
export const isEmployee = catchAsync(async (req, res, next) => {
  if (req.user?.role !== "employee") {
    throw new AppError(httpStatus.FORBIDDEN, "Access denied. Employee only.");
  }
  next();
});

// only user
export const isUser = catchAsync(async (req, res, next) => {
  if (req.user?.role !== "user") {
    throw new AppError(httpStatus.FORBIDDEN, "Access denied. User only.");
  }
  next();
});

// only admin
export const isAdmin = catchAsync(async (req, res, next) => {
  if (req.user?.role !== "admin") {
    throw new AppError(httpStatus.FORBIDDEN, "Access denied. Admin only.");
  }
  next();
});