import express from "express";
import { createAiData, } from "../controller/aidatastore.controller.js";
import { protect } from "../middleware/auth.middleware.js";
import { getAiData } from "../controller/aidatastore.controller.js";
import { deleteAiData } from "../controller/aidatastore.controller.js";

const router = express.Router();

router.post("/create-ai-data", protect, createAiData);
router.get("/get-ai-data", protect, getAiData);
router.delete("/delete-ai-data/:id", protect, deleteAiData);

export default router;