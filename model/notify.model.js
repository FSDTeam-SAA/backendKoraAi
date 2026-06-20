import mongoose from "mongoose";

const notifySchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    isNotified: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

const Notify = mongoose.model(
  "Notify",
  notifySchema
);

export default Notify;