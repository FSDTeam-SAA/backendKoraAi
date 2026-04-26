import express from "express";
import { protect, isEmployee, isUser } from "../middleware/auth.middleware.js";
import {
  createAppointment,
  getAppointments,
  getSingleAppointment,
  updateAppointment,
  getAppointmentCalendar,
  getAvailableSlots,
  getDailyBriefing
} from "../controller/appointment.controller.js";

const router = express.Router();

// User only
router.post("/", protect,  createAppointment);

// ✅ IMPORTANT: specific routes first
router.get("/available-slots", protect, getAvailableSlots);

// Shared
router.get("/", protect, getAppointments);

// Employee only
router.get("/employee/calendar", protect, getAppointmentCalendar);
router.get("/daily-briefing", protect, getDailyBriefing);

// ✅ dynamic routes always last
router.get("/:id", protect, getSingleAppointment);
router.put("/:id", protect, updateAppointment);

export default router;