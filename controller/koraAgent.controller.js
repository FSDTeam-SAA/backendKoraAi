import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import AppError from "../errors/AppError.js";
import { runKoraAgent, getKoraAgentHistory, clearKoraAgentHistory } from "../utils/koraAgent/index.js";

const contextOf = (v) => (v === "support" ? "support" : "main");

// POST /kora-agent/chat  { message, context?: "main" | "support" }
// Replaces the Python service's POST /chat (token now comes from the Authorization header).
export const chat = catchAsync(async (req, res) => {
  const message = String(req.body?.message || "").trim();
  if (!message) throw new AppError(400, "Message is required");
  if (message.length > 4000) throw new AppError(400, "Message is too long (max 4000 characters)");

  const token = req.headers.authorization?.split(" ")[1];
  try {
    const out = await runKoraAgent({ user: req.user, token, message, context: contextOf(req.body?.context) });
    sendResponse(res, {
      statusCode: 200,
      success: true,
      message: "Kora replied",
      data: { reply: out.reply, role: out.role, user_id: String(req.user._id), toolsUsed: out.toolsUsed, timestamp: new Date() },
    });
  } catch (e) {
    throw new AppError(e.statusCode || 500, e.message);
  }
});

export const history = catchAsync(async (req, res) => {
  const messages = await getKoraAgentHistory(req.user._id, contextOf(req.query.context));
  sendResponse(res, { statusCode: 200, success: true, message: "Conversation history", data: { messages } });
});

export const clearHistory = catchAsync(async (req, res) => {
  const cleared = await clearKoraAgentHistory(req.user._id, req.query.context && contextOf(req.query.context));
  sendResponse(res, { statusCode: 200, success: true, message: "Conversation cleared", data: { cleared } });
});

export const health = (_req, res) =>
  sendResponse(res, {
    statusCode: 200,
    success: true,
    message: "Kora agent is running",
    data: { configured: Boolean(process.env.OPENAI_API_KEY), model: process.env.KORA_AGENT_MODEL || "gpt-4o" },
  });
