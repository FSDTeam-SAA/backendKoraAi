import express from "express";
import { getCalendarEvents, createCalendarEvent, updateCalendarEvent, deleteCalendarEvent, syncGoogleCalendar, getCalendarInsights } 
from "../controller/calendar.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.get("/insights",getCalendarInsights);
router.post("/sync",syncGoogleCalendar);
router.get("/",getCalendarEvents);
router.post("/", createCalendarEvent);
router.put("/:id", updateCalendarEvent);
router.delete("/:id", deleteCalendarEvent);
export default router;
