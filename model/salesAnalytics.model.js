import mongoose, { Schema } from "mongoose";

const salesAnalyticsSchema = new Schema(
  {
    analytics_id: {
      type: String,
      unique: true,
    },

    period: {
      type: String,
      enum: [
        "daily",
        "weekly",
        "monthly",
        "yearly",
      ],
      default: "monthly",
    },

    periodStart: {
      type: Date,
      required: true,
    },

    periodEnd: {
      type: Date,
      required: true,
    },

    partner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    territory_id: {
      type: Schema.Types.ObjectId,
      ref: "Territory",
      default: null,
    },

    totalRevenue: {
      type: Number,
      default: 0,
    },

    totalLeads: {
      type: Number,
      default: 0,
    },

    totalDeals: {
      type: Number,
      default: 0,
    },

    dealsWon: {
      type: Number,
      default: 0,
    },

    conversionRate: {
      type: Number,
      default: 0,
    },

    avgDealValue: {
      type: Number,
      default: 0,
    },
  },

  {
    timestamps: true,
  }
);


salesAnalyticsSchema.pre(
  "save",
  function () {

    if (!this.analytics_id) {

      this.analytics_id =
        "SA-" +
        String(Date.now()).slice(-8);
    }
  }
);


const SalesAnalytics = mongoose.model(
  "SalesAnalytics",
  salesAnalyticsSchema
);

export default SalesAnalytics;