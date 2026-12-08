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

const parseSettingsPayload = (settings) => {
  if (!settings) return null;
  if (typeof settings === "object") return settings;
  try {
    return JSON.parse(settings);
  } catch {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid settings payload");
  }
};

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
      jobTitle: user.jobTitle || "",
      businessName: user.businessName || "",
      businessEmail: user.businessEmail || "",
      businessAddress: user.businessAddress || "",
      website: user.website || "",
      timezone: user.timezone || "",
      bio: user.bio || "",
      settings: user.settings || {},
      emailProviders: (user.emailProviders || []).map((provider) => ({
        provider: provider.provider,
        providerEmail: provider.providerEmail || "",
        connectedAt: provider.connectedAt,
        updatedAt: provider.updatedAt,
      })),
      role: user.role,
      isEmailVerified: user.isEmailVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
  });
});

export const updateProfile = catchAsync(async (req, res) => {
  const {
    name,
    email,
    phoneNumber,
    jobTitle,
    businessName,
    businessEmail,
    businessAddress,
    website,
    timezone,
    bio,
    settings,
  } = req.body;

  const user = await User.findById(req.user?._id);

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }

  if (name !== undefined && name !== null) {
    const trimmed = String(name).trim();
    if (!trimmed) throw new AppError(httpStatus.BAD_REQUEST, "Name cannot be empty");
    user.name = trimmed;
  }

  if (email !== undefined && email !== null) {
    const trimmedEmail = String(email).trim().toLowerCase();
    if (!trimmedEmail) throw new AppError(httpStatus.BAD_REQUEST, "Email cannot be empty");
    const existingEmailUser = await User.findOne({
      email: trimmedEmail,
      _id: { $ne: user._id },
    });
    if (existingEmailUser) {
      throw new AppError(httpStatus.CONFLICT, "Email is already in use");
    }
    user.email = trimmedEmail;
  }

  if (phoneNumber !== undefined && phoneNumber !== null) {
    user.phoneNumber = String(phoneNumber).trim();
  }

  if (jobTitle !== undefined && jobTitle !== null) {
    user.jobTitle = String(jobTitle).trim();
  }

  if (businessName !== undefined && businessName !== null) {
    user.businessName = String(businessName).trim();
  }

  if (businessEmail !== undefined && businessEmail !== null) {
    user.businessEmail = String(businessEmail).trim().toLowerCase();
  }

  if (businessAddress !== undefined && businessAddress !== null) {
    user.businessAddress = String(businessAddress).trim();
  }

  if (website !== undefined && website !== null) {
    user.website = String(website).trim();
  }

  if (timezone !== undefined && timezone !== null) {
    user.timezone = String(timezone).trim();
  }

  if (bio !== undefined && bio !== null) {
    user.bio = String(bio).trim();
  }

  const parsedSettings = parseSettingsPayload(settings);
  if (parsedSettings) {
    user.settings = {
      ...(user.settings?.toObject ? user.settings.toObject() : user.settings || {}),
      ...parsedSettings,
    };
  }

  if (req.file) {
    const uploaded = await uploadOnCloudinary(req.file.buffer);
    user.profileImage = {
      public_id: uploaded.public_id,
      url: uploaded.secure_url,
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
      jobTitle: user.jobTitle || "",
      businessName: user.businessName || "",
      businessEmail: user.businessEmail || "",
      businessAddress: user.businessAddress || "",
      website: user.website || "",
      timezone: user.timezone || "",
      bio: user.bio || "",
      settings: user.settings || {},
      role: user.role,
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

  if (String(newPassword).length < 8 || String(newPassword).length > 128) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "New password must be 8-128 characters"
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
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.refreshToken = null;
  await user.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Password changed successfully",
    data: null,
  });
});







////DASHBOARD//////////////////


// import mongoose from "mongoose";
// import httpStatus from "http-status";
// import User from "../model/user.model.js";
// import AppError from "../errors/AppError.js";
// import catchAsync from "../utils/catchAsync.js";
// import sendResponse from "../utils/sendResponse.js";
// import { uploadOnCloudinary, deleteFromCloudinary } from "../utils/commonMethod.js";

// export const getProfile = catchAsync(async (req, res) => {
//   const userId = req.user._id;

//   // Validate user ID
//   if (!mongoose.Types.ObjectId.isValid(userId)) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Invalid user ID");
//   }

//   // Find user
//   const user = await User.findById(userId)
//     .select("-password -refreshToken -resetPasswordOTP -resetPasswordOTPExpiry -otp -otpExpiry");

//   // Check if user exists
//   if (!user) {
//     throw new AppError(httpStatus.NOT_FOUND, "User not found");
//   }

//   // Get additional user statistics based on role
//   let stats = {};
  
//   if (user.role === "sale_partner") {
//     const SalePartner = await import("../model/salePartner.model.js").then(m => m.default);
//     const partner = await SalePartner.findOne({ userId: user._id });
//     if (partner) {
//       stats = {
//         businessName: partner.businessName,
//         commissionRate: partner.commissionRate,
//         tier: partner.tier,
//         totalEarnings: partner.totalEarnings,
//         dealsClosedCount: partner.dealsClosedCount
//       };
//     }
//   } else if (user.role === "business_owner") {
//     const Shop = await import("../model/shop.model.js").then(m => m.default);
//     const shopCount = await Shop.countDocuments({ userId: user._id });
//     stats = {
//       shopCount,
//       isEmailVerified: user.isEmailVerified
//     };
//   }

//   // Send response
//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Profile fetched successfully",
//     data: {
//       ...user.toObject(),
//       stats
//     }
//   });
// });

// export const updateProfile = catchAsync(async (req, res) => {
//   const { name, phoneNumber } = req.body;
//   const userId = req.user._id;

//   // Validate user ID
//   if (!mongoose.Types.ObjectId.isValid(userId)) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Invalid user ID");
//   }

//   // Prepare update data
//   const updateData = {};
  
//   if (name) {
//     if (name.trim().length < 2) {
//       throw new AppError(httpStatus.BAD_REQUEST, "Name must be at least 2 characters long");
//     }
//     updateData.name = name.trim();
//   }
  
//   if (phoneNumber) {
//     const phoneRegex = /^[+]?[(]?[0-9]{1,4}[)]?[-\s.]?[(]?[0-9]{1,4}[)]?[-\s.]?[0-9]{1,9}$/;
//     if (!phoneRegex.test(phoneNumber)) {
//       throw new AppError(httpStatus.BAD_REQUEST, "Invalid phone number format");
//     }
//     updateData.phoneNumber = phoneNumber.trim();
//   }

//   // Check if at least one field is provided
//   if (Object.keys(updateData).length === 0) {
//     throw new AppError(httpStatus.BAD_REQUEST, "At least one field (name or phoneNumber) is required");
//   }

//   // Update user
//   const user = await User.findByIdAndUpdate(
//     userId,
//     updateData,
//     { new: true, runValidators: true }
//   ).select("-password -refreshToken -resetPasswordOTP -resetPasswordOTPExpiry -otp -otpExpiry");

//   // Check if user exists
//   if (!user) {
//     throw new AppError(httpStatus.NOT_FOUND, "User not found");
//   }

//   // Send response
//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Profile updated successfully",
//     data: user
//   });
// });

// export const changePassword = catchAsync(async (req, res) => {
//   const { currentPassword, newPassword } = req.body;
//   const userId = req.user._id;

//   // Validate required fields
//   if (!currentPassword || !newPassword) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       "Current password and new password are required"
//     );
//   }

//   // Validate new password strength
//   if (newPassword.length < 6) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       "New password must be at least 6 characters long"
//     );
//   }

//   if (currentPassword === newPassword) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       "New password must be different from current password"
//     );
//   }

//   // Find user with password field
//   const user = await User.findById(userId).select("+password");
  
//   if (!user) {
//     throw new AppError(httpStatus.NOT_FOUND, "User not found");
//   }

//   // Verify current password
//   const isPasswordMatch = await user.comparePassword(currentPassword);
//   if (!isPasswordMatch) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Current password is incorrect");
//   }

//   // Update password
//   user.password = newPassword;
//   await user.save();

//   // Send response
//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Password changed successfully. Please login with your new password.",
//     data: null
//   });
// });

// export const uploadAvatar = catchAsync(async (req, res) => {
//   const userId = req.user._id;

//   // Validate file upload
//   if (!req.file) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Please upload an image file");
//   }

//   // Validate file size (max 5MB)
//   const maxSize = 5 * 1024 * 1024; // 5MB
//   if (req.file.size > maxSize) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       "Image size too large. Maximum size is 5MB"
//     );
//   }

//   // Validate file type
//   const allowedMimeTypes = ["image/jpeg", "image/png", "image/jpg", "image/webp", "image/gif"];
//   if (!allowedMimeTypes.includes(req.file.mimetype)) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       "Invalid file type. Only JPEG, PNG, WebP, and GIF are allowed"
//     );
//   }

//   // Find user
//   const user = await User.findById(userId);
//   if (!user) {
//     throw new AppError(httpStatus.NOT_FOUND, "User not found");
//   }

//   // Delete old avatar if exists
//   if (user.profileImage?.public_id) {
//     try {
//       await deleteFromCloudinary(user.profileImage.public_id);
//     } catch (error) {
//       console.error("Failed to delete old avatar:", error.message);
//     }
//   }

//   // Upload new avatar to Cloudinary
//   let uploadResult;
//   try {
//     uploadResult = await uploadOnCloudinary(req.file.buffer, {
//       folder: "koraai/avatars",
//       transformation: [
//         { width: 400, height: 400, crop: "fill" },
//         { quality: "auto" }
//       ]
//     });
//   } catch (error) {
//     throw new AppError(
//       httpStatus.INTERNAL_SERVER_ERROR,
//       "Failed to upload image: " + error.message
//     );
//   }

//   // Update user profile image
//   user.profileImage = {
//     public_id: uploadResult.public_id,
//     url: uploadResult.secure_url
//   };
//   await user.save();

//   // Send response
//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Profile picture uploaded successfully",
//     data: {
//       profileImage: user.profileImage,
//       url: uploadResult.secure_url
//     }
//   });
// });

// export const deleteAccount = catchAsync(async (req, res) => {
//   const { password } = req.body;
//   const userId = req.user._id;

//   // Validate password confirmation
//   if (!password) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       "Password is required to delete account"
//     );
//   }

//   // Find user with password field
//   const user = await User.findById(userId).select("+password");
  
//   if (!user) {
//     throw new AppError(httpStatus.NOT_FOUND, "User not found");
//   }

//   // Verify password
//   const isPasswordMatch = await user.comparePassword(password);
//   if (!isPasswordMatch) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Incorrect password");
//   }

//   // Check for existing data before deletion based on role
//   let hasExistingData = false;
//   let existingDataMessage = "";

//   if (user.role === "business_owner") {
//     const Shop = await import("../model/shop.model.js").then(m => m.default);
//     const shopCount = await Shop.countDocuments({ userId: user._id });
//     if (shopCount > 0) {
//       hasExistingData = true;
//       existingDataMessage = `You have ${shopCount} active shop(s). Please delete or transfer them first.`;
//     }
//   } else if (user.role === "sale_partner") {
//     const Customer = await import("../model/customer.model.js").then(m => m.default);
//     const Lead = await import("../model/lead.model.js").then(m => m.default);
//     const Deal = await import("../model/deal.model.js").then(m => m.default);
    
//     const [customerCount, leadCount, dealCount] = await Promise.all([
//       Customer.countDocuments({ partner_id: user._id }),
//       Lead.countDocuments({ owner_id: user._id }),
//       Deal.countDocuments({ partner_id: user._id })
//     ]);
    
//     if (customerCount > 0 || leadCount > 0 || dealCount > 0) {
//       hasExistingData = true;
//       existingDataMessage = `You have ${customerCount} customers, ${leadCount} leads, and ${dealCount} deals. Please complete or transfer them first.`;
//     }
//   } else if (user.role === "employee") {
//     const Appointment = await import("../model/appointment.model.js").then(m => m.default);
//     const appointmentCount = await Appointment.countDocuments({ employees_id: user._id });
//     if (appointmentCount > 0) {
//       hasExistingData = true;
//       existingDataMessage = `You have ${appointmentCount} upcoming appointments. Please reassign them first.`;
//     }
//   }

//   if (hasExistingData) {
//     throw new AppError(httpStatus.BAD_REQUEST, existingDataMessage);
//   }

//   // Delete profile image from Cloudinary if exists
//   if (user.profileImage?.public_id) {
//     try {
//       await deleteFromCloudinary(user.profileImage.public_id);
//     } catch (error) {
//       console.error("Failed to delete profile image:", error.message);
//     }
//   }

//   // Delete user account
//   await User.findByIdAndDelete(userId);

//   // Clear refresh token cookie
//   res.clearCookie("refreshToken");

//   // Send response
//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Account deleted successfully. We're sorry to see you go!",
//     data: null
//   });
// });
