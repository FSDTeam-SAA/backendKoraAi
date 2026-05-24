import express from "express";
import {
  getConversations,
  getConversationById,
  sendMessage,
  createGroupConversation,
  deleteMessage,
  markAsRead,
  searchMessages,
  getAvailableRecipients,
} from "../controller/inbox.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);
router.get("/recipients", getAvailableRecipients);
router.get("/search", searchMessages);
router.get("/", getConversations);
router.post("/", sendMessage);
router.post("/group", createGroupConversation);
router.get("/:id", getConversationById);
router.patch("/:id/read", markAsRead);
router.delete("/:conversationId/messages/:messageId", deleteMessage);

export default router;
