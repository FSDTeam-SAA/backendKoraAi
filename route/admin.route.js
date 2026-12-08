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
import { requirePermission } from "../utils/novyaPermissions.js";
import { requireFreshAuth } from "../middleware/freshAuth.js";

const router = express.Router();

router.use(protect);

// Mounted behind platform.administer (mainroute); each action also needs its own
// management permission so read-only staff roles cannot change accounts.
const read = requirePermission("management.read");
const write = requirePermission("management.write");
const administer = requirePermission("management.administer");

router.get("/dashboard", read, getDashboardStats);
router.post("/users", write, createBusinessOwner);
router.get("/users", read, getAllUsers);
router.get("/users/:id", read, getUserById);
router.put("/users/:id", write, requireFreshAuth, updateUser);
router.patch("/users/:id/role", administer, updateUserRole);
router.patch("/users/:id/suspend", administer, requireFreshAuth, suspendUser);
router.delete("/users/:id", administer, requireFreshAuth, deleteUser);
router.get("/activity", read, getSystemActivity);
router.get("/settings", requirePermission("settings.read"), getPlatformSettings);
router.put("/settings", isAdmin, requirePermission("settings.administer"), updatePlatformSettings);

export default router;
