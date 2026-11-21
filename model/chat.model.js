import mongoose from "mongoose";

const chatSchema = new mongoose.Schema(
  {
    org_id: { type: mongoose.Schema.Types.ObjectId, ref: 'NvOrganization', index: true },
    location_id: String,
    sharedDesk: { type: Boolean, default: false },
    name: String,
    claimedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    type: {
      type: String,
      enum: ["direct", "group"],
      default: "direct",
    },
    participants: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
      },
    ],
    lastMessage: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Message",
      default: null,
    },
    lastMessageText: {
      type: String,
      default: "",
    },
    lastMessageAt: {
      type: Date,
      default: null,
    },
    unreadCount: {
      type: Map, 
      of: Number,
      default: {},
    },
    archivedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],
    archivedInFolders: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Folder",
      },
    ],
  },
  { timestamps: true }
);

chatSchema.index({ participants: 1 });
chatSchema.index({ lastMessageAt: -1 });

const Chat = mongoose.model("Chat", chatSchema);
export default Chat;





// // Update your chat.model.js

// const chatSchema = new mongoose.Schema(
//   {
//     type: {
//       type: String,
//       enum: ["direct", "group"],
//       default: "direct",
//     },
//     // Group-specific fields
//     name: {
//       type: String,
//       required: function() {
//         return this.type === "group";
//       },
//       trim: true,
//     },
//     groupImage: {
//       type: String,
//       default: null,
//     },
//     description: {
//       type: String,
//       default: "",
//       maxlength: 500,
//     },
//     admins: [{
//       type: mongoose.Schema.Types.ObjectId,
//       ref: "User",
//     }],
//     createdBy: {
//       type: mongoose.Schema.Types.ObjectId,
//       ref: "User",
//       required: function() {
//         return this.type === "group";
//       },
//     },
//     settings: {
//       allowMessagesFromNonAdmins: {
//         type: Boolean,
//         default: true,
//       },
//       allowAddMembers: {
//         type: Boolean,
//         default: true,
//       },
//     },
//     participants: [
//       {
//         type: mongoose.Schema.Types.ObjectId,
//         ref: "User",
//         required: true,
//       },
//     ],
//     lastMessage: {
//       type: mongoose.Schema.Types.ObjectId,
//       ref: "Message",
//       default: null,
//     },
//     lastMessageText: {
//       type: String,
//       default: "",
//     },
//     lastMessageAt: {
//       type: Date,
//       default: null,
//     },
//     unreadCount: {
//       type: Map,
//       of: Number,
//       default: {},
//     },
//     archivedBy: [
//       {
//         type: mongoose.Schema.Types.ObjectId,
//         ref: "User",
//       },
//     ],
//     archivedInFolders: [
//       {
//         type: mongoose.Schema.Types.ObjectId,
//         ref: "Folder",
//       },
//     ],
//   },
//   { timestamps: true }
// );

// // Add indexes for better performance
// chatSchema.index({ participants: 1 });
// chatSchema.index({ lastMessageAt: -1 });
// chatSchema.index({ type: 1, participants: 1 });
// chatSchema.index({ type: 1, createdBy: 1 });

// const Chat = mongoose.model("Chat", chatSchema);
// export default Chat;
