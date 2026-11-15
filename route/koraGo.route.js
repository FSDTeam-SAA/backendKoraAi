import express from "express";
import { getKoraGoOverview, inviteEmployee, updateEmployeeAccess, getLiveAppActivity, getRequestsFromApp, getAppSettings } 
from "../controller/koraGo.controller.js";
import { protect, isBusinessOwner } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect, isBusinessOwner);
router.get("/overview", getKoraGoOverview);
router.get("/live-activity", getLiveAppActivity);
router.get("/app-requests", getRequestsFromApp);
router.get("/settings", getAppSettings);
router.post("/invite",  inviteEmployee);
router.patch("/:id/access", updateEmployeeAccess);
export default router;
