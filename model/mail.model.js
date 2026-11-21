import mongoose from "mongoose";

const mailAttachmentSchema = new mongoose.Schema(
  {
    public_id: { type: String, default: "" },
    url: { type: String, default: "" },
    fileName: { type: String, default: "" },
    fileType: { type: String, default: "" },
  },
  { _id: false }
);

const mailSchema = new mongoose.Schema(
  {
    operationId: String,
    org_id: { type: mongoose.Schema.Types.ObjectId, ref: 'NvOrganization', index: true },
    location_id: String,
    sharedDesk: { type: Boolean, default: false },
    from: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    to: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        index: true,
      },
    ],

    toEmails: [
      {
        type: String,
        trim: true,
        lowercase: true,
      },
    ],

    subject: {
      type: String,
      trim: true,
      default: "",
    },

    body: {
      type: String,
      default: "",
    },

    attachments: {
      type: [mailAttachmentSchema],
      default: [],
    },

    isDraft: {
      type: Boolean,
      default: false,
      index: true,
    },

    emailDelivery: {
      status: {
        type: String,
        enum: ["pending", "sent", "failed"],
        default: "pending",
      },
      error: {
        type: String,
        default: "",
      },
      sentAt: {
        type: Date,
        default: null,
      },
    },

    isStarredBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    isReadBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    deletedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    archivedBy: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    snoozedBy: [{ user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, until: Date }],
    labels: [{ user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, name: { type: String, enum: ['Customers', 'Team', 'Finance', 'Marketing'] } }],
  },
  { timestamps: true }
);

mailSchema.index({ from: 1, isDraft: 1, updatedAt: -1 });
mailSchema.index({ to: 1, isDraft: 1, createdAt: -1 });
mailSchema.index({ toEmails: 1 });
mailSchema.index({ "emailDelivery.status": 1 });
mailSchema.index({ isStarredBy: 1 });
mailSchema.index({ isReadBy: 1 });
mailSchema.index({ deletedBy: 1 });

mailSchema.index({ org_id: 1, operationId: 1 }, { unique: true, partialFilterExpression: { operationId: { $type: 'string' } } });

const Mail = mongoose.model("Mail", mailSchema);

export default Mail;
