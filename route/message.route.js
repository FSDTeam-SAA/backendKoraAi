import express from "express";
import {
  sendMessage,
  // getMessagesByChat,
  markMessagesAsRead,
  editMessage,
  deleteMessageForMe,
  deleteMessageForEveryone,
} from "../controller/message.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import upload from "../middleware/multer.middleware.js";

const router = express.Router();

router.post("/send", protect, upload.array("files", 5), sendMessage);
// router.get("/:chatId", protect, getMessagesByChat);
router.put("/:chatId/read", protect, markMessagesAsRead);

router.put("/:id/edit", protect, editMessage);
router.put("/:id/delete-for-me", protect, deleteMessageForMe);
router.put("/:id/delete-for-everyone", protect, deleteMessageForEveryone);

export default router;