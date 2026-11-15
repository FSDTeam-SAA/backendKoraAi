import mongoose, { Schema } from "mongoose";

const appointmentSchema = new Schema(
  {
    org_id: { type: Schema.Types.ObjectId, ref: 'NvOrganization', index: true },
    service_id: { type: Schema.Types.ObjectId, ref: 'Service' },
    serviceVersion: Number,
    serviceSnapshot: Schema.Types.Mixed,
    startsAt: Date,
    endsAt: Date,
    timezone: String,
    bookingAttempt_id: { type: Schema.Types.ObjectId, ref: 'NvBookingAttempt' },
    history: [{ action: String, actor: String, at: Date, before: Schema.Types.Mixed, after: Schema.Types.Mixed }],
    client: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    customer: {
      type: Schema.Types.ObjectId,
      ref: "Customer",
      default: null,
      index: true,
    },

    employee: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Employee is required"],
      index: true,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Creator is required"],
    },

    appointmentDate: {
      type: Date,
      required: [true, "Appointment date is required"],
      index: true,
    },

    startTime: {
      type: String,
      required: [true, "Start time is required"],
      trim: true,
    },

    endTime: {
      type: String,
      required: [true, "End time is required"],
      trim: true,
    },

    status: {
      type: String,
      enum: [
        "upcoming",
        "started",
        "ongoing",
        "completed",
        "cancelled",
        "rescheduled",
        "no_show",
      ],
      default: "upcoming",
      index: true,
    },

    bookingNotes: {
      type: String,
      default: "",
      trim: true,
    },

    title: {
      type: String,
      default: "",
      trim: true,
    },

    service: {
      type: String,
      default: "",
      trim: true,
    },

    location: {
      type: String,
      default: "",
      trim: true,
    },

    color: {
      type: String,
      default: "#2563eb",
      trim: true,
    },

    internalNotes: {
      type: String,
      default: "",
      trim: true,
    },

    aiSummary: {
      type: String,
      default: "",
      trim: true,
    },

    startedAt: {
      type: Date,
      default: null,
    },

    ongoingAt: {
      type: Date,
      default: null,
    },

    completedAt: {
      type: Date,
      default: null,
    },

    cancelledAt: {
      type: Date,
      default: null,
    },

    cancelledBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    rescheduledFromDate: {
      type: Date,
      default: null,
    },

    rescheduledFromStartTime: {
      type: String,
      default: "",
    },

    rescheduledFromEndTime: {
      type: String,
      default: "",
    },
  },
  {
    timestamps: true,
  }
);

appointmentSchema.index(
  { employee: 1, appointmentDate: 1, startTime: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: ["upcoming", "started", "ongoing", "rescheduled"] },
    },
  }
);

appointmentSchema.index({ client: 1, appointmentDate: 1 });

const Appointment = mongoose.model("Appointment", appointmentSchema);

export default Appointment;
