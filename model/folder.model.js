import mongoose from "mongoose";

const folderSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    chats: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: "Chat",
      default: [],
    },

    // optional future features
    // color: {
    //   type: String,
    //   default: "#1E293B",
    // },

    // isDeleted: {
    //   type: Boolean,
    //   default: false,
    // },
  },
  { timestamps: true }
);

// prevent duplicate folder name per user
folderSchema.index({ name: 1, createdBy: 1 }, { unique: true });

const Folder = mongoose.model("Folder", folderSchema);
export default Folder;