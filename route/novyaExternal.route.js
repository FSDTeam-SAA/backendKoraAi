import express from "express";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import User from "../model/user.model.js";
import { verifyApiKey } from "../controller/novyaSettings.controller.js";
import { requirePermission } from "../utils/novyaPermissions.js";
import { getOverview } from "../controller/novyaOverview.controller.js";
import { systemHealth } from "../controller/novyaDevops.controller.js";
const router=express.Router();
const actor=catchAsync(async(req,res,next)=>{
  const user=await User.findById(req.apiKey.createdBy).select("name role isBlocked");
  if(!user||user.role!=="admin"||user.isBlocked)throw new AppError(403,"The key owner is not an active administrator");
  req.user=user;next();
});
router.use((req,res,next)=>req.method==="GET"?next():next(new AppError(405,"The machine API supports read-only GET requests")));
router.get("/overview",verifyApiKey("overview.read"),actor,requirePermission("management.read"),getOverview);
router.get("/system-health",verifyApiKey("system-health.read"),actor,requirePermission("devops.read"),systemHealth);
router.use((req,res,next)=>next(new AppError(404,"Machine API endpoint not found")));
export default router;
