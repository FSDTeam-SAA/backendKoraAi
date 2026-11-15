import mongoose from "mongoose";

const leaveBalanceSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      unique: true,
    },

    casualLeave: {
      total: { type: Number, default: 10 },
      used: { type: Number, default: 0 },
    },

    sickLeave: {
      total: { type: Number, default: 10 },
      used: { type: Number, default: 0 },
    },

    annualVacation: {
      total: { type: Number, default: 10 },
      used: { type: Number, default: 0 },
    },
  },
  { timestamps: true },
);

const LeaveBalance = mongoose.model("LeaveBalance", leaveBalanceSchema);

export default LeaveBalance;