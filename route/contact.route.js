import express from "express";
import {
  createContactMessage,
  getAllContactMessages,
  getSingleContactMessage,
  updateContactMessageStatus,
  deleteContactMessage,
} from "../controller/contact.controller.js";
import { protect, isAdmin } from "../middleware/auth.middleware.js";
import { requirePermission } from "../utils/novyaPermissions.js";

const router = express.Router();

// Public website contact form.
router.post("/", createContactMessage);

// Reading and handling messages is staff-only.
const staffRead = [protect, isAdmin, requirePermission("support.read")];
const staffWrite = [protect, isAdmin, requirePermission("support.write")];

router.get("/", ...staffRead, getAllContactMessages);
router.get("/:id", ...staffRead, getSingleContactMessage);
router.patch("/:id/status", ...staffWrite, updateContactMessageStatus);
router.delete("/:id", ...staffWrite, deleteContactMessage);

export default router;