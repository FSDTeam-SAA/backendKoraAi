import mongoose, { Schema } from "mongoose";

const koraGoSchema = new Schema(
  {
    owner_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    old_employee_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },

    status: {
      type: String,
      enum: [
        "active",
        "invited",
        "disabled",
      ],
      default: "invited",
    },

    role: {
      type: String,
      default: "Barber",
    },

    inviteToken: {
      type: String,
      default: null,
    },

    inviteTokenExpiry: {
      type: Date,
      default: null,
    },

    lastActive: {
      type: Date,
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

const KoraGo = mongoose.model(
  "KoraGo",
  koraGoSchema
);

export default KoraGo;