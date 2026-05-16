import mongoose, { Schema } from "mongoose";

const appointmentSchema = new Schema(
  {
    owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    customer_id: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      required: true,
    },

    employees_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    services: [
      {
        name: {
          type: String,
          required: true,
        },

        duration: {
          type: Number,
          default: 30,
        },

        price: {
          type: Number,
          default: 0,
        },
      },
    ],

    date_time: {
      type: Date,
      required: true,
    },

    duration: {
      type: Number,
      default: 30,
    },

    status: {
      type: String,
      enum: [
        "pending",
        "confirmed",
        "in_progress",
        "completed",
        "cancelled",
        "no_show",
      ],
      default: "pending",
    },

    totalPrice: {
      type: Number,
      default: 0,
    },

    notes: {
      type: String,
      default: "",
    },

    reminderSent: {
      email: {
        type: Boolean,
        default: false,
      },

      sms: {
        type: Boolean,
        default: false,
      },
    },
  },

  {
    timestamps: true,
  }
);

const Appointment = mongoose.model(
  "Appointment",
  appointmentSchema
);

export default Appointment;