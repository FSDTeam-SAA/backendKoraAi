import mongoose, { Schema } from "mongoose";

/**
 * Subscription plans are created and managed by admins. Each plan maps to a
 * Stripe Product with two recurring Prices (monthly + annual). The recurring
 * `partnerCommission` is what a referring sale partner earns each billing cycle.
 */
const subscriptionPlanSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },

    description: {
      type: String,
      default: "",
    },

    // UI icon key: send | zap | bar-chart | crown
    icon: {
      type: String,
      default: "zap",
    },

    monthlyPrice: {
      type: Number,
      default: 0,
    },

    // Total charged per year on the annual plan (already discounted).
    annualPrice: {
      type: Number,
      default: 0,
    },

    currency: {
      type: String,
      default: "eur",
      lowercase: true,
    },

    // Enterprise-style "Contact Us" plan — no self-serve checkout.
    isCustom: {
      type: Boolean,
      default: false,
    },

    // Recurring commission paid to the referring partner each cycle (€).
    partnerCommission: {
      type: Number,
      default: 0,
    },

    features: {
      type: [String],
      default: [],
    },

    // -1 means unlimited.
    limits: {
      employees: { type: Number, default: 0 },
      customers: { type: Number, default: 0 },
      storageGb: { type: Number, default: 0 },
      aiCredits: { type: Number, default: 0 },
      automations: { type: Number, default: 0 },
      supportRequests: { type: Number, default: 0 },
    },

    highlight: {
      type: Boolean,
      default: false,
    },

    sortOrder: {
      type: Number,
      default: 0,
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    // Stripe references (populated when keys are configured)
    stripeProductId: { type: String, default: "" },
    stripeMonthlyPriceId: { type: String, default: "" },
    stripeAnnualPriceId: { type: String, default: "" },
  },
  {
    timestamps: true,
  }
);

const SubscriptionPlan = mongoose.model("SubscriptionPlan", subscriptionPlanSchema);

export default SubscriptionPlan;
