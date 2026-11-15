import mongoose, { Schema } from "mongoose";

const earningSchema = new Schema(
  {
    stripeInvoiceId: { type: String, unique: true, sparse: true },
    partner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    deal_id: {
      type: Schema.Types.ObjectId,
      ref: "Deal",
      default: null,
    },

    customer_id: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      default: null,
    },

    plan_id: {
      type: Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      default: null,
    },

    amount: {
      type: Number,
      default: 0,
    },

    commission: {
      type: Number,
      default: 0,
    },

    commissionRate: {
      type: Number,
      default: 20,
    },

    status: {
      type: String,
      enum: [
        "pending",
        "paid",
        "cancelled",
      ],
      default: "pending",
    },

    paidAt: {
      type: Date,
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

const Earning = mongoose.model(
  "Earning",
  earningSchema
);

export default Earning;
