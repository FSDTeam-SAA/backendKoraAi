import mongoose from "mongoose";

// Persistent chat history for the Kora tool agent (replaces the Python
// service's in-memory `sessions` dict, which was lost on every restart).
const messageSchema = new mongoose.Schema(
  {
    role: { type: String, enum: ["user", "assistant"], required: true },
    content: { type: String, default: "" },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const koraAgentConversationSchema = new mongoose.Schema(
  {
    user_id: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    context: { type: String, enum: ["main", "support"], default: "main" },
    messages: { type: [messageSchema], default: [] },
  },
  { timestamps: true }
);

koraAgentConversationSchema.index({ user_id: 1, context: 1 }, { unique: true });
// Same 24h idle expiry the Python service used for sessions.
koraAgentConversationSchema.index({ updatedAt: 1 }, { expireAfterSeconds: 86400 });

export default mongoose.models.KoraAgentConversation ||
  mongoose.model("KoraAgentConversation", koraAgentConversationSchema);
