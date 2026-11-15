// mongoose এবং Schema import করা হচ্ছে
import mongoose, { Schema } from "mongoose";

const workflowSchema = new Schema(

  {
    workflow_id: {
      type: String,
      unique: true, 
    },

    name: {
      type: String,
      required: true,
    },

    category: {
      type: String,

      enum: [
        "important",
        "customers",
        "sales",
        "security",
        "partner_management",
        "customer_management",
        "sales_control",
        "territory_control",
        "system_operations",
        "support_actions",
      ],

      required: true,
    },

    admin_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    workflow_type: {
      type: String,
      default: "",
      trim: true,
    },

    created_by: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    assigned_to: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    priority: {
      type: String,
      enum: ["urgent", "high", "medium", "low"],
      default: "medium",
    },

    status: {
      type: String,

      enum: [
        "open",
        "pending",
        "in_progress",
        "waiting",
        "completed",
        "cancelled",
        "failed",
      ],

      default: "open",
    },

    executedAt: {
      type: Date,
      default: null,
    },

    executedBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    payload: {
      type: Schema.Types.Mixed,
      default: {},
    },

    steps: {
      type: [
        {
          step_number: Number,
          step_name: String,
          completed: { type: Boolean, default: false },
        },
      ],
      default: [],
    },

    activities: {
      type: [
        {
          action: String,
          timestamp: { type: Date, default: Date.now },
        },
      ],
      default: [],
    },

    result: {
      type: Schema.Types.Mixed,
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

workflowSchema.pre("save", function () {

  if (!this.workflow_id) {

    this.workflow_id =
      "WF-" + String(Date.now()).slice(-6);
  }
});

const Workflow = mongoose.model(
  "Workflow",
  workflowSchema
);

export default Workflow;
