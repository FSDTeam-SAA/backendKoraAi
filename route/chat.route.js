import express from "express";
import {
  getMyChats,
  // getDirectChat,
  openConversation,
  getRecentConversations
} from "../controller/chat.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.get("/", protect, getMyChats);
// router.post("/direct", protect, getDirectChat);
// router.get("/direct/:id", protect, getDirectChat);

router.post("/open-conversation", protect, openConversation);
router.get("/recent-conversations", protect, getRecentConversations);

export default router;