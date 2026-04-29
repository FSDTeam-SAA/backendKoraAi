import express from "express";

import authRoute from "../route/auth.route.js";
import userRoute from "../route/user.route.js";
import workRoute from "../route/work.route.js";
import chatRoute from "../route/chat.route.js";
import messageRoute from "../route/message.route.js";
import mailRoute from "../route/mail.route.js";
import callRoute from "../route/call.route.js";
import folderRoute from "../route/folder.route.js";
import appointmentRoute from "../route/appointment.route.js";
import notificationRoute from "../route/notification.route.js";
import aiDataRoutes from "../route/aidatastore.route.js";


const router = express.Router();

router.use("/auth", authRoute);
router.use("/user", userRoute);
router.use("/work", workRoute);
router.use("/chat", chatRoute);
router.use("/message", messageRoute);
router.use("/mail", mailRoute);
router.use("/call", callRoute);
router.use("/folder", folderRoute);
router.use("/appointment", appointmentRoute);
router.use("/notification", notificationRoute);
router.use("/ai-data", aiDataRoutes);
export default router;
