import express from "express";
import {
  createCustomer,
  getAllCustomers,
  getCustomerById,
  updateCustomer,
  deleteCustomer,
  getCustomerHistory,
  searchCustomers,
  importCustomers,
  getCustomerStats,
} from "../controller/customer.controller.js";
import { protect } from "../middleware/auth.middleware.js";

const router = express.Router();

router.use(protect);

router.get("/stats", getCustomerStats);
router.get("/search", searchCustomers);
router.post("/import", importCustomers);
router.post("/", createCustomer);
router.get("/", getAllCustomers);
router.get("/:id", getCustomerById);
router.put("/:id", updateCustomer);
router.delete("/:id", deleteCustomer);
router.get("/:id/history", getCustomerHistory);

export default router;
