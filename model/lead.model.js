import mongoose, { Schema } from "mongoose";

const leadSchema = new Schema(
  {
    org_id: {type:Schema.Types.ObjectId,ref:'NvOrganization',index:true},
    converted_to_org_id: {type:Schema.Types.ObjectId,ref:'NvOrganization'},
    conversionOperationId: String,
    assignedAt: Date,
    assignmentHistory: [{by:{type:Schema.Types.ObjectId,ref:'User'},from:{type:Schema.Types.ObjectId,ref:'User'},to:{type:Schema.Types.ObjectId,ref:'User'},reason:String,at:Date}],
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
        "assigned",
        "contacted",
        "qualified",
        "discovery",
        "offer",
        "negotiation",
        "proposal",
        "won",
        "lost",
        "disqualified",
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
      default: null,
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
    nextStep: String,
    nextActionAt: Date,
    lossReason: String,
    consentSource: String,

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
