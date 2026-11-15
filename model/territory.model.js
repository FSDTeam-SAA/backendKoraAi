import mongoose, { Schema } from "mongoose";

const territorySchema = new Schema(
  {
    parent_id: {type:Schema.Types.ObjectId,ref:'Territory',default:null,index:true},
    delegated_lead_id: {type:Schema.Types.ObjectId,ref:'User',default:null,index:true},
    capacity: {type:Number,default:30,min:1},
    industry: String,
    name: {
      type: String,
      required: true,
      trim: true,
    },

    region: {
      type: String,
      default: "",
    },

    zipCodes: {
      type: [String],
      default: [],
    },

    description: {
      type: String,
      default: "",
    },

    assigned_partner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    status: {
      type: String,
      enum: [
        "active",
        "inactive",
        "unassigned",
      ],
      default: "unassigned",
    },

    totalLeads: {
      type: Number,
      default: 0,
    },

    totalCustomers: {
      type: Number,
      default: 0,
    },

    totalRevenue: {
      type: Number,
      default: 0,
    },
  },

  {
    timestamps: true,
  }
);

const Territory = mongoose.model(
  "Territory",
  territorySchema
);

export default Territory;
