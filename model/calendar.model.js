import mongoose, { Schema } from "mongoose";

const calendarSchema = new Schema(
  {
    user_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    user_role: {
      type: String,
      enum: [
        "admin",
        "sale_partner",
        "business_owner",
        "employee",
      ],
    },

    title: {
      type: String,
      required: true,
      trim: true,
    },

    start_time: {
      type: Date,
      required: true,
    },

    end_time: {
      type: Date,
      required: true,
    },

    color: {
      type: String,
      default: "#4f46e5",
    },

    allDay: {
      type: Boolean,
      default: false,
    },

    notes: {
      type: String,
      default: "",
    },

    related_appointment_id: {
      type: Schema.Types.ObjectId,
      ref: "Appointment",
      default: null,
    },

    related_owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    related_employee_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    googleEventId: {
      type: String,
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

const Calendar = mongoose.model(
  "Calendar",
  calendarSchema
);

export default Calendar;