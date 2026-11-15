import express from "express";
import { createEmployee, getAllEmployees, getEmployeeById, updateEmployee, deleteEmployee, getEmployeeSchedule,
                    updateEmployeeSchedule, getEmployeePerformance, toggleEmployeeStatus, getTeamAttendance }
from "../controller/employee.controller.js";
import { protect, isBusinessOwner, isOwnerOrEmployee } from "../middleware/auth.middleware.js";

const router = express.Router();
import {legacyEmployeeRecord} from '../middleware/legacyBoundaries.js';

router.use(protect);
router.use(legacyEmployeeRecord);


router.post("/", isBusinessOwner, createEmployee);
router.get("/",  isBusinessOwner, getAllEmployees);
// Specific routes must come before the dynamic "/:id" route
router.get("/attendance", isBusinessOwner, getTeamAttendance);
router.get("/:id", isOwnerOrEmployee, getEmployeeById);
router.put("/:id",  isBusinessOwner, updateEmployee);
router.delete("/:id", isBusinessOwner, deleteEmployee);
router.get("/:id/schedule", isOwnerOrEmployee, getEmployeeSchedule);
router.patch("/:id/schedule",  isBusinessOwner, updateEmployeeSchedule);
router.get("/:id/performance", isOwnerOrEmployee, getEmployeePerformance);
router.patch("/:id/status", isBusinessOwner, toggleEmployeeStatus);
export default router;
