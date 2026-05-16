import express from "express";
import { getPendingApprovals, getApprovalById, approveItem, rejectItem, getApprovalStats, getApprovalHistory, bulkApprove } 
from "../controller/approval.controller.js";
import { protect, isAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect, isAdmin);
router.get("/stats", getApprovalStats);
router.get("/history", getApprovalHistory);
router.post("/bulk", bulkApprove);
router.get("/", getPendingApprovals);
router.get("/:id", getApprovalById);
router.patch("/:id/approve", approveItem);
router.patch("/:id/reject",  rejectItem);
export default router;
