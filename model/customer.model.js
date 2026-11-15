import mongoose, { Schema } from "mongoose";

const customerSchema = new Schema(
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

    firstName: { type: String, trim: true, default: "" },
    lastName: { type: String, trim: true, default: "" },
    org_id: { type: Schema.Types.ObjectId, ref: "NvOrganization", default: null, index: true },
    location: { type: String, default: "" },
    marketingConsent: { type: Boolean, default: false },
    loyaltyPoints: { type: Number, default: 0, min: 0 },
    currency: { type: String, default: "EUR" },
    preferences: {
      service: String, employee: String, contactChannel: String,
      day: String, time: String, paymentMethod: String,
    },
    reminders: [{ title: String, dueAt: Date, detail: String }],
    koraInsight: { type: String, default: "" },
    sampleKey: { type: String, index: true, sparse: true },

    owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    partner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    tags: {
      type: [String],
      default: [],
    },

    notes: {
      type: String,
      default: "",
    },

    status: {
      type: String,
      enum: [
        "active",
        "inactive",
        "at_risk",
      ],
      default: "active",
    },

    totalSpend: {
      type: Number,
      default: 0,
    },

    totalAppointments: {
      type: Number,
      default: 0,
    },

    lastAppointment: {
      type: Date,
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

const Customer = mongoose.model(
  "Customer",
  customerSchema
);

export default Customer;
