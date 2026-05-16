import mongoose, { Schema } from "mongoose";

const salePartnerSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    businessName: {
      type: String,
      default: "",
    },

    territory_id: {
      type: Schema.Types.ObjectId,
      ref: "Territory",
      default: null,
    },

    commissionRate: {
      type: Number,
      default: 20,
    },

    tier: {
      type: String,
      enum: [
        "basic",
        "standard",
        "premium",
        "elite",
      ],
      default: "basic",
    },

    status: {
      type: String,
      enum: [
        "active",
        "inactive",
        "suspended",
      ],
      default: "active",
    },

    totalEarnings: {
      type: Number,
      default: 0,
    },

    totalCustomers: {
      type: Number,
      default: 0,
    },

    totalLeads: {
      type: Number,
      default: 0,
    },

    dealsClosedCount: {
      type: Number,
      default: 0,
    },

    created_by_admin_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

const SalePartner = mongoose.model(
  "SalePartner",
  salePartnerSchema
);

export default SalePartner;