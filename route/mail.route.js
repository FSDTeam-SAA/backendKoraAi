// import express from "express";
// import {
//   createMail,
//   getMails,
//   getSingleMail,
//   updateMail,
//   toggleStarMail,
//   deleteMail,
//   mailAction,
//   getUnreadCount,
// } from "../controller/mail.controller.js";
// import { protect } from "../middleware/auth.middleware.js";
// import upload from "../middleware/multer.middleware.js";

// const router = express.Router();

// router.post("/", protect, upload.array("attachments", 5), createMail);
// router.get("/", protect, getMails);
// router.get("/unread-count", protect, getUnreadCount);
// router.get("/:id", protect, getSingleMail);
// router.put("/:id", protect, upload.array("attachments", 5), updateMail);
// router.put("/:id/star", protect, toggleStarMail);
// router.delete("/:id", protect, deleteMail);
// router.post("/:id/action", protect, upload.array("attachments", 5), mailAction);

// export default router;