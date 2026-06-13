import express from "express";
import {
  createBusinessOwner,
  getDashboardStats,
  getAllUsers,
  getUserById,
  updateUser,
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
router.post("/users", createBusinessOwner);
router.get("/users", getAllUsers);
router.get("/users/:id", getUserById);
router.put("/users/:id", updateUser);
router.patch("/users/:id/role", updateUserRole);
router.patch("/users/:id/suspend", suspendUser);
router.delete("/users/:id", deleteUser);
router.get("/activity", getSystemActivity);
router.get("/settings", getPlatformSettings);
router.put("/settings", isAdmin, updatePlatformSettings);

export default router;
