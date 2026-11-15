import express from "express";
import { createTicket, getAllTickets, getTicketById, updateTicket, closeTicket, replyToTicket, assignTicketToAgent, getTicketStats } 
from "../controller/supportTicket.controller.js";
import { protect, isAdmin } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);
router.get("/stats", isAdmin, getTicketStats);
router.post("/",  createTicket);
router.get("/",   getAllTickets);
router.get("/:id", getTicketById);
router.put("/:id",  isAdmin, updateTicket);
router.patch("/:id/close",  isAdmin, closeTicket);
router.post("/:id/reply",  replyToTicket);
router.patch("/:id/assign", isAdmin, assignTicketToAgent);
export default router;
