import mongoose from "mongoose";

const attendanceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    date: {
      type: String, // YYYY-MM-DD
      // required: true,
    },

    checkInTime: {
      type: Date,
      default: null,
    },

    checkOutTime: {
      type: Date,
      default: null,
    },

    totalWorkedMinutes: {
      type: Number,
      default: 0,
    },

    isActiveSession: {
      type: Boolean,
      default: false,
    },

    //New Added

    breakStartTime: {
      type: Date,
      default: null,
},

totalBreakMinutes: {
  type: Number,
  default: 0,
},

isOnBreak: {
  type: Boolean,
  default: false,
},
//
  },
  {
    timestamps: true,
  }
);

attendanceSchema.index({ userId: 1, date: 1 }, { unique: true });

const Attendance = mongoose.model("Attendance", attendanceSchema);

export default Attendance;