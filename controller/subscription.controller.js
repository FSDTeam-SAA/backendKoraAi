// import mongoose from "mongoose";
// import httpStatus from "http-status";
// import SubscriptionPlan from "../model/subscriptionPlan.model.js";
// import Subscription from "../model/subscription.model.js";
// import Employee from "../model/employee.model.js";
// import Customer from "../model/customer.model.js";
// import Earning from "../model/earning.model.js";
// import AppError from "../errors/AppError.js";
// import catchAsync from "../utils/catchAsync.js";
// import sendResponse from "../utils/sendResponse.js";
// import stripe, { isStripeConfigured } from "../utils/stripe.js";

// const slugify = (value = "") =>
//   value
//     .toLowerCase()
//     .trim()
//     .replace(/[^a-z0-9]+/g, "-")
//     .replace(/^-+|-+$/g, "");

// const toCents = (amount) => Math.round(Number(amount || 0) * 100);

// const mapStripeStatus = (status) => {
//   switch (status) {
//     case "active":
//       return "active";
//     case "trialing":
//       return "trialing";
//     case "past_due":
//       return "past_due";
//     case "canceled":
//       return "canceled";
//     default:
//       return "incomplete";
//   }
// };

// // ─── Stripe product/price sync helpers ─────────────────────────────────────────
// const syncPlanToStripe = async (plan, { priceChanged = false } = {}) => {
//   if (!isStripeConfigured() || plan.isCustom) return plan;

//   // Create or update the product.
//   if (!plan.stripeProductId) {
//     const product = await stripe.products.create({
//       name: plan.name,
//       description: plan.description || undefined,
//       metadata: { planId: plan._id.toString() },
//     });
//     plan.stripeProductId = product.id;
//   } else {
//     await stripe.products.update(plan.stripeProductId, {
//       name: plan.name,
//       description: plan.description || undefined,
//     });
//   }

//   // Stripe prices are immutable — (re)create when missing or when price changed.
//   if (plan.monthlyPrice > 0 && (priceChanged || !plan.stripeMonthlyPriceId)) {
//     const monthly = await stripe.prices.create({
//       product: plan.stripeProductId,
//       unit_amount: toCents(plan.monthlyPrice),
//       currency: plan.currency,
//       recurring: { interval: "month" },
//     });
//     plan.stripeMonthlyPriceId = monthly.id;
//   }

//   if (plan.annualPrice > 0 && (priceChanged || !plan.stripeAnnualPriceId)) {
//     const annual = await stripe.prices.create({
//       product: plan.stripeProductId,
//       unit_amount: toCents(plan.annualPrice),
//       currency: plan.currency,
//       recurring: { interval: "year" },
//     });
//     plan.stripeAnnualPriceId = annual.id;
//   }

//   return plan;
// };

// // ─── Admin: create plan ────────────────────────────────────────────────────────
// export const createPlan = catchAsync(async (req, res) => {
//   const {
//     name,
//     description,
//     icon,
//     monthlyPrice,
//     annualPrice,
//     currency,
//     isCustom,
//     partnerCommission,
//     features,
//     limits,
//     highlight,
//     sortOrder,
//     isActive,
//   } = req.body;

//   if (!name?.trim()) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Plan name is required");
//   }

//   let slug = slugify(name);
//   const existing = await SubscriptionPlan.findOne({ slug });
//   if (existing) slug = `${slug}-${Date.now().toString().slice(-4)}`;

//   const plan = await SubscriptionPlan.create({
//     name: name.trim(),
//     slug,
//     description: description || "",
//     icon: icon || "zap",
//     monthlyPrice: Number(monthlyPrice) || 0,
//     annualPrice: Number(annualPrice) || 0,
//     currency: (currency || "eur").toLowerCase(),
//     isCustom: Boolean(isCustom),
//     partnerCommission: Number(partnerCommission) || 0,
//     features: Array.isArray(features) ? features.filter(Boolean) : [],
//     limits: limits || {},
//     highlight: Boolean(highlight),
//     sortOrder: Number(sortOrder) || 0,
//     isActive: isActive === undefined ? true : Boolean(isActive),
//   });

//   try {
//     await syncPlanToStripe(plan);
//     await plan.save();
//   } catch (error) {
//     console.error("Stripe plan sync failed (create):", error.message);
//   }

//   sendResponse(res, {
//     statusCode: httpStatus.CREATED,
//     success: true,
//     message: "Plan created successfully",
//     data: plan,
//   });
// });

// // ─── Admin: list all plans ─────────────────────────────────────────────────────
// export const getAllPlans = catchAsync(async (req, res) => {
//   const plans = await SubscriptionPlan.find().sort({ sortOrder: 1, monthlyPrice: 1 });

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Plans fetched successfully",
//     data: plans,
//   });
// });

// // ─── Public/BO: active plans ───────────────────────────────────────────────────
// export const getActivePlans = catchAsync(async (req, res) => {
//   const plans = await SubscriptionPlan.find({ isActive: true }).sort({
//     sortOrder: 1,
//     monthlyPrice: 1,
//   });

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Active plans fetched successfully",
//     data: plans,
//   });
// });

// // ─── Admin: get one ────────────────────────────────────────────────────────────
// export const getPlanById = catchAsync(async (req, res) => {
//   if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Invalid plan ID");
//   }
//   const plan = await SubscriptionPlan.findById(req.params.id);
//   if (!plan) throw new AppError(httpStatus.NOT_FOUND, "Plan not found");

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Plan fetched successfully",
//     data: plan,
//   });
// });

// // ─── Admin: update plan ────────────────────────────────────────────────────────
// export const updatePlan = catchAsync(async (req, res) => {
//   if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Invalid plan ID");
//   }
//   const plan = await SubscriptionPlan.findById(req.params.id);
//   if (!plan) throw new AppError(httpStatus.NOT_FOUND, "Plan not found");

//   const updatable = [
//     "name",
//     "description",
//     "icon",
//     "currency",
//     "isCustom",
//     "partnerCommission",
//     "features",
//     "limits",
//     "highlight",
//     "sortOrder",
//     "isActive",
//   ];
//   for (const key of updatable) {
//     if (req.body[key] !== undefined) plan[key] = req.body[key];
//   }

//   const priceChanged =
//     (req.body.monthlyPrice !== undefined &&
//       Number(req.body.monthlyPrice) !== plan.monthlyPrice) ||
//     (req.body.annualPrice !== undefined &&
//       Number(req.body.annualPrice) !== plan.annualPrice);

//   if (req.body.monthlyPrice !== undefined) plan.monthlyPrice = Number(req.body.monthlyPrice) || 0;
//   if (req.body.annualPrice !== undefined) plan.annualPrice = Number(req.body.annualPrice) || 0;

//   try {
//     await syncPlanToStripe(plan, { priceChanged });
//   } catch (error) {
//     console.error("Stripe plan sync failed (update):", error.message);
//   }

//   await plan.save();

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Plan updated successfully",
//     data: plan,
//   });
// });

// // ─── Admin: delete plan ────────────────────────────────────────────────────────
// export const deletePlan = catchAsync(async (req, res) => {
//   if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Invalid plan ID");
//   }
//   const plan = await SubscriptionPlan.findById(req.params.id);
//   if (!plan) throw new AppError(httpStatus.NOT_FOUND, "Plan not found");

//   const activeSubs = await Subscription.countDocuments({
//     plan_id: plan._id,
//     status: { $in: ["active", "trialing", "past_due"] },
//   });
//   if (activeSubs > 0) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       `Cannot delete: ${activeSubs} active subscription(s) use this plan. Deactivate it instead.`
//     );
//   }

//   if (isStripeConfigured() && plan.stripeProductId) {
//     try {
//       await stripe.products.update(plan.stripeProductId, { active: false });
//     } catch (error) {
//       console.error("Stripe product archive failed:", error.message);
//     }
//   }

//   await SubscriptionPlan.findByIdAndDelete(plan._id);

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Plan deleted successfully",
//     data: null,
//   });
// });

// // ─── BO: my subscription + live usage ──────────────────────────────────────────
// export const getMySubscription = catchAsync(async (req, res) => {
//   const ownerId = req.user._id;

//   let subscription = await Subscription.findOne({ owner_id: ownerId }).populate("plan_id");
//   if (!subscription) {
//     subscription = await Subscription.create({ owner_id: ownerId, status: "none" });
//     subscription = await subscription.populate("plan_id");
//   }

//   const [employees, customers] = await Promise.all([
//     Employee.countDocuments({ owner_id: ownerId }),
//     Customer.countDocuments({ owner_id: ownerId }),
//   ]);

//   // Storage / AI credits / automations / support are not metered yet.
//   const usage = {
//     employees,
//     customers,
//     storageGb: 0,
//     aiCredits: 0,
//     automations: 0,
//     supportRequests: 0,
//   };

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Subscription fetched successfully",
//     data: { subscription, usage, stripeReady: isStripeConfigured() },
//   });
// });

// // ─── BO: start Stripe Checkout ─────────────────────────────────────────────────
// export const createCheckoutSession = catchAsync(async (req, res) => {
//   if (!isStripeConfigured()) {
//     throw new AppError(httpStatus.SERVICE_UNAVAILABLE, "Payments are not configured yet");
//   }

//   const ownerId = req.user._id;
//   const { planId, billingCycle = "monthly" } = req.body;

//   if (!mongoose.Types.ObjectId.isValid(planId)) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Valid planId is required");
//   }

//   const plan = await SubscriptionPlan.findById(planId);
//   if (!plan || !plan.isActive) throw new AppError(httpStatus.NOT_FOUND, "Plan not available");
//   if (plan.isCustom) {
//     throw new AppError(httpStatus.BAD_REQUEST, "This plan requires contacting sales");
//   }

//   const priceId =
//     billingCycle === "annual" ? plan.stripeAnnualPriceId : plan.stripeMonthlyPriceId;
//   if (!priceId) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       `Plan has no ${billingCycle} price configured in Stripe`
//     );
//   }

//   let subscription = await Subscription.findOne({ owner_id: ownerId });
//   if (!subscription) subscription = await Subscription.create({ owner_id: ownerId });

//   if (!subscription.stripeCustomerId) {
//     const customer = await stripe.customers.create({
//       email: req.user.email,
//       name: req.user.name,
//       metadata: { ownerId: ownerId.toString() },
//     });
//     subscription.stripeCustomerId = customer.id;
//     await subscription.save();
//   }

//   const boUrl = process.env.BO_DASHBOARD_URL || "http://localhost:3001";
//   const metadata = {
//     ownerId: ownerId.toString(),
//     planId: plan._id.toString(),
//     billingCycle,
//   };

//   const session = await stripe.checkout.sessions.create({
//     mode: "subscription",
//     customer: subscription.stripeCustomerId,
//     line_items: [{ price: priceId, quantity: 1 }],
//     allow_promotion_codes: true,
//     success_url: `${boUrl}/subscription?status=success&session_id={CHECKOUT_SESSION_ID}`,
//     cancel_url: `${boUrl}/subscription?status=cancelled`,
//     metadata,
//     subscription_data: { metadata },
//   });

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Checkout session created",
//     data: { url: session.url },
//   });
// });

// // ─── BO: confirm a completed Checkout session (instant sync on redirect) ───────
// export const confirmCheckout = catchAsync(async (req, res) => {
//   if (!isStripeConfigured()) {
//     throw new AppError(httpStatus.SERVICE_UNAVAILABLE, "Payments are not configured yet");
//   }

//   const { sessionId } = req.body;
//   if (!sessionId) {
//     throw new AppError(httpStatus.BAD_REQUEST, "sessionId is required");
//   }

//   const session = await stripe.checkout.sessions.retrieve(sessionId);

//   // The session must belong to the requesting owner.
//   if (session.metadata?.ownerId && session.metadata.ownerId !== req.user._id.toString()) {
//     throw new AppError(httpStatus.FORBIDDEN, "This checkout session is not yours");
//   }
//   if (!session.subscription) {
//     throw new AppError(httpStatus.BAD_REQUEST, "No subscription on this session yet");
//   }

//   const stripeSub = await stripe.subscriptions.retrieve(session.subscription, {
//     expand: ["default_payment_method", "items.data.price"],
//   });
//   const updated = await applyStripeSubscription(stripeSub);

//   const populated = updated
//     ? await Subscription.findById(updated._id).populate("plan_id")
//     : null;

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Subscription confirmed",
//     data: populated,
//   });
// });

// // ─── BO: Stripe Billing Portal (update card / billing history / cancel) ────────
// export const createPortalSession = catchAsync(async (req, res) => {
//   if (!isStripeConfigured()) {
//     throw new AppError(httpStatus.SERVICE_UNAVAILABLE, "Payments are not configured yet");
//   }

//   const subscription = await Subscription.findOne({ owner_id: req.user._id });
//   if (!subscription?.stripeCustomerId) {
//     throw new AppError(httpStatus.BAD_REQUEST, "No billing account yet. Subscribe to a plan first.");
//   }

//   const boUrl = process.env.BO_DASHBOARD_URL || "http://localhost:3001";
//   const portal = await stripe.billingPortal.sessions.create({
//     customer: subscription.stripeCustomerId,
//     return_url: `${boUrl}/subscription`,
//   });

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Portal session created",
//     data: { url: portal.url },
//   });
// });

// // ─── BO: cancel at period end ──────────────────────────────────────────────────
// export const cancelSubscription = catchAsync(async (req, res) => {
//   if (!isStripeConfigured()) {
//     throw new AppError(httpStatus.SERVICE_UNAVAILABLE, "Payments are not configured yet");
//   }

//   const subscription = await Subscription.findOne({ owner_id: req.user._id });
//   if (!subscription?.stripeSubscriptionId) {
//     throw new AppError(httpStatus.BAD_REQUEST, "No active subscription to cancel");
//   }

//   await stripe.subscriptions.update(subscription.stripeSubscriptionId, {
//     cancel_at_period_end: true,
//   });
//   subscription.cancelAtPeriodEnd = true;
//   await subscription.save();

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Subscription will cancel at the end of the billing period",
//     data: subscription,
//   });
// });

// // ─── Webhook helpers ───────────────────────────────────────────────────────────
// const applyStripeSubscription = async (stripeSub) => {
//   const ownerId = stripeSub.metadata?.ownerId;

//   let subscription =
//     (await Subscription.findOne({ stripeSubscriptionId: stripeSub.id })) ||
//     (await Subscription.findOne({ stripeCustomerId: stripeSub.customer })) ||
//     (ownerId ? await Subscription.findOne({ owner_id: ownerId }) : null);

//   if (!subscription && ownerId) {
//     subscription = await Subscription.create({ owner_id: ownerId });
//   }
//   if (!subscription) return;

//   subscription.stripeSubscriptionId = stripeSub.id;
//   subscription.stripeCustomerId = stripeSub.customer;
//   subscription.status = mapStripeStatus(stripeSub.status);
//   if (stripeSub.metadata?.planId) subscription.plan_id = stripeSub.metadata.planId;
//   if (stripeSub.metadata?.billingCycle) subscription.billingCycle = stripeSub.metadata.billingCycle;
//   if (stripeSub.current_period_start)
//     subscription.currentPeriodStart = new Date(stripeSub.current_period_start * 1000);
//   if (stripeSub.current_period_end)
//     subscription.currentPeriodEnd = new Date(stripeSub.current_period_end * 1000);
//   subscription.cancelAtPeriodEnd = Boolean(stripeSub.cancel_at_period_end);
//   if (!subscription.memberSince) {
//     subscription.memberSince = new Date((stripeSub.start_date || Date.now() / 1000) * 1000);
//   }

//   const item = stripeSub.items?.data?.[0];
//   if (item?.price?.unit_amount) subscription.amount = item.price.unit_amount / 100;

//   const pm = stripeSub.default_payment_method;
//   if (pm && typeof pm === "object" && pm.card) {
//     subscription.paymentMethod = {
//       brand: pm.card.brand,
//       last4: pm.card.last4,
//       expMonth: pm.card.exp_month,
//       expYear: pm.card.exp_year,
//     };
//   }

//   await subscription.save();
//   return subscription;
// };

// // ─── Stripe webhook (raw body — mounted before express.json in server.js) ──────
// export const stripeWebhook = async (req, res) => {
//   if (!isStripeConfigured()) return res.status(200).json({ received: true });

//   const signature = req.headers["stripe-signature"];
//   let event;
//   try {
//     event = stripe.webhooks.constructEvent(
//       req.body,
//       signature,
//       process.env.STRIPE_WEBHOOK_SECRET
//     );
//   } catch (error) {
//     return res.status(400).send(`Webhook Error: ${error.message}`);
//   }

//   try {
//     switch (event.type) {
//       case "checkout.session.completed": {
//         const session = event.data.object;
//         if (session.subscription) {
//           const stripeSub = await stripe.subscriptions.retrieve(session.subscription, {
//             expand: ["default_payment_method", "items.data.price"],
//           });
//           await applyStripeSubscription(stripeSub);
//         }
//         break;
//       }

//       case "customer.subscription.created":
//       case "customer.subscription.updated": {
//         const stripeSub = await stripe.subscriptions.retrieve(event.data.object.id, {
//           expand: ["default_payment_method", "items.data.price"],
//         });
//         await applyStripeSubscription(stripeSub);
//         break;
//       }

//       case "customer.subscription.deleted": {
//         const subscription = await Subscription.findOne({
//           stripeSubscriptionId: event.data.object.id,
//         });
//         if (subscription) {
//           subscription.status = "canceled";
//           subscription.cancelAtPeriodEnd = false;
//           await subscription.save();
//         }
//         break;
//       }

//       case "invoice.paid": {
//         const invoice = event.data.object;
//         if (
//           invoice.subscription &&
//           ["subscription_create", "subscription_cycle"].includes(invoice.billing_reason)
//         ) {
//           const subscription = await Subscription.findOne({
//             stripeSubscriptionId: invoice.subscription,
//           }).populate("plan_id");

//           // Pay the referring partner their recurring commission for this cycle.
//           if (subscription?.referredByPartner_id && subscription.plan_id?.partnerCommission > 0) {
//             await Earning.create({
//               partner_id: subscription.referredByPartner_id,
//               customer_id: null,
//               amount: invoice.amount_paid / 100,
//               commission: subscription.plan_id.partnerCommission,
//               commissionRate: 0,
//               status: "pending",
//             });
//           }
//         }
//         break;
//       }

//       case "invoice.payment_failed": {
//         const subscription = await Subscription.findOne({
//           stripeSubscriptionId: event.data.object.subscription,
//         });
//         if (subscription) {
//           subscription.status = "past_due";
//           await subscription.save();
//         }
//         break;
//       }

//       default:
//         break;
//     }
//   } catch (error) {
//     console.error("Stripe webhook handling error:", error.message);
//   }

//   res.status(200).json({ received: true });
// };




// import mongoose from "mongoose";
// import httpStatus from "http-status";
// import SubscriptionPlan, { formatUsageDisplay } from "../model/subscriptionPlan.model.js";
// import Subscription from "../model/subscription.model.js";
// import Employee from "../model/employee.model.js";
// import Customer from "../model/customer.model.js";
// import Earning from "../model/earning.model.js";
// import AppError from "../errors/AppError.js";
// import catchAsync from "../utils/catchAsync.js";
// import sendResponse from "../utils/sendResponse.js";
// import stripe, { isStripeConfigured } from "../utils/stripe.js";


import mongoose from "mongoose";
import httpStatus from "http-status";
// এখানে Named Import ব্যবহার করা হয়েছে
import  SubscriptionPlan from "../model/subscriptionPlan.model.js";
import Subscription from "../model/subscription.model.js";
import Employee from "../model/employee.model.js";
import Customer from "../model/customer.model.js";
import Earning from "../model/earning.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import stripe, { isStripeConfigured } from "../utils/stripe.js";

const slugify = (value = "") =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

const toCents = (amount) => Math.round(Number(amount || 0) * 100);

const mapStripeStatus = (status) => {
  switch (status) {
    case "active":
      return "active";
    case "trialing":
      return "trialing";
    case "past_due":
      return "past_due";
    case "canceled":
      return "canceled";
    default:
      return "incomplete";
  }
};

// ─── Stripe product/price sync helpers ─────────────────────────────────────────
const syncPlanToStripe = async (plan, { priceChanged = false } = {}) => {
  if (!isStripeConfigured() || plan.isCustom) return plan;

  // Create or update the product.
  if (!plan.stripeProductId) {
    const product = await stripe.products.create({
      name: plan.name,
      description: plan.description || undefined,
      metadata: { planId: plan._id.toString() },
    });
    plan.stripeProductId = product.id;
  } else {
    await stripe.products.update(plan.stripeProductId, {
      name: plan.name,
      description: plan.description || undefined,
    });
  }

  // Stripe prices are immutable — (re)create when missing or when price changed.
  if (plan.monthlyPrice > 0 && (priceChanged || !plan.stripeMonthlyPriceId)) {
    const monthly = await stripe.prices.create({
      product: plan.stripeProductId,
      unit_amount: toCents(plan.monthlyPrice),
      currency: plan.currency,
      recurring: { interval: "month" },
    });
    plan.stripeMonthlyPriceId = monthly.id;
  }

  if (plan.annualPrice > 0 && (priceChanged || !plan.stripeAnnualPriceId)) {
    const annual = await stripe.prices.create({
      product: plan.stripeProductId,
      unit_amount: toCents(plan.annualPrice),
      currency: plan.currency,
      recurring: { interval: "year" },
    });
    plan.stripeAnnualPriceId = annual.id;
  }

  return plan;
};

// ─── Admin: create plan ────────────────────────────────────────────────────────
export const createPlan = catchAsync(async (req, res) => {
  const {
    name,
    subtitle,
    description,
    tagline,
    dashboardSystemNote,
    usageItems,
    badgeText,
    ctaLabel,
    icon,
    monthlyPrice,
    annualPrice,
    currency,
    isCustom,
    partnerCommission,
    features,
    limits,
    highlight,
    sortOrder,
    isActive,
  } = req.body;

  if (!name?.trim()) {
    throw new AppError(httpStatus.BAD_REQUEST, "Plan name is required");
  }

  let slug = slugify(name);
  const existing = await SubscriptionPlan.findOne({ slug });
  if (existing) slug = `${slug}-${Date.now().toString().slice(-4)}`;

  const plan = await SubscriptionPlan.create({
    name: name.trim(),
    slug,
    subtitle: subtitle || "",
    description: description || "",
    tagline: tagline || "",
    dashboardSystemNote: dashboardSystemNote || "",
    usageItems: Array.isArray(usageItems) ? usageItems : [],
    badgeText: badgeText || "",
    ctaLabel: ctaLabel || "Start Free Trial",
    icon: icon || "zap",
    monthlyPrice: Number(monthlyPrice) || 0,
    annualPrice: Number(annualPrice) || 0,
    currency: (currency || "eur").toLowerCase(),
    isCustom: Boolean(isCustom),
    partnerCommission: Number(partnerCommission) || 0,
    features: Array.isArray(features) ? features.filter(Boolean) : [],
    limits: limits || {},
    highlight: Boolean(highlight),
    sortOrder: Number(sortOrder) || 0,
    isActive: isActive === undefined ? true : Boolean(isActive),
  });

  try {
    await syncPlanToStripe(plan);
    await plan.save();
  } catch (error) {
    console.error("Stripe plan sync failed (create):", error.message);
  }

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Plan created successfully",
    data: plan,
  });
});

// ─── Admin: list all plans ─────────────────────────────────────────────────────
export const getAllPlans = catchAsync(async (req, res) => {
  const plans = await SubscriptionPlan.find().sort({ sortOrder: 1, monthlyPrice: 1 });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Plans fetched successfully",
    data: plans,
  });
});

// ─── Public/BO: active plans ───────────────────────────────────────────────────
export const getActivePlans = catchAsync(async (req, res) => {
  const plans = await SubscriptionPlan.find({ isActive: true }).sort({
    sortOrder: 1,
    monthlyPrice: 1,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Active plans fetched successfully",
    data: plans,
  });
});

// ─── Public (no auth): pricing page ────────────────────────────────────────────
// Shaped 1:1 for the marketing pricing page — no Stripe ids, no internal
// fields, every "Included Usage" row pre-formatted to its display string.
export const getPublicPlans = catchAsync(async (req, res) => {
  const plans = await SubscriptionPlan.find({ isActive: true })
    .sort({ sortOrder: 1, monthlyPrice: 1 })
    .select(
      "name slug subtitle description tagline icon monthlyPrice annualPrice currency isCustom badgeText highlight dashboardSystemNote usageItems ctaLabel"
    );

  const shaped = plans.map((plan) => ({
    id: plan._id,
    name: plan.name,
    slug: plan.slug,
    subtitle: plan.subtitle,
    tagline: plan.tagline || plan.description,
    icon: plan.icon,
    isCustom: plan.isCustom,
    badgeText: plan.badgeText,
    highlight: plan.highlight,
    pricing: plan.isCustom
      ? {
          display: `€${plan.monthlyPrice}+`,
          period: "month",
          note: "Custom Pricing",
        }
      : {
          monthly: plan.monthlyPrice,
          annual: plan.annualPrice,
          currency: plan.currency,
          period: "month",
        },
    dashboardSystem: {
      title: "DASHBOARD SYSTEM",
      note: plan.dashboardSystemNote,
    },
    includedUsage: (plan.usageItems || []).map((item) => ({
      key: item.key,
      icon: item.icon,
      label: item.label,
      value: formatUsageDisplay(item),
    })),
    ctaLabel: plan.ctaLabel || "Start Free Trial",
  }));

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Pricing plans fetched successfully",
    data: shaped,
  });
});

// ─── Admin: get one ────────────────────────────────────────────────────────────
export const getPlanById = catchAsync(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid plan ID");
  }
  const plan = await SubscriptionPlan.findById(req.params.id);
  if (!plan) throw new AppError(httpStatus.NOT_FOUND, "Plan not found");

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Plan fetched successfully",
    data: plan,
  });
});

// ─── Admin: update plan ────────────────────────────────────────────────────────
export const updatePlan = catchAsync(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid plan ID");
  }
  const plan = await SubscriptionPlan.findById(req.params.id);
  if (!plan) throw new AppError(httpStatus.NOT_FOUND, "Plan not found");

  const updatable = [
    "name",
    "subtitle",
    "description",
    "tagline",
    "dashboardSystemNote",
    "usageItems",
    "badgeText",
    "ctaLabel",
    "icon",
    "currency",
    "isCustom",
    "partnerCommission",
    "features",
    "limits",
    "highlight",
    "sortOrder",
    "isActive",
  ];
  for (const key of updatable) {
    if (req.body[key] !== undefined) plan[key] = req.body[key];
  }

  const priceChanged =
    (req.body.monthlyPrice !== undefined &&
      Number(req.body.monthlyPrice) !== plan.monthlyPrice) ||
    (req.body.annualPrice !== undefined &&
      Number(req.body.annualPrice) !== plan.annualPrice);

  if (req.body.monthlyPrice !== undefined) plan.monthlyPrice = Number(req.body.monthlyPrice) || 0;
  if (req.body.annualPrice !== undefined) plan.annualPrice = Number(req.body.annualPrice) || 0;

  try {
    await syncPlanToStripe(plan, { priceChanged });
  } catch (error) {
    console.error("Stripe plan sync failed (update):", error.message);
  }

  await plan.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Plan updated successfully",
    data: plan,
  });
});

// ─── Admin: delete plan ────────────────────────────────────────────────────────
export const deletePlan = catchAsync(async (req, res) => {
  if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid plan ID");
  }
  const plan = await SubscriptionPlan.findById(req.params.id);
  if (!plan) throw new AppError(httpStatus.NOT_FOUND, "Plan not found");

  const activeSubs = await Subscription.countDocuments({
    plan_id: plan._id,
    status: { $in: ["active", "trialing", "past_due"] },
  });
  if (activeSubs > 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Cannot delete: ${activeSubs} active subscription(s) use this plan. Deactivate it instead.`
    );
  }

  if (isStripeConfigured() && plan.stripeProductId) {
    try {
      await stripe.products.update(plan.stripeProductId, { active: false });
    } catch (error) {
      console.error("Stripe product archive failed:", error.message);
    }
  }

  await SubscriptionPlan.findByIdAndDelete(plan._id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Plan deleted successfully",
    data: null,
  });
});

// ─── BO: my subscription + live usage ──────────────────────────────────────────
export const getMySubscription = catchAsync(async (req, res) => {
  const ownerId = req.user._id;

  let subscription = await Subscription.findOne({ owner_id: ownerId }).populate("plan_id");
  if (!subscription) {
    subscription = await Subscription.create({ owner_id: ownerId, status: "none" });
    subscription = await subscription.populate("plan_id");
  }

  const [employees, customers] = await Promise.all([
    Employee.countDocuments({ owner_id: ownerId }),
    Customer.countDocuments({ owner_id: ownerId }),
  ]);

  // Storage / AI credits / automations / support are not metered yet.
  const usage = {
    employees,
    customers,
    storageGb: 0,
    aiCredits: 0,
    automations: 0,
    supportRequests: 0,
  };

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Subscription fetched successfully",
    data: { subscription, usage, stripeReady: isStripeConfigured() },
  });
});

// ─── BO: start Stripe Checkout ─────────────────────────────────────────────────
export const createCheckoutSession = catchAsync(async (req, res) => {
  if (!isStripeConfigured()) {
    throw new AppError(httpStatus.SERVICE_UNAVAILABLE, "Payments are not configured yet");
  }

  const ownerId = req.user._id;
  const { planId, billingCycle = "monthly" } = req.body;

  if (!mongoose.Types.ObjectId.isValid(planId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid planId is required");
  }

  const plan = await SubscriptionPlan.findById(planId);
  if (!plan || !plan.isActive) throw new AppError(httpStatus.NOT_FOUND, "Plan not available");
  if (plan.isCustom) {
    throw new AppError(httpStatus.BAD_REQUEST, "This plan requires contacting sales");
  }

  const priceId =
    billingCycle === "annual" ? plan.stripeAnnualPriceId : plan.stripeMonthlyPriceId;
  if (!priceId) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Plan has no ${billingCycle} price configured in Stripe`
    );
  }

  let subscription = await Subscription.findOne({ owner_id: ownerId });
  if (!subscription) subscription = await Subscription.create({ owner_id: ownerId });

  if (!subscription.stripeCustomerId) {
    const customer = await stripe.customers.create({
      email: req.user.email,
      name: req.user.name,
      metadata: { ownerId: ownerId.toString() },
    });
    subscription.stripeCustomerId = customer.id;
    await subscription.save();
  }

  const boUrl = process.env.BO_DASHBOARD_URL || "http://localhost:3001";
  const metadata = {
    ownerId: ownerId.toString(),
    planId: plan._id.toString(),
    billingCycle,
  };

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: subscription.stripeCustomerId,
    line_items: [{ price: priceId, quantity: 1 }],
    allow_promotion_codes: true,
    success_url: `${boUrl}/subscription?status=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${boUrl}/subscription?status=cancelled`,
    metadata,
    subscription_data: { metadata },
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Checkout session created",
    data: { url: session.url },
  });
});

// ─── BO: confirm a completed Checkout session (instant sync on redirect) ───────
export const confirmCheckout = catchAsync(async (req, res) => {
  if (!isStripeConfigured()) {
    throw new AppError(httpStatus.SERVICE_UNAVAILABLE, "Payments are not configured yet");
  }

  const { sessionId } = req.body;
  if (!sessionId) {
    throw new AppError(httpStatus.BAD_REQUEST, "sessionId is required");
  }

  const session = await stripe.checkout.sessions.retrieve(sessionId);

  // The session must belong to the requesting owner.
  if (session.metadata?.ownerId && session.metadata.ownerId !== req.user._id.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "This checkout session is not yours");
  }
  if (!session.subscription) {
    throw new AppError(httpStatus.BAD_REQUEST, "No subscription on this session yet");
  }

  const stripeSub = await stripe.subscriptions.retrieve(session.subscription, {
    expand: ["default_payment_method", "items.data.price"],
  });
  const updated = await applyStripeSubscription(stripeSub);

  const populated = updated
    ? await Subscription.findById(updated._id).populate("plan_id")
    : null;

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Subscription confirmed",
    data: populated,
  });
});

// ─── BO: Stripe Billing Portal (update card / billing history / cancel) ────────
export const createPortalSession = catchAsync(async (req, res) => {
  if (!isStripeConfigured()) {
    throw new AppError(httpStatus.SERVICE_UNAVAILABLE, "Payments are not configured yet");
  }

  const subscription = await Subscription.findOne({ owner_id: req.user._id });
  if (!subscription?.stripeCustomerId) {
    throw new AppError(httpStatus.BAD_REQUEST, "No billing account yet. Subscribe to a plan first.");
  }

  const boUrl = process.env.BO_DASHBOARD_URL || "http://localhost:3001";
  const portal = await stripe.billingPortal.sessions.create({
    customer: subscription.stripeCustomerId,
    return_url: `${boUrl}/subscription`,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Portal session created",
    data: { url: portal.url },
  });
});

// ─── BO: cancel at period end ──────────────────────────────────────────────────
export const cancelSubscription = catchAsync(async (req, res) => {
  if (!isStripeConfigured()) {
    throw new AppError(httpStatus.SERVICE_UNAVAILABLE, "Payments are not configured yet");
  }

  const subscription = await Subscription.findOne({ owner_id: req.user._id });
  if (!subscription?.stripeSubscriptionId) {
    throw new AppError(httpStatus.BAD_REQUEST, "No active subscription to cancel");
  }

  await stripe.subscriptions.update(subscription.stripeSubscriptionId, {
    cancel_at_period_end: true,
  });
  subscription.cancelAtPeriodEnd = true;
  await subscription.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Subscription will cancel at the end of the billing period",
    data: subscription,
  });
});

// ─── Webhook helpers ───────────────────────────────────────────────────────────
const applyStripeSubscription = async (stripeSub) => {
  const ownerId = stripeSub.metadata?.ownerId;

  let subscription =
    (await Subscription.findOne({ stripeSubscriptionId: stripeSub.id })) ||
    (await Subscription.findOne({ stripeCustomerId: stripeSub.customer })) ||
    (ownerId ? await Subscription.findOne({ owner_id: ownerId }) : null);

  if (!subscription && ownerId) {
    subscription = await Subscription.create({ owner_id: ownerId });
  }
  if (!subscription) return;

  subscription.stripeSubscriptionId = stripeSub.id;
  subscription.stripeCustomerId = stripeSub.customer;
  subscription.status = mapStripeStatus(stripeSub.status);
  if (stripeSub.metadata?.planId) subscription.plan_id = stripeSub.metadata.planId;
  if (stripeSub.metadata?.billingCycle) subscription.billingCycle = stripeSub.metadata.billingCycle;
  if (stripeSub.current_period_start)
    subscription.currentPeriodStart = new Date(stripeSub.current_period_start * 1000);
  if (stripeSub.current_period_end)
    subscription.currentPeriodEnd = new Date(stripeSub.current_period_end * 1000);
  subscription.cancelAtPeriodEnd = Boolean(stripeSub.cancel_at_period_end);
  if (!subscription.memberSince) {
    subscription.memberSince = new Date((stripeSub.start_date || Date.now() / 1000) * 1000);
  }

  const item = stripeSub.items?.data?.[0];
  if (item?.price?.unit_amount) subscription.amount = item.price.unit_amount / 100;

  const pm = stripeSub.default_payment_method;
  if (pm && typeof pm === "object" && pm.card) {
    subscription.paymentMethod = {
      brand: pm.card.brand,
      last4: pm.card.last4,
      expMonth: pm.card.exp_month,
      expYear: pm.card.exp_year,
    };
  }

  await subscription.save();
  return subscription;
};

// ─── Stripe webhook (raw body — mounted before express.json in server.js) ──────
export const stripeWebhook = async (req, res) => {
  if (!isStripeConfigured()) return res.status(200).json({ received: true });

  const signature = req.headers["stripe-signature"];
  let event;
  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch (error) {
    return res.status(400).send(`Webhook Error: ${error.message}`);
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object;
        if (session.subscription) {
          const stripeSub = await stripe.subscriptions.retrieve(session.subscription, {
            expand: ["default_payment_method", "items.data.price"],
          });
          await applyStripeSubscription(stripeSub);
        }
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const stripeSub = await stripe.subscriptions.retrieve(event.data.object.id, {
          expand: ["default_payment_method", "items.data.price"],
        });
        await applyStripeSubscription(stripeSub);
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = await Subscription.findOne({
          stripeSubscriptionId: event.data.object.id,
        });
        if (subscription) {
          subscription.status = "canceled";
          subscription.cancelAtPeriodEnd = false;
          await subscription.save();
        }
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object;
        if (
          invoice.subscription &&
          ["subscription_create", "subscription_cycle"].includes(invoice.billing_reason)
        ) {
          const subscription = await Subscription.findOne({
            stripeSubscriptionId: invoice.subscription,
          }).populate("plan_id");

          // Pay the referring partner their recurring commission for this cycle.
          if (subscription?.referredByPartner_id && subscription.plan_id?.partnerCommission > 0) {
            await Earning.create({
              partner_id: subscription.referredByPartner_id,
              customer_id: null,
              plan_id: subscription.plan_id._id,
              amount: invoice.amount_paid / 100,
              commission: subscription.plan_id.partnerCommission,
              commissionRate: 0,
              status: "pending",
            });
          }
        }
        break;
      }

      case "invoice.payment_failed": {
        const subscription = await Subscription.findOne({
          stripeSubscriptionId: event.data.object.subscription,
        });
        if (subscription) {
          subscription.status = "past_due";
          await subscription.save();
        }
        break;
      }

      default:
        break;
    }
  } catch (error) {
    console.error("Stripe webhook handling error:", error.message);
  }

  res.status(200).json({ received: true });
};
