import express from "express";
import { getAllWorkflows, getWorkflowById, executeWorkflow, getWorkflowHistory, createCustomWorkflow, updateWorkflow, getWorkflowStats } 
from "../controller/workflow.controller.js";
import { protect, isAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect, isAdmin);
router.get("/stats", getWorkflowStats);
router.get("/history", getWorkflowHistory);
router.post("/execute", executeWorkflow);
router.get("/", getAllWorkflows);
router.post("/", createCustomWorkflow);
router.get("/:id", getWorkflowById);
router.put("/:id", updateWorkflow);
export default router;
