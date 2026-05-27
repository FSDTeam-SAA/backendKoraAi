import express from "express";
import {
  register,
  login,
  verifyEmail,
  forgetPassword,
  resetPassword,
  verifyResetPasswordOTP,
  logout,
  addEmployeebyBusinessOwner,
  addSalesPartnerByAdmin,
  addBusinessOwnerBySalePartner,
} from "../controller/auth.controller.js";

import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/register", register);
router.post("/verify-email", verifyEmail);
router.post("/login", login);
router.post("/forget-password", forgetPassword);
router.post("/reset-password", resetPassword);
router.post("/verify-reset-otp", verifyResetPasswordOTP);
router.post("/logout", logout);
router.post("/add-employee",protect, // Authentication middleware
addEmployeebyBusinessOwner
);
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

export default router;