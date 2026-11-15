import mongoose, { Schema } from "mongoose";

/**
 * One subscription record per business owner. Mirrors the Stripe subscription
 * state (kept in sync via webhooks) plus cached billing + payment-method info
 * used by the Business Owner subscription page.
 */
const subscriptionSchema = new Schema(
  {
    org_id: { type: Schema.Types.ObjectId, ref: 'NvOrganization', index: true },
    planVersion_id: { type: Schema.Types.ObjectId, ref: 'NvPlanVersion' },
    trialEndsAt: Date,
    trialUsed: { type: Boolean, default: false },
    graceEndsAt: Date,
    pendingPlan: { slug: String, version: Number, effectiveAt: Date },
    customContract: { features: Schema.Types.Mixed, limits: Schema.Types.Mixed, version: String },
    owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    plan_id: {
      type: Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      default: null,
    },

    status: {
      type: String,
      enum: [
        "none",
        "trialing",
        "active",
        "past_due",
        "incomplete",
        "canceled",
        "restricted", "suspended", "cancel_at_period_end", "cancelled", "archived",
      ],
      default: "none",
    },

    billingCycle: {
      type: String,
      enum: ["monthly", "annual"],
      default: "monthly",
    },

    stripeCustomerId: { type: String, default: "" },
    stripeSubscriptionId: { type: String, default: "" },

    currentPeriodStart: { type: Date, default: null },
    currentPeriodEnd: { type: Date, default: null },
    cancelAtPeriodEnd: { type: Boolean, default: false },

    memberSince: { type: Date, default: null },

    // Amount charged for the current cycle (cached for display).
    amount: { type: Number, default: 0 },

    paymentMethod: {
      brand: { type: String, default: "" },
      last4: { type: String, default: "" },
      expMonth: { type: Number, default: 0 },
      expYear: { type: Number, default: 0 },
    },

    // The partner who referred this owner — earns recurring commission.
    referredByPartner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

const Subscription = mongoose.model("Subscription", subscriptionSchema);

export default Subscription;
