import express from "express";
import { protect, isEmployee, isBusinessOwner } from "../middleware/auth.middleware.js";
import upload from "../middleware/multer.middleware.js";
import {
  handleAttendance,
  getAttendanceData,
  getAllAttendanceRecords,
  createLeave,
  getMyLeaves,
  getTeamLeaves,
  getLeaveById,
  updateLeaveAction,
  getMyLeaveBalance,
  getMonthlyAttendanceSummary
} from "../controller/work.controller.js";

const router = express.Router();

// Attendance
router.post("/attendance", protect, isEmployee, handleAttendance);
router.get("/attendance", protect, isEmployee, getAttendanceData);
router.get("/attendance/all", protect, isEmployee, getAllAttendanceRecords);

// Leave
router.post("/leave",protect,isEmployee,upload.array("attachments", 5),createLeave);
router.get("/leave", protect, isEmployee, getMyLeaves);
// Business owner: team leaves — must come before "/leave/:id"
router.get("/leave/all", protect, isBusinessOwner, getTeamLeaves);
router.get("/leave/:id", protect, isEmployee, getLeaveById);
// Business owner approves/rejects employee leave requests
router.put("/leave/:id/action", protect, isBusinessOwner, updateLeaveAction);

// Leave Balance
router.get("/leave-balance", protect, isEmployee, getMyLeaveBalance);

router.get("/monthly-summary", protect, isEmployee, getMonthlyAttendanceSummary);

export default router;


/*router.patch(
  "/leave/:id",
  protect,
  isEmployee,
  upload.array("attachments", 5),
  updateMyLeave
);

router.delete("/leave/:id", protect, isEmployee, deleteMyLeave);*/