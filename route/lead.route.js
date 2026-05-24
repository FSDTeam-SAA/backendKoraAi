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

router.use(protect);
router.get("/analytics", getLeadAnalytics);
router.post("/generate", isAdminOrPartner, generateLeads);
router.post("/bulk-status", isAdminOrPartner, bulkUpdateLeadStatus);
router.post("/", isAdminOrPartner, createLead);
router.get("/", getAllLeads);
router.get("/:id", getLeadById);
router.put("/:id", isAdminOrPartner, updateLead);
router.delete("/:id", isAdmin, deleteLead);
router.patch("/:id/status", isAdminOrPartner, changeLeadStatus);
router.post("/:id/convert", isAdminOrPartner, convertLeadToCustomer);

export default router;
