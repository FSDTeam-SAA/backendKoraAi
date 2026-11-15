// import express from "express";
// import {
//   createPlan,
//   getAllPlans,
//   getActivePlans,
//   getPlanById,
//   updatePlan,
//   deletePlan,
//   getMySubscription,
//   createCheckoutSession,
//   confirmCheckout,
//   createPortalSession,
//   cancelSubscription,
// } from "../controller/subscription.controller.js";
// import { protect, isAdmin, isBusinessOwner } from "../middleware/auth.middleware.js";

// const router = express.Router();

// router.use(protect);

// // Business owner / shared
// router.get("/plans", getActivePlans);
// router.get("/me", isBusinessOwner, getMySubscription);
// router.post("/checkout", isBusinessOwner, createCheckoutSession);
// router.post("/confirm", isBusinessOwner, confirmCheckout);
// router.post("/portal", isBusinessOwner, createPortalSession);
// router.post("/cancel", isBusinessOwner, cancelSubscription);

// // Admin plan management
// router.post("/admin/plans", isAdmin, createPlan);
// router.get("/admin/plans", isAdmin, getAllPlans);
// router.get("/admin/plans/:id", isAdmin, getPlanById);
// router.put("/admin/plans/:id", isAdmin, updatePlan);
// router.delete("/admin/plans/:id", isAdmin, deletePlan);

// export default router;



import express from "express";
import {requireFreshAuth} from '../middleware/freshAuth.js';
import {requirePermission} from '../utils/novyaPermissions.js';
import {
  createPlan,
  getAllPlans,
  getActivePlans,
  getPublicPlans,
  getPlanById,
  updatePlan,
  deletePlan,
  getMySubscription,
  createCheckoutSession,
  confirmCheckout,
  createPortalSession,
  cancelSubscription,
} from "../controller/subscription.controller.js";
import { protect, isAdmin, isBusinessOwner } from "../middleware/auth.middleware.js";

const router = express.Router();

// Public — used by the marketing/pricing page, no login required.
router.get("/public/plans", getPublicPlans);

router.use(protect);

// Business owner / shared
router.get("/plans", getActivePlans);
router.get("/me", isBusinessOwner, getMySubscription);
router.post("/checkout", isBusinessOwner, createCheckoutSession);
router.post("/confirm", isBusinessOwner, confirmCheckout);
router.post("/portal", isBusinessOwner, requireFreshAuth, createPortalSession);
router.post("/cancel", isBusinessOwner, requireFreshAuth, cancelSubscription);

// Admin plan management
router.post("/admin/plans", isAdmin, requirePermission('billing.administer'), requireFreshAuth, createPlan);
router.get("/admin/plans", isAdmin, requirePermission('billing.read'), getAllPlans);
router.get("/admin/plans/:id", isAdmin, requirePermission('billing.read'), getPlanById);
router.put("/admin/plans/:id", isAdmin, requirePermission('billing.administer'), requireFreshAuth, updatePlan);
router.delete("/admin/plans/:id", isAdmin, requirePermission('billing.administer'), requireFreshAuth, deletePlan);

export default router;
