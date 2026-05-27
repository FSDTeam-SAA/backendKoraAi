import express from "express";
import {
  getConversations,
  getConversationById,
  sendMessage,
  createGroupConversation,
  deleteMessage,
  editMessage,
  deleteConversation,
  markAsRead,
  searchMessages,
  getAvailableRecipients,
} from "../controller/inbox.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import upload from "../middleware/multer.middleware.js";

const router = express.Router();

router.use(protect);
router.get("/recipients", getAvailableRecipients);
router.get("/search", searchMessages);
router.get("/", getConversations);
router.post("/", upload.single("file"), sendMessage);
router.post("/group", createGroupConversation);
router.get("/:id", getConversationById);
router.patch("/:id/read", markAsRead);
router.delete("/:id", deleteConversation);
router.delete("/:conversationId/messages/:messageId", deleteMessage);
router.patch("/:conversationId/messages/:messageId", editMessage);

export default router;
