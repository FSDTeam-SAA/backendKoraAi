import express from "express";
import {
  createLead,
  getAllLeads,
  getLeadById,
  updateLead,
  deleteLead,
  changeLeadStatus,
  generateLeads,
  convertLeadToCustomer,
  getLeadAnalytics,
  bulkUpdateLeadStatus,
} from "../controller/lead.controller.js";
import { protect, isAdminOrPartner, isAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();
import {legacySales} from '../middleware/legacyBoundaries.js';

router.use(protect);
router.use(legacySales);
router.get("/analytics", getLeadAnalytics);
router.post("/generate", isAdminOrPartner, generateLeads);
router.post("/bulk-status", isAdminOrPartner, bulkUpdateLeadStatus);
router.post("/", isAdminOrPartner, createLead);
router.get("/", getAllLeads);
router.get("/:id", getLeadById);
router.put("/:id", isAdminOrPartner, updateLead);
router.delete("/:id", isAdmin, deleteLead);
router.patch("/:id/status", isAdminOrPartner, changeLeadStatus);
router.post("/:id/convert", isAdminOrPartner, (req,res)=>res.status(410).json({success:false,message:'Commercial conversion now uses POST /staff/sales/leads/:id/convert and creates or links an Organization'}));

export default router;
