import mongoose from "mongoose";

const taskSchema = new mongoose.Schema(
  {
    owner_id: {type:mongoose.Schema.Types.ObjectId,ref:'User',index:true},
    org_id: {type:mongoose.Schema.Types.ObjectId,ref:'NvOrganization',index:true},
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    title: {
      type: String,
      required: true,
    },

    description: String,

    priority: {
      type: String,
      enum: ["low", "medium", "high"],
      default: "medium",
    },

    dueDate: Date,

    status: {
      type: String,
      enum: ["pending", "in_progress", "completed"],
      default: "pending",
    },

    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
    },
  },
  {
    timestamps: true,
  }
);

export default mongoose.model("Task", taskSchema);
