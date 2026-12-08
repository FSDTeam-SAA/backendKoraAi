import express from "express";

import {
  subscribe,
  getSubscribers,
} from "../controller/notify.controller.js";
import { protect, isAdmin } from "../middleware/auth.middleware.js";
import { requirePermission } from "../utils/novyaPermissions.js";

const router = express.Router();

router.post(
  "/subscribe",
  subscribe
);

// Subscriber emails are staff-only.
router.get(
  "/subscribers",
  protect,
  isAdmin,
  requirePermission("management.read"),
  getSubscribers
);

export default router;