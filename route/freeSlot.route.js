import express from "express";
import { getFreeSlots, createFreeSlot, updateFreeSlot, deleteFreeSlot } from "../controller/freeSlot.controller.js";
import { protect, isBusinessOwner } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);
router.get("/", getFreeSlots);
router.post("/", isBusinessOwner, createFreeSlot);
router.put("/:id", isBusinessOwner, updateFreeSlot);
router.delete("/:id", isBusinessOwner, deleteFreeSlot);
export default router;
