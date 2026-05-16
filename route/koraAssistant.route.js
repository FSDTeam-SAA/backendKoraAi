import express from "express";
import { sendMessage, getConversationHistory, getSmartSuggestions, clearHistory, getAssistantCapabilities } from "../controller/koraAssistant.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);
router.post("/message", sendMessage);
router.get("/history", getConversationHistory);
router.get("/suggestions", getSmartSuggestions);
router.delete("/history",  clearHistory);
router.get("/capabilities",  getAssistantCapabilities);
export default router;
