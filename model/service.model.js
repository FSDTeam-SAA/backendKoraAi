import mongoose, { Schema } from "mongoose";

const serviceSchema = new Schema(
  {
    org_id: { type: Schema.Types.ObjectId, ref: 'NvOrganization', index: true },
    locationIds: [String],
    staffIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    published: { type: Boolean, default: false },
    bufferBefore: { type: Number, default: 0, min: 0 },
    bufferAfter: { type: Number, default: 0, min: 0 },
    depositAmount: { type: Number, default: 0, min: 0 },
    bookingRequiresApproval: { type: Boolean, default: false },
    archivedAt: Date,
    name: {
      type: String,
      required: [true, "Service name is required"],
      trim: true,
    },

    description: {
      type: String,
      default: "",
      trim: true,
    },

    duration: {
      type: Number,
      default: 60,
      min: [1, "Duration must be at least 1 minute"],
    },

    price: {
      type: Number,
      default: 0,
      min: [0, "Price cannot be negative"],
    },

    isActive: {
      type: Boolean,
      default: true,
    },

    owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Owner is required"],
      index: true,
    },
  },
  { timestamps: true }
);

serviceSchema.index({ owner_id: 1, name: 1 });

const Service = mongoose.model("Service", serviceSchema);

export default Service;
