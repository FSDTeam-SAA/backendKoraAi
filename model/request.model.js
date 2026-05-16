import mongoose, { Schema } from "mongoose";

const requestSchema = new Schema(
  {
    request_id: {
      type: String,
      unique: true,
    },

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

    type: {
      type: String,
      enum: [
        "time_off",
        "break_adjustment",
        "schedule_change",
        "other",
      ],
      required: true,
    },

    status: {
      type: String,
      enum: [
        "pending",
        "approved",
        "rejected",
      ],
      default: "pending",
    },

    dateRange: {
      from: {
        type: Date,
        default: null,
      },

      to: {
        type: Date,
        default: null,
      },
    },

    durationMinutes: {
      type: Number,
      default: null,
    },

    reason: {
      type: String,
      default: "",
    },

    adminNote: {
      type: String,
      default: "",
    },
  },

  {
    timestamps: true,
  }
);


requestSchema.pre(
  "save",
  function () {

    if (!this.request_id) {

      this.request_id =
        "REQ-" +
        String(Date.now()).slice(-6);
    }
  }
);


const Request = mongoose.model(
  "Request",
  requestSchema
);

export default Request;