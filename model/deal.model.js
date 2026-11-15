import mongoose, { Schema } from "mongoose";

const dealSchema = new Schema(
  {
    partner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    customer_id: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },

    amount: {
      type: Number,
      required: true,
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
        "open",
        "in_progress",
        "won",
        "lost",
      ],
      default: "open",
    },

    payoutStatus: {
      type: String,
      enum: [
        "pending",
        "paid",
      ],
      default: "pending",
    },

    closedAt: {
      type: Date,
      default: null,
    },

    notes: {
      type: String,
      default: "",
    },
  },

  {
    timestamps: true,
  }
);

const Deal = mongoose.model(
  "Deal",
  dealSchema
);

export default Deal;