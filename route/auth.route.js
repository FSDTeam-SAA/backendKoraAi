import express from "express";
import {
  register,
  registerBusinessOwner,
  login,
  verifyEmail,
  forgetPassword,
  resetPassword,
  verifyResetPasswordOTP,
  logout,
  addSalesPartnerByAdmin,
  addBusinessOwnerBySalePartner,
  previewInvitation,
  acceptInvitation,
} from "../controller/auth.controller.js";

import { protect } from "../middleware/auth.middleware.js";
import {requirePermission} from '../utils/novyaPermissions.js';
import {activateSales, activateStaff} from '../controller/salesActivation.controller.js';
import {
  handleGmailCallback,
  initGmailOAuth,
  initOutlookOAuth,
} from "../controller/emailProvider.controller.js";

import { authRateLimit } from "../middleware/authRateLimit.js";
import { mobileContext, refreshMobileSession, mobileLogout } from '../controller/mobileIdentity.controller.js';
const router = express.Router();
// Routine authenticated revalidation must not exhaust password-attempt limits.
router.get('/mobile/context', protect, mobileContext);
router.post('/mobile/logout', protect, mobileLogout);
router.post('/refresh', authRateLimit({ limit: 60 }), refreshMobileSession);
router.use(authRateLimit());

router.post("/gmail/init", protect, initGmailOAuth);
router.get("/gmail/callback", handleGmailCallback);
router.post("/outlook/init", protect, initOutlookOAuth);

router.post("/register", register);
router.post("/verify-email", verifyEmail);
router.post("/login", login);
router.post('/activate-sales',activateSales);
router.post('/activate-staff',activateStaff);
router.post("/forget-password", forgetPassword);
router.post("/reset-password", resetPassword);
router.post("/verify-reset-otp", verifyResetPasswordOTP);
router.post("/invitation/preview", previewInvitation);
router.post("/invitation/accept", acceptInvitation);
router.post("/logout", protect, logout);
router.post(
  "/add-sales-partner",
  protect,
  requirePermission('platform.administer'),
  addSalesPartnerByAdmin
);
router.post(
  "/add-business-owner",
  protect,
  addBusinessOwnerBySalePartner
);
router.post("/register-business-owner", registerBusinessOwner);

export default router;
