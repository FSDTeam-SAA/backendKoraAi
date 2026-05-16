import express from "express";
import { createRequest, getAllRequests, getRequestById, approveRequest, rejectRequest, getRequestHistory } 
from "../controller/request.controller.js";
import { protect, isEmployee, isBusinessOwner } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);
router.post("/", isEmployee, createRequest);
router.get("/",  getAllRequests);
router.get("/history",  getRequestHistory);
router.get("/:id",  getRequestById);
router.patch("/:id/approve", isBusinessOwner, approveRequest);
router.patch("/:id/reject",  isBusinessOwner, rejectRequest);
export default router;
