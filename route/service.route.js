import express from "express";
import { protect } from "../middleware/auth.middleware.js";
import {
  createService,
  getAllServices,
  getServiceById,
  updateService,
  deleteService,
} from "../controller/service.controller.js";

const router = express.Router();

router.use(protect);

// CREATE — only business_owner (enforced in controller)
router.post("/", createService);

// GET / UPDATE / DELETE — available for all authenticated roles
router.get("/", getAllServices);
router.get("/:id", getServiceById);
router.put("/:id", updateService);
router.delete("/:id", deleteService);

export default router;
