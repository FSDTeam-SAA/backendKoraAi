import mongoose, { Schema } from "mongoose";

const leadSchema = new Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },

    email: {
      type: String,
      default: "",
    },

    phone: {
      type: String,
      default: "",
    },

    company: {
      type: String,
      default: "",
    },

    source: {
      type: String,
      enum: [
        "website",
        "referral",
        "ad_campaign",
        "partner",
        "manual",
        "lead_generator",
        "other",
      ],
      default: "manual",
    },

    status: {
      type: String,
      enum: [
        "new",
        "contacted",
        "qualified",
        "proposal",
        "won",
        "lost",
      ],
      default: "new",
    },

    score: {
      type: Number,
      default: 0,
    },

    owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    territory_id: {
      type: Schema.Types.ObjectId,
      ref: "Territory",
      default: null,
    },

    notes: {
      type: String,
      default: "",
    },

    estimatedValue: {
      type: Number,
      default: 0,
    },

    converted_to_customer_id: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      default: null,
    },

    website: {
      type: String,
      default: "",
    },

    rating: {
      type: Number,
      default: 0,
    },

    address: {
      type: String,
      default: "",
    },

    businessType: {
      type: String,
      default: "",
    },
  },

  {
    timestamps: true,
  }
);

const Lead = mongoose.model(
  "Lead",
  leadSchema
);

export default Lead;