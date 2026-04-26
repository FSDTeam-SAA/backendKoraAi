import httpStatus from "http-status";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import AppError from "../errors/AppError.js";
import sendResponse from "../utils/sendResponse.js";
import catchAsync from "../utils/catchAsync.js";
import User from "../model/user.model.js";

const allowedServices = [
  "Residential",
  "Retail",
  "Commercial Spa Service",
  "Vacation rental",
  "Religious Institution",
  "Health Clubs & Fitness Center",
  "Professional Sports Teams",
  "Manufacture Warranty",
  "Insurance Repair",
];

export const getProfile = catchAsync(async (req, res) => {
  const user = await User.findById(req.user?._id).select(
    "-password -refreshToken -otp -resetPasswordOtp"
  );

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Profile fetched successfully",
    data: {
      _id: user._id,
      name: user.name,
      email: user.email,
      phoneNumber: user.phoneNumber || "",
      profileImage: user.profileImage || { public_id: "", url: "" },
      role: user.role,
      service: user.service || "",
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  });
});

export const updateProfile = catchAsync(async (req, res) => {
  const { name, phoneNumber, service } = req.body;

  const user = await User.findById(req.user?._id);

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }

  const trimmedName =
    name !== undefined && name !== null ? String(name).trim() : "";
  const trimmedService =
    service !== undefined && service !== null ? String(service).trim() : "";
  const trimmedPhoneNumber =
    phoneNumber !== undefined && phoneNumber !== null
      ? String(phoneNumber).trim()
      : "";

  if (!trimmedName) {
    throw new AppError(httpStatus.BAD_REQUEST, "Name is required");
  }

  if (!trimmedService) {
    throw new AppError(httpStatus.BAD_REQUEST, "Service is required");
  }

  if (!allowedServices.includes(trimmedService)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid service selected");
  }

  user.name = trimmedName;
  user.service = trimmedService;
  user.phoneNumber = trimmedPhoneNumber;

  if (req.file) {
    const upload = await uploadOnCloudinary(req.file.buffer);

    user.profileImage = {
      public_id: upload.public_id,
      url: upload.secure_url,
    };
  }

  await user.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Profile updated successfully",
    data: {
      _id: user._id,
      name: user.name,
      email: user.email,
      phoneNumber: user.phoneNumber || "",
      profileImage: user.profileImage || { public_id: "", url: "" },
      role: user.role,
      service: user.service || "",
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  });
});

export const changePassword = catchAsync(async (req, res) => {
  const { currentPassword, newPassword, confirmNewPassword } = req.body;

  if (!currentPassword || !newPassword || !confirmNewPassword) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Current password, new password and confirm new password are required"
    );
  }

  if (newPassword !== confirmNewPassword) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "New password and confirm new password do not match"
    );
  }

  if (currentPassword === newPassword) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Current password and new password cannot be same"
    );
  }

  if (String(newPassword).length < 6) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "New password must be at least 6 characters"
    );
  }

  const user = await User.findById(req.user?._id).select("+password");

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }

  const isPasswordMatched = await user.comparePassword(currentPassword);

  if (!isPasswordMatched) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Current password is incorrect"
    );
  }

  user.password = newPassword;
  user.refreshToken = null;
  await user.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Password changed successfully",
    data: null,
  });
});