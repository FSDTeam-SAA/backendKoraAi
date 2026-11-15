import express from "express";
import {
  startCall,
  acceptCall,
  rejectCall,
  endCall,
  getMyCalls,
  cancelCall,
  getSingleCall,
} from "../controller/call.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

// =========================
// 📞 CALL ACTIONS
// =========================

// Start a call
router.post("/", protect, startCall);

// Call lifecycle actions
router.put("/:id/accept", protect, acceptCall);
router.put("/:id/reject", protect, rejectCall);
router.put("/:id/cancel", protect, cancelCall);
router.put("/:id/end", protect, endCall);

// =========================
// 📊 CALL HISTORY
// =========================

// Get all my calls
router.get("/", protect, getMyCalls);

// Get single call details
router.get("/:id", protect, getSingleCall);

export default router;