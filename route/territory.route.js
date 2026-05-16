import express from "express";
import { createTerritory, getAllTerritories, getTerritoryById, updateTerritory, deleteTerritory, getTerritoryLeads } 
from "../controller/territory.controller.js";
import { protect, isAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect, isAdmin);
router.post("/", createTerritory);
router.get("/", getAllTerritories);
router.get("/:id", getTerritoryById);
router.put("/:id", updateTerritory);
router.delete("/:id", deleteTerritory);
router.get("/:id/leads", getTerritoryLeads);
export default router;
