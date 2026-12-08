import express from "express";
import { getAccountingDashboard, getAllInvoices, getInvoiceById, createInvoice, updateInvoice, deleteInvoice, recordPayment, getRevenueOverview, exportInvoices } 
from "../controller/accounting.controller.js";
import { protect} from "../middleware/auth.middleware.js";
import { requireFreshAuth } from "../middleware/freshAuth.js";

const router = express.Router();
import {legacyAccounting} from '../middleware/legacyBoundaries.js';

router.use(protect);
router.use(legacyAccounting);

router.get("/dashboard",getAccountingDashboard);
router.get("/revenue",getRevenueOverview);
router.get("/export", exportInvoices);
router.get("/", getAllInvoices);
router.post("/", createInvoice);
router.get("/:id", getInvoiceById);
router.put("/:id",  updateInvoice);
router.delete("/:id", deleteInvoice);
router.patch("/:id/pay", requireFreshAuth, recordPayment);

export default router;
