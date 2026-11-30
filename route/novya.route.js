import express from "express";
import { protect, isAdmin, requirePasswordChanged } from "../middleware/auth.middleware.js";
import { getOverview } from "../controller/novyaOverview.controller.js";
import kora from "./novyaKora.route.js";
import ops from "./novyaOps.route.js";
import management from "./novyaManagement.route.js";
import team from "./novyaTeam.route.js";
import sales from "./novyaSales.route.js";
import support from "./novyaSupport.route.js";
import devops from "./novyaDevops.route.js";
import finance from "./novyaFinance.route.js";
import workspace from "./novyaWorkspace.route.js";
import settings from "./novyaSettings.route.js";
import calendar from "./novyaCalendar.route.js";
import inbox from "./inbox.route.js";
import Inbox from "../model/inbox.model.js";
import User from "../model/user.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";
import { requirePermission } from "../utils/novyaPermissions.js";
import tenantAccess from "./novyaTenantAccess.route.js";
import external from "./novyaExternal.route.js";

const router = express.Router();
router.use("/external",external);
router.use(protect, isAdmin, requirePasswordChanged, requirePermission('platform.administer'));
router.get("/context", catchAsync(async (req,res) => {
  const member = await NvTeamMember.findOne({ user_id:req.user._id }).populate("role_id","name permissions").lean();
  if (member && !["active","invited","on_leave"].includes(member.status)) throw new AppError(403,"This staff account is inactive");
  res.json({ success:true, data:{ role:member?.role_id?.name || "Platform administrator", permissions:member ? [...new Set([...(member.role_id?.permissions || []),...(member.access?.permissionsOverride || [])])] : ["*"], scope:"Platform", environment:process.env.NODE_ENV || "development", actor:{ id:req.user._id,name:req.user.name } } });
}));
router.get("/overview", getOverview);
router.use("/tenant-access",tenantAccess);
router.use("/kora", kora);
router.use("/management", management);
router.use("/team", team);
router.use("/sales", sales);
router.use("/support", support);
router.use("/devops", devops);
router.use("/finance", finance);
router.use("/workspace", workspace);
router.use("/settings", settings);
router.use("/calendar", calendar);
router.use("/inbox", catchAsync(async (req, res, next) => {
  req.internalInbox = true;
  const id = req.path.split("/")[1];
  if (id && /^[a-f0-9]{24}$/i.test(id)) {
    const conversation = await Inbox.findById(id).populate("participants", "role").lean();
    if (!conversation || conversation.participants.some(p => p.role !== "admin")) throw new AppError(404, "Internal conversation not found");
  }
  if (req.method === "POST" && req.path === "/group") {
    const ids = req.body.participantIds || [];
    const staff = await User.countDocuments({ _id: { $in: ids }, role: "admin", isBlocked: { $ne: true } });
    if (staff !== new Set(ids.map(String)).size) throw new AppError(400, "Only active NOVYA staff can join internal conversations");
  }
  next();
}), inbox);
router.use("/", ops);
export default router;
