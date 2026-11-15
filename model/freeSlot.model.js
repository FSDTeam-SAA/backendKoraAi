import mongoose, { Schema } from "mongoose";

const freeSlotSchema = new Schema(
  {
    employees_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    slot_date: {
      type: Date,
      required: true,
    },

    start_time: {
      type: String,
      required: true,
    },

    end_time: {
      type: String,
      required: true,
    },

    isBooked: {
      type: Boolean,
      default: false,
    },
  },

  {
    timestamps: true,
  }
);

const FreeSlot = mongoose.model(
  "FreeSlot",
  freeSlotSchema
);

export default FreeSlot;