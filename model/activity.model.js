import mongoose, { Schema } from "mongoose";

const activitySchema = new Schema(
  {
    user_id: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
      index: true,
    },

    action: {
      type: String,
      required: true,
      trim: true,
    },

    description: {
      type: String,
      default: "",
      trim: true,
    },

    type: {
      type: String,
      default: "system_event",
      trim: true,
      index: true,
    },

    entity: {
      entityType: {
        type: String,
        default: "",
        trim: true,
      },
      entityId: {
        type: Schema.Types.ObjectId,
        default: null,
      },
      entityName: {
        type: String,
        default: "",
        trim: true,
      },
    },

    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },

    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: true,
  }
);

activitySchema.index({ type: 1, timestamp: -1 });
activitySchema.index({ "entity.entityType": 1, "entity.entityId": 1, timestamp: -1 });

const Activity =
  mongoose.models.Activity || mongoose.model("Activity", activitySchema);

export default Activity;
