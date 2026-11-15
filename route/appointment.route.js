import express from "express";
import { protect, isEmployee, isUser } from "../middleware/auth.middleware.js";
import {
  createAppointment,
  getAppointments,
  getSingleAppointment,
  updateAppointment,
  getAppointmentCalendar,
  getAvailableSlots,
  getDailyBriefing,
  getAllEmployees,
  getMyBookings
} from "../controller/appointment.controller.js";

const router = express.Router();
import {legacyOwnerEmployee} from '../middleware/legacyBoundaries.js';
router.use(protect,legacyOwnerEmployee);

router.post("/", protect, createAppointment);

router.get("/available-slots", protect, getAvailableSlots);
router.get("/employees", protect, getAllEmployees);
router.get("/my-bookings", protect, getMyBookings);
router.get("/employee/calendar", protect, getAppointmentCalendar);
router.get("/daily-briefing", protect, getDailyBriefing);

router.get("/", protect, getAppointments);

router.get("/:id", protect, getSingleAppointment);
router.put("/:id", protect, updateAppointment);

export default router;
