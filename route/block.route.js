import express from "express";
import {
  createBlock,
  getBlocks,
  getBlockById,
  updateBlock,
  deleteBlock,
} from "../controller/block.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.get("/", getBlocks);
router.post("/", createBlock);
router.get("/:id", getBlockById);
router.put("/:id", updateBlock);
router.delete("/:id", deleteBlock);

export default router;