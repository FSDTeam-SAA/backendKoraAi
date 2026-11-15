import express from "express";
import { copyWeekCalendar } from "../controller/copyWeekCalendar.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.post("/copy-week", copyWeekCalendar);

export default router;