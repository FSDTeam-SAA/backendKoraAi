import express from "express";
import { getPartnerDashboard, createPartner, getAllPartners, getPartnerById, updatePartner, deletePartner, getPartnerPerformance, assignTerritoryToPartner } 
from "../controller/salePartner.controller.js";
import { protect, isAdmin, isSalePartner, isAdminOrPartner } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);
router.get("/dashboard", isSalePartner, getPartnerDashboard);
router.post("/", isAdmin, createPartner);
router.get("/",  isAdmin, getAllPartners);
router.get("/:id", isAdminOrPartner, getPartnerById);
router.put("/:id",  isAdmin, updatePartner);
router.delete("/:id",  isAdmin, deletePartner);
router.get("/:id/performance",  isAdminOrPartner, getPartnerPerformance);
router.patch("/:id/assign-territory",  isAdmin, assignTerritoryToPartner);
export default router;
