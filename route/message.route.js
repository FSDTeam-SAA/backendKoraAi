import express from "express";
import {
  sendMessage,
  // getMessagesByChat,
  markMessagesAsRead,
  editMessage,
  deleteMessageForMe,
  deleteMessageForEveryone,


   createGroupChat,
  addGroupMembers,
  removeGroupMember,
  leaveGroup,
  updateGroupSettings,
  toggleAdminStatus,
  getGroupDetails,
  getUserGroups,
  getGroupMessages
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





// Group management (every route below requires a signed-in user)
router.use(protect);
router.post("/create", upload.single("groupImage"), createGroupChat);
router.get("/my-groups", getUserGroups);
router.get("/:chatId/details", getGroupDetails);
router.get("/:chatId/messages", getGroupMessages);

// Member management
router.post("/:chatId/members/add", addGroupMembers);
router.delete("/:chatId/members/:memberId/remove", removeGroupMember);
router.post("/:chatId/leave", leaveGroup);

// Admin management
router.put("/:chatId/admins/:memberId/toggle", toggleAdminStatus);

// Group settings
router.put("/:chatId/settings", upload.single("groupImage"), updateGroupSettings);



export default router;