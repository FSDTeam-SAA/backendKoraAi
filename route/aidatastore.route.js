import express from "express";
import {
  createAiData,
  getAiData,
  deleteAiData,
} from "../controller/aidatastore.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.post("/create-ai-data", protect, createAiData);
router.get("/get-ai-data", protect, getAiData);
router.delete("/delete-ai-data/:id", protect, deleteAiData);

export default router;
