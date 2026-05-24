import express from "express";
import {
  getDashboardStats,
  getAllUsers,
  getUserById,
  updateUserRole,
  suspendUser,
  deleteUser,
  getSystemActivity,
  getPlatformSettings,
  updatePlatformSettings,
} from "../controller/admin.controller.js";
import { protect, isAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.get("/dashboard", getDashboardStats);
router.get("/users", getAllUsers);
router.get("/users/:id", getUserById);
router.patch("/users/:id/role", updateUserRole);
router.patch("/users/:id/suspend", suspendUser);
router.delete("/users/:id", deleteUser);
router.get("/activity", getSystemActivity);
router.get("/settings", getPlatformSettings);
router.put("/settings", isAdmin, updatePlatformSettings);

export default router;
