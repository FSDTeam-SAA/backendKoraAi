import mongoose, { Schema } from "mongoose";

const replySchema = new Schema(
  {
    sender_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    message: {
      type: String,
      required: true,
    },

    isInternal: {
      type: Boolean,
      default: false,
    },
  },

  {
    timestamps: true,
  }
);


const supportTicketSchema = new Schema(
  {
    ticket_id: {
      type: String,
      unique: true,
    },

    subject: {
      type: String,
      required: true,
    },

    type: {
      type: String,
      enum: [
        "technical_issue",
        "account_access",
        "billing",
        "data_reports",
        "integration",
        "other",
      ],
      default: "other",
    },

    status: {
      type: String,
      enum: [
        "open",
        "in_progress",
        "pending_approval",
        "resolved",
        "closed",
      ],
      default: "open",
    },

    priority: {
      type: String,
      enum: [
        "low",
        "medium",
        "high",
        "urgent",
      ],
      default: "medium",
    },

    created_by_partner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    created_by_employee_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    assigned_to_admin_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    assigned_to_owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },

    replies: [replySchema],
  },

  {
    timestamps: true,
  }
);


supportTicketSchema.pre(
  "save",
  function () {

    if (!this.ticket_id) {

      this.ticket_id =
        "SUP-" +
        String(Date.now()).slice(-6);
    }
  }
);


const SupportTicket = mongoose.model(
  "SupportTicket",
  supportTicketSchema
);

export default SupportTicket;