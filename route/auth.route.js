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
} from "../controller/auth.controller.js";

import { protect } from "../middleware/auth.middleware.js";
import {
  handleGmailCallback,
  initGmailOAuth,
  initOutlookOAuth,
} from "../controller/emailProvider.controller.js";

const router = express.Router();

router.post("/gmail/init", protect, initGmailOAuth);
router.get("/gmail/callback", handleGmailCallback);
router.post("/outlook/init", protect, initOutlookOAuth);

router.post("/register", register);
router.post("/verify-email", verifyEmail);
router.post("/login", login);
router.post("/forget-password", forgetPassword);
router.post("/reset-password", resetPassword);
router.post("/verify-reset-otp", verifyResetPasswordOTP);
router.post("/logout", logout);
router.post(
  "/add-sales-partner",
  protect,
  addSalesPartnerByAdmin
);
router.post(
  "/add-business-owner",
  protect,
  addBusinessOwnerBySalePartner
);
router.post("/register-business-owner", registerBusinessOwner);

export default router;
