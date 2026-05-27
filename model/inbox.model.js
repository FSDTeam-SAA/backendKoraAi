import mongoose, { Schema } from "mongoose";

const messageSchema = new Schema(

  {
   
    sender_id: {
      type: Schema.Types.ObjectId, 
      ref: "User",                 
      required: true,              
    },

    content: {
      type: String,
      default: "", 
    },

    fileUrl: {
      type: String,
      default: "",
    },

    fileName: {
      type: String,
      default: "",
    },

    fileType: {
      type: String,
      default: "",
    },

    isRead: {
      type: Boolean,
      default: false,
    },

    readAt: {
      type: Date,
      default: null,
    },

    sentAt: {
      type: Date,
      default: Date.now,
    },

    isSystemMessage: {
      type: Boolean,
      default: false,
    },

    isEdited: {
      type: Boolean,
      default: false,
    },

    editedAt: {
      type: Date,
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

const inboxSchema = new Schema(

  {
    participants: [
      {
        type: Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    isGroup: {
      type: Boolean,
      default: false,
    },

    groupName: {
      type: String,
      default: "",
    },

    messages: [messageSchema],

    lastMessage: {
      type: String,
      default: "",
    },

    lastMessageAt: {
      type: Date,
      default: null,
    },

    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "User",
      default: null,
    },
  },

  {
    timestamps: true,
  }
);

const Inbox = mongoose.model("Inbox", inboxSchema);

export default Inbox;
