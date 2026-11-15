import express from "express";
import { getAdminAnalyticsDashboard, getRevenueByPeriod, getPartnerPerformanceTable, getTerritoryPerformance, getSalesFunnel, 
    getTopPerformers, getConversionTrends, exportAnalyticsReport } from "../controller/salesAnalytics.controller.js";
import { protect, isAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect, isAdmin);
router.get("/dashboard", getAdminAnalyticsDashboard);
router.get("/revenue",   getRevenueByPeriod);
router.get("/partners",  getPartnerPerformanceTable);
router.get("/territories",  getTerritoryPerformance);
router.get("/funnel", getSalesFunnel);
router.get("/top-performers", getTopPerformers);
router.get("/trends", getConversionTrends);
router.get("/export",  exportAnalyticsReport);
export default router;
