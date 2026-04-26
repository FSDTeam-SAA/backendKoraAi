import express from "express";
import { protect, isEmployee} from "../middleware/auth.middleware.js";
import upload from "../middleware/multer.middleware.js";
import {
  handleAttendance,
  getAttendanceData,
  getAllAttendanceRecords,
  createLeave,
  getMyLeaves,
  getLeaveById,
  updateLeaveAction,
  getMyLeaveBalance,
} from "../controller/work.controller.js";

const router = express.Router();

// Attendance
router.post("/attendance", protect, isEmployee, handleAttendance);
router.get("/attendance", protect, isEmployee, getAttendanceData);
router.get("/attendance/all", protect, isEmployee, getAllAttendanceRecords);

// Leave
router.post("/leave",protect,isEmployee,upload.array("attachments", 5),createLeave);
router.get("/leave", protect, isEmployee, getMyLeaves);
router.get("/leave/:id", protect, isEmployee, getLeaveById);
router.put("/leave/:id/action", protect, isEmployee, updateLeaveAction);

// Leave Balance
router.get("/leave-balance", protect, isEmployee, getMyLeaveBalance);

export default router;


/*router.patch(
  "/leave/:id",
  protect,
  isEmployee,
  upload.array("attachments", 5),
  updateMyLeave
);

router.delete("/leave/:id", protect, isEmployee, deleteMyLeave);*/