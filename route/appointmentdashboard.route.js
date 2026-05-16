import express from "express";
import { createAppointment, getAllAppointments, getAppointmentById, updateAppointment, cancelAppointment, rescheduleAppointment, confirmAppointment, 
            getAppointmentsByEmployee, getAppointmentsByCustomer, getTodayAppointments } 
from "../controller/appointmentdashboard.controller.js";
import { protect, isOwnerOrEmployee } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);
router.get("/today", getTodayAppointments);
router.get("/employee/:employeeId", getAppointmentsByEmployee);
router.get("/customer/:customerId", getAppointmentsByCustomer);
router.post("/", isOwnerOrEmployee, createAppointment);
router.get("/",  getAllAppointments);
router.get("/:id", getAppointmentById);
router.put("/:id",  isOwnerOrEmployee, updateAppointment);
router.patch("/:id/cancel", isOwnerOrEmployee, cancelAppointment);
router.patch("/:id/reschedule", isOwnerOrEmployee, rescheduleAppointment);
router.patch("/:id/confirm", isOwnerOrEmployee, confirmAppointment);
export default router;
