import express from "express";
import {
  createFolder,
  getMyFolders,
  renameFolder,
  deleteFolder,
  addChatToFolder,
  removeChatFromFolder,
  getFolderChats,
} from "../controller/folder.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/", protect, createFolder);
router.get("/", protect, getMyFolders);
router.put("/:folderId", protect, renameFolder);
router.delete("/:folderId", protect, deleteFolder);

router.post("/:folderId/chats", protect, addChatToFolder);
router.delete("/:folderId/chats/:chatId", protect, removeChatFromFolder);
router.get("/:folderId/chats", protect, getFolderChats);

export default router;