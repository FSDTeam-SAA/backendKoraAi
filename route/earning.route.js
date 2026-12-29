import express from "express";
import { getEarningsDashboard, getAllDealsEarnings, getEarningById, recordEarning, getPayouts, requestWithdrawal, exportEarningsReport } 
from "../controller/earning.controller.js";
import { protect, isAdmin, isSalePartner,} from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.get("/dashboard",  getEarningsDashboard);
router.get("/payouts",  getPayouts);
router.get("/export",  exportEarningsReport);
router.post("/withdraw",  isSalePartner, requestWithdrawal);
router.get("/",  getAllDealsEarnings);
router.post("/",  isAdmin, recordEarning);
router.get("/:id", getEarningById);

export default router;
