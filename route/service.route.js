import express from "express";
import { protect, isBusinessOwner } from "../middleware/auth.middleware.js";
import {
  createService,
  getAllServices,
  getServiceById,
  updateService,
  deleteService,
} from "../controller/service.controller.js";

const router = express.Router();

router.use(protect);

// READ — available for all authenticated roles (admin, sale_partner, business_owner)
router.get("/", getAllServices);
router.get("/:id", getServiceById);

// CREATE / UPDATE / DELETE — only business_owner
router.post("/", isBusinessOwner, createService);
router.put("/:id", isBusinessOwner, updateService);
router.delete("/:id", isBusinessOwner, deleteService);

export default router;
