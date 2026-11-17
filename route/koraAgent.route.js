import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import { chat, history, clearHistory, health } from "../controller/koraAgent.controller.js";

const router = express.Router();

router.get("/health", health);
router.use(protect);
router.post("/chat", chat);
router.get("/history", history);
router.delete("/history", clearHistory);

export default router;
