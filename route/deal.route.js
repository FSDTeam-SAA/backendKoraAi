import express from "express";
import { createDeal, getAllDeals, getDealById, updateDeal, deleteDeal, closeDeal } from "../controller/deal.controller.js";
import { protect, isSalePartner, isAdminOrPartner, isAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);
router.post("/",isSalePartner, createDeal);
router.get("/",  isAdminOrPartner, getAllDeals);
router.get("/:id",  isAdminOrPartner, getDealById);
router.put("/:id",  isSalePartner, updateDeal);
router.delete("/:id", isAdmin, deleteDeal);
router.patch("/:id/close", isSalePartner, closeDeal);
export default router;
