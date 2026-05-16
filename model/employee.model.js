import mongoose, { Schema } from "mongoose";

const employeeSchema = new Schema(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    position: {
      type: String,
      default: "Barber",
    },

    status: {
      type: String,
      enum: [
        "working",
        "on_break",
        "on_leave",
        "off",
      ],
      default: "off",
    },

    workingHours: {
      start: {
        type: String,
        default: "09:00",
      },

      end: {
        type: String,
        default: "18:00",
      },
    },

    daysOff: {
      type: [String],
      default: ["sunday"],
    },

    totalAppointments: {
      type: Number,
      default: 0,
    },

    totalRevenue: {
      type: Number,
      default: 0,
    },

    avgRating: {
      type: Number,
      default: 0,
    },

    noShows: {
      type: Number,
      default: 0,
    },

    utilizationRate: {
      type: Number,
      default: 0,
    },

    koraGoAccess: {
      type: Boolean,
      default: false,
    },

    last_working_date: {
      type: Date,
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

const Employee = mongoose.model(
  "Employee",
  employeeSchema
);

export default Employee;