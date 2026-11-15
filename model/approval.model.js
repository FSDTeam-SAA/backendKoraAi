import mongoose, { Schema } from "mongoose";

const approvalSchema = new Schema(
  {
    approval_id: {
      type: String,
      unique: true,
    },

    type: {
      type: String,
      enum: [
        "plan_change",
        "account_action",
        "billing_refund",
        "access_request",
        "data_request",
        "trial_extension",
        "other",
      ],
      default: "other",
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

    priority: {
      type: String,
      enum: [
        "low",
        "medium",
        "high",
      ],
      default: "medium",
    },

    requester_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    approved_by_admin_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    description: {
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


approvalSchema.pre(
  "save",
  function () {

    if (!this.approval_id) {

      this.approval_id =
        "APR-" +
        String(Date.now()).slice(-6);
    }
  }
);


const Approval = mongoose.model(
  "Approval",
  approvalSchema
);

export default Approval;