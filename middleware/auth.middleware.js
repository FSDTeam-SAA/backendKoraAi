import jwt from "jsonwebtoken";
import httpStatus from "http-status";
import AppError from "../errors/AppError.js";
import User from "../model/user.model.js";
import catchAsync from "../utils/catchAsync.js";
import {NvAuthSession} from '../model/salesExperience.model.js';

export const protect = catchAsync(async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];

  if (!token) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Token not found");
  }

  let decoded;
  try {
    decoded = jwt.verify(token, process.env.JWT_ACCESS_SECRET);
    if (decoded.token_use === 'refresh') throw new Error('Access token required');
  } catch (error) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Invalid or expired token");
  }

  // The user and the session row are independent lookups: run them together (one database
  // round trip instead of two on every authenticated request).
  const [user, sessionActive] = await Promise.all([
    User.findById(decoded._id),
    decoded.sid
      ? NvAuthSession.exists({ _id: decoded.sid, user_id: decoded._id, revokedAt: null, expiresAt: { $gt: new Date() } })
      : true,
  ]);
  if (!user) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not found");
  }

  if (user.isBlocked) {
    throw new AppError(httpStatus.FORBIDDEN, "User is blocked");
  }
  if ((decoded.tokenVersion ?? 0) !== (user.tokenVersion ?? 0)) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Session revoked. Sign in again.");
  }

  req.user = user;
  if (!sessionActive) throw new AppError(401, 'Session revoked. Sign in again.');
  req.auth = decoded;
  next();
});

// Accounts still on a temporary (invite) password must set their own before using admin APIs.
// /user/change-password and /auth/* stay reachable because they are mounted outside the guarded routers.
export const requirePasswordChanged = (req, res, next) => {
  if (req.user?.mustChangePassword) {
    return next(new AppError(httpStatus.FORBIDDEN, "Password change required: set a new password before continuing"));
  }
  next();
};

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



// only sale partner
export const isSalePartner = catchAsync(async (req, res, next) => {
  if (req.user?.role !== "sale_partner") {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Access denied. Sale Partner only."
    );
  }

  next();
});

// admin or sale partner
export const isAdminOrPartner = catchAsync(async (req, res, next) => {
  const allowedRoles = ["admin", "sale_partner"];

  if (!allowedRoles.includes(req.user?.role)) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Access denied."
    );
  }

  next();
});


export const isBusinessOwner = catchAsync(async (req, res, next) => {
  if (req.user?.role !== "business_owner") {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Access denied. Business Owner only."
    );
  }

  next();
});

// business owner or employee
export const isOwnerOrEmployee = catchAsync(async (req, res, next) => {
  const allowedRoles = ["business_owner", "employee"];

  if (!allowedRoles.includes(req.user?.role)) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Access denied."
    );
  }

  next();
});
