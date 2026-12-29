import User, { hashInvitationToken } from "../model/user.model.js";
import Customer from "../model/customer.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import httpStatus from "http-status";
import sendResponse from "../utils/sendResponse.js";
import { createToken } from "../utils/authToken.js";
import { generateOTP } from "../utils/commonMethod.js";
import { sendEmail } from "../utils/sendEmail.js";
import {decryptMfa,totpCounter} from '../utils/novyaMfa.js';
import {NvAuthSession} from '../model/salesExperience.model.js';
import { NvTeamMember } from '../model/novyaTeam.model.js';
import { provisionSalesPartner } from '../utils/provisionSalesPartner.js';
import { roleCatalog } from '../utils/novyaRoleCatalog.js';
import { assertCanGrant } from '../utils/novyaPermissions.js';
import { staffSlugOf, isScopedStaff } from "../utils/staffIdentity.js";
import { refreshHash } from './mobileIdentity.controller.js';

// export const register = catchAsync(async (req, res) => {
//   const { name, email, password, confirmPassword, phoneNumber, role } = req.body;

//   if (!name || !email || !password || !confirmPassword || !phoneNumber) {
//     throw new AppError(httpStatus.BAD_REQUEST, "All fields required");
//   }

//   if (password !== confirmPassword) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Passwords not match");
//   }

//   const exists = await User.findOne({
//     email: email.toLowerCase().trim(),
//   });

//   if (exists) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Email already exists");
//   }

//   const user = await User.create({
//     name,
//     email: email.toLowerCase().trim(),
//     password,
//     phoneNumber,
//     role: role || "user",
//   });

//   const otp = generateOTP();

//   user.setOTP(otp);
//   await user.save();

//   await sendEmail(user.email, "Email Verification OTP", `Your OTP is ${otp}`);

//   sendResponse(res, {
//     statusCode: httpStatus.CREATED,
//     success: true,
//     message: "Registered successfully. Verify OTP sent to email.",
//     data: {
//       email: user.email,
//       role: user.role,
//       otp, // dev only
//     },
//   });
// });


export const register = catchAsync(async (req, res) => {
  const { name, email, password, confirmPassword, phoneNumber, role } = req.body;

  if (!name || !email || !password || !confirmPassword || !phoneNumber) {
    throw new AppError(httpStatus.BAD_REQUEST, "All fields required");
  }

  if (password !== confirmPassword) {
    throw new AppError(httpStatus.BAD_REQUEST, "Passwords not match");
  }

  // Only allow business owner registration
  if (role && role !== "business_owner") {
    throw new AppError(httpStatus.FORBIDDEN, "Only business owner registration allowed");
  }

  const exists = await User.findOne({
    email: email.toLowerCase().trim(),
  });

  if (exists) {
    throw new AppError(httpStatus.BAD_REQUEST, "Email already exists");
  }

  const user = await User.create({
    name,
    email: email.toLowerCase().trim(),
    password,
    phoneNumber,
    role: "business_owner",
  });

  const otp = generateOTP();

  user.setOTP(otp);
  await user.save();

  await sendEmail(user.email, "Email Verification OTP", `Your OTP is ${otp}`);

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Registered successfully. Verify OTP sent to email.",
    data: {
      email: user.email,
      role: user.role,
    },
  });
});



export const registerBusinessOwner = catchAsync(async (req, res) => {
  const { name, businessName, email, password, confirmPassword } = req.body;

  if (!name || !businessName || !email || !password || !confirmPassword) {
    throw new AppError(httpStatus.BAD_REQUEST, "All fields required");
  }

  if (password !== confirmPassword) {
    throw new AppError(httpStatus.BAD_REQUEST, "Passwords do not match");
  }

  const exists = await User.findOne({
    email: email.toLowerCase().trim(),
  });

  if (exists) {
    throw new AppError(httpStatus.BAD_REQUEST, "Email already exists");
  }

  const user = await User.create({
    name: name.trim(),
    businessName: businessName.trim(),
    email: email.toLowerCase().trim(),
    password,
    phoneNumber: "",
    role: "business_owner",
  });

  const otp = generateOTP();

  user.setOTP(otp);
  await user.save();

  try {
    await sendEmail(user.email, "Email Verification OTP", `Your OTP is ${otp}`);
  } catch (error) {
    // Without the code the account cannot be verified and the address would stay taken.
    await User.deleteOne({ _id: user._id });
    console.error("Signup verification email failed:", error.message);
    throw new AppError(503, "We could not send the verification email. Please try again later.");
  }

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Business owner registered successfully. Verify OTP sent to email.",
    data: {
      email: user.email,
      role: user.role,
    },
  });
});

export const verifyEmail = catchAsync(async (req, res) => {
  const { email, otp } = req.body;

  if (!email || !otp) {
    throw new AppError(httpStatus.BAD_REQUEST, "Email and OTP are required");
  }

  const user = await User.findOne({
    email: email.toLowerCase().trim(),
  });

  if (!user) {
    throw new AppError(httpStatus.NOT_FOUND, "User not found");
  }

  if (!user.isOTPValid(otp)) {
    user.otp.attempts = (user.otp.attempts || 0) + 1;
    await user.save();
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired OTP");
  }

  user.verificationInfo.verified = true;
  user.clearOTP();

  await user.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Email verified successfully",
  });
});

export const login = catchAsync(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || !email.trim() || email.length > 320 || typeof password !== 'string' || !password || password.length > 1024) throw new AppError(400, 'Work email and password are required');

  const user = await User.findByEmail(email).select("+password +mfa.secret");

  if (!user) throw new AppError(404, "User not found");

  if (!user.verificationInfo?.verified) {
    throw new AppError(403, "Email not verified");
  }

  if (user.isBlocked) throw new AppError(403, "Account is blocked");
  const match = await user.comparePassword(password);

  if (!match) throw new AppError(403, "Wrong password");
  if(user.mfa?.enabled){
    const counter=totpCounter(decryptMfa(user.mfa.secret),req.body.mfaCode,user.mfa.lastCounter);
    if(counter===null)throw new AppError(401,'Valid fresh second factor required');
    const claim=await User.updateOne({_id:user._id,'mfa.lastCounter':user.mfa.lastCounter},{$set:{'mfa.lastCounter':counter}});
    if(!claim.modifiedCount)throw new AppError(401,'Second factor already used');
  }

  const authSession=await NvAuthSession.create({user_id:user._id,tokenVersion:user.tokenVersion||0,userAgent:String(req.headers['user-agent']||'Unknown device').slice(0,300),createdIp:req.ip,expiresAt:new Date(Date.now()+86400000)});
  const payload = {
    _id: user._id,
    email: user.email,
    role: user.role,
    tokenVersion: user.tokenVersion || 0,
    auth_time: Math.floor(Date.now()/1000),
    sid:String(authSession._id),
  };

  const accessToken = createToken(
    { ...payload, token_use: 'access' },
    process.env.JWT_ACCESS_SECRET,
    "1d"
  );

  const refreshToken = createToken(
    { ...payload, token_use: 'refresh' },
    process.env.JWT_REFRESH_SECRET,
    "7d"
  );

  user.refreshToken = refreshToken;
  authSession.refreshTokenHash = refreshHash(refreshToken);
  await authSession.save();
  await user.save();

  // Additive fields: lets each dashboard reject staff accounts of another role
  // (staff invited through team management carry User.role "admin").
  const [staffRole, scopedStaff] = await Promise.all([staffSlugOf(user), isScopedStaff(user)]);

  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Login successful",
    data: {
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      staffRole,
      scopedStaff,
      mustChangePassword: !!user.mustChangePassword,
      profileImage: user.profileImage || { public_id: "", url: "" },
      accessToken,
      refreshToken,
    },
  });
});

export const forgetPassword = catchAsync(async (req, res) => {
  const { email } = req.body;

  if (!email) {
    throw new AppError(httpStatus.BAD_REQUEST, "Email is required");
  }

  const normalizedEmail = String(email).toLowerCase().trim();
  const user = await User.findOne({ email: normalizedEmail });

  // Same answer whether or not the address has an account (no account discovery).
  if (user) {
    const otp = generateOTP();
    user.setResetPasswordOTP(otp);
    await user.save();
    await sendEmail(user.email, "Reset Password OTP", `Your OTP is ${otp}`);
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "If this email has an account, a reset code has been sent",
    data: {
      email: normalizedEmail,
    },
  });
});

export const verifyResetPasswordOTP = catchAsync(async (req, res) => {
  const { email, otp } = req.body;

  if (!email || !otp) {
    throw new AppError(httpStatus.BAD_REQUEST, "Email and OTP are required");
  }

  const user = await User.findOne({
    email: email.toLowerCase().trim(),
  });

  if (!user) {
    // Unknown address looks like a wrong code (no account discovery).
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired OTP");
  }

  if (!user.isResetPasswordOTPValid(otp)) {
    user.resetPasswordOtp.attempts = (user.resetPasswordOtp.attempts || 0) + 1;
    await user.save();
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired OTP");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "OTP verified successfully",
    data: {
      email: user.email,
      resetOtpVerified: true,
    },
  });
});

export const resetPassword = catchAsync(async (req, res) => {
  const { email, otp, password, confirmPassword } = req.body;

  if (!email || !otp || !password || !confirmPassword) {
    throw new AppError(httpStatus.BAD_REQUEST, "All fields required");
  }

  if (password !== confirmPassword) {
    throw new AppError(httpStatus.BAD_REQUEST, "Passwords do not match");
  }

  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw new AppError(httpStatus.BAD_REQUEST, "Password must be 8-128 characters");
  }

  const user = await User.findOne({
    email: String(email).toLowerCase().trim(),
  }).select("+password");

  if (!user) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired OTP");
  }

  if (!user.isResetPasswordOTPValid(otp)) {
    user.resetPasswordOtp.attempts = (user.resetPasswordOtp.attempts || 0) + 1;
    await user.save();
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid or expired OTP");
  }

  user.password = password;
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.refreshToken = "";
  user.clearResetPasswordOTP();
  if (user.verificationInfo) user.verificationInfo.verified = true;

  await user.save();

  // An invited staff member (e.g. a sales partner) who resets before activating has proven they own the
  // inbox with the emailed code, which replaces the temporary password: complete the activation too.
  if (user.role === "admin") {
    const member = await NvTeamMember.findOne({ user_id: user._id, status: "invited" });
    if (member) { member.status = "active"; member.lifecycle.push({ stage: "Activated", date: new Date() }); await member.save(); }
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Password reset successful",
  });
});

export const logout = catchAsync(async (req, res) => {
  const userId = req.user?._id;

  if (!userId) {
    throw new AppError(httpStatus.UNAUTHORIZED, "Unauthorized");
  }

  await User.findByIdAndUpdate(userId, {
    refreshToken: "",
    $inc: { tokenVersion: 1 },
  });

  res.clearCookie("refreshToken");

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Logged out successfully",
    data: {},
  });
});



// Employee creation is handled by the canonical flow:
//   POST /employees -> createEmployee (employee.controller.js)
// which creates the User AND the Employee record and emails login credentials.

export const addSalesPartnerByAdmin = catchAsync(async (req, res) => {
  const { name, email, password, confirmPassword, phoneNumber } = req.body;

  if (req.user.role !== "admin") {
    throw new AppError(httpStatus.FORBIDDEN, "Only admin can add sales partners");
  }
  if (!name || !email || !password || !confirmPassword || !phoneNumber) {
    throw new AppError(httpStatus.BAD_REQUEST, "All fields required");
  }
  if (password !== confirmPassword) {
    throw new AppError(httpStatus.BAD_REQUEST, "Passwords do not match");
  }
  if (typeof password !== "string" || password.length < 8 || password.length > 128) {
    throw new AppError(httpStatus.BAD_REQUEST, "Password must be 8-128 characters");
  }
  if (await User.exists({ email: String(email).toLowerCase().trim() })) {
    throw new AppError(httpStatus.BAD_REQUEST, "Email already exists");
  }
  // Same records as the Team invite: the user plus an active Sales Partner staff membership, so the
  // Sales dashboard accepts the login straight away. Nobody can hand out permissions they lack.
  await assertCanGrant(req.user, roleCatalog.sales_partner.permissions);
  const result = await provisionSalesPartner({ name, email, password }, { apply: true });
  await User.updateOne({ _id: result.userId }, { $set: { phoneNumber: String(phoneNumber).trim() } });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Sales partner added. They can sign in to the Sales dashboard with this email and password.",
    data: { email: result.email, role: "sale_partner" },
  });
});

export const addBusinessOwnerBySalePartner = catchAsync(async (req, res) => {
  const { name, email, password, phoneNumber } = req.body;
  const salePartner = req.user;

  if (salePartner.role !== "sale_partner") {
    throw new AppError(httpStatus.FORBIDDEN, "Only sale partners can register business owners");
  }

  if (!name || !email || !password || !phoneNumber) {
    throw new AppError(httpStatus.BAD_REQUEST, "Name, email, password and phone are required");
  }

  const exists = await User.findOne({ email: email.toLowerCase().trim() });
  if (exists) {
    throw new AppError(httpStatus.CONFLICT, "Email already registered");
  }

  const businessOwner = await User.create({
    name: name.trim(),
    email: email.toLowerCase().trim(),
    password,
    phoneNumber: phoneNumber.trim(),
    role: "business_owner",
    addedBy: salePartner._id,
    verificationInfo: { verified: true },
  });

  await Customer.create({
    name: businessOwner.name,
    email: businessOwner.email,
    phone: businessOwner.phoneNumber,
    owner_id: businessOwner._id,
    partner_id: salePartner._id,
    status: "active",
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Business owner registered successfully",
    data: {
      _id: businessOwner._id,
      name: businessOwner.name,
      email: businessOwner.email,
      phoneNumber: businessOwner.phoneNumber,
      role: businessOwner.role,
    },
  });
});


// ---- Account invitation (one-time setup link) ----
const INVALID_INVITATION =
  "This invitation link is invalid or has expired. Ask your sales partner to send a new invitation.";

async function findInvitedUser(token, withPassword = false) {
  if (typeof token !== "string" || token.length < 20 || token.length > 200) return null;
  const query = User.findOne({
    "invitation.tokenHash": hashInvitationToken(token),
    "invitation.acceptedAt": null,
    "invitation.expiresAt": { $gt: new Date() },
    isBlocked: false,
  });
  return withPassword ? query.select("+password") : query;
}

// POST /auth/invitation/preview { token } -> who the link is for (no secrets).
export const previewInvitation = catchAsync(async (req, res) => {
  const user = await findInvitedUser(req.body?.token);
  if (!user) throw new AppError(httpStatus.GONE, INVALID_INVITATION);
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Invitation is valid",
    data: {
      name: user.name,
      email: user.email,
      businessName: user.businessName || "",
      expiresAt: user.invitation.expiresAt,
    },
  });
});

// POST /auth/invitation/accept { token, password, confirmPassword }
export const acceptInvitation = catchAsync(async (req, res) => {
  const { token, password, confirmPassword } = req.body || {};
  if (typeof password !== "string" || password.length < 8 || password.length > 128)
    throw new AppError(httpStatus.BAD_REQUEST, "Password must be 8-128 characters");
  if (password !== confirmPassword)
    throw new AppError(httpStatus.BAD_REQUEST, "Passwords do not match");
  const user = await findInvitedUser(token, true);
  if (!user) throw new AppError(httpStatus.GONE, INVALID_INVITATION);

  user.password = password;
  user.verificationInfo.verified = true;
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.refreshToken = "";
  user.clearResetPasswordOTP();
  user.invitation.tokenHash = undefined;
  user.invitation.acceptedAt = new Date();
  await user.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Account set up. You can now sign in.",
    data: { email: user.email },
  });
});
