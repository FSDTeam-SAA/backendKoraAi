// ──────────────────────────────────────────────────────────────────────────
// Message bridge
//
// KoraAI has TWO direct-messaging systems that grew independently:
//   • Inbox  (model: Inbox)  — conversation doc with embedded messages.
//             Used by the dashboards via /inbox.
//   • Chat   (model: Chat + Message) — separate chat + message docs.
//             Used by the mobile / chat clients via /chat + /message.
//
// A message written to one system was invisible to the other, so an owner on
// /inbox and an employee on /chat never saw each other's messages. This bridge
// mirrors each *direct* message into the other system at send time so both
// clients stay in sync. Mirrors write straight to the models (never via the
// other controller's endpoint) so there is no re-entrancy / loop.
// ──────────────────────────────────────────────────────────────────────────

import Inbox from "../model/inbox.model.js";
import Chat from "../model/chat.model.js";
import Message from "../model/message.model.js";
import { getIO } from "./socket.js";

const safeEmit = (room, event, payload) => {
  try {
    getIO().to(room).emit(event, payload);
  } catch (error) {
    console.warn(`Bridge emit failed (${event} -> ${room}):`, error.message);
  }
};

const detectMessageType = (attachments = []) => {
  if (!attachments.length) return "text";
  const types = attachments.map((item) => item.fileType || "");
  if (types.every((type) => type.startsWith("image/"))) return "image";
  if (types.every((type) => type.startsWith("audio/"))) return "audio";
  return "file";
};

/**
 * Mirror an Inbox message into the Chat + Message system.
 * Called after an /inbox send so /chat clients (e.g. the employee app) receive it.
 */
export const mirrorInboxToChat = async ({
  senderId,
  recipientId,
  content = "",
  fileUrl = "",
  fileName = "",
  fileType = "",
}) => {
  try {
    if (!senderId || !recipientId) return null;

    let chat = await Chat.findOne({
      type: "direct",
      participants: { $all: [senderId, recipientId], $size: 2 },
    });

    if (!chat) {
      const unread = new Map();
      unread.set(String(senderId), 0);
      unread.set(String(recipientId), 0);
      chat = await Chat.create({
        type: "direct",
        participants: [senderId, recipientId],
        unreadCount: unread,
      });
    }

    const attachments = fileUrl
      ? [{ public_id: "", url: fileUrl, fileName, fileType }]
      : [];
    const messageType = detectMessageType(attachments);

    const message = await Message.create({
      chatId: chat._id,
      sender: senderId,
      text: content || "",
      attachments,
      messageType,
      isReadBy: [senderId],
    });

    const unread = new Map(chat.unreadCount || {});
    unread.set(String(senderId), 0);
    unread.set(String(recipientId), (unread.get(String(recipientId)) || 0) + 1);

    chat.lastMessage = message._id;
    chat.lastMessageText = content || (attachments.length ? "Attachment sent" : "");
    chat.lastMessageAt = new Date();
    chat.unreadCount = unread;
    await chat.save();

    const populated = await Message.findById(message._id).populate(
      "sender",
      "name email profileImage"
    );

    safeEmit(`chat:${chat._id}`, "receive-message", populated);
    safeEmit(`user:${recipientId}`, "receive-message", populated);

    return { chatId: chat._id, messageId: message._id };
  } catch (error) {
    console.warn("mirrorInboxToChat failed:", error.message);
    return null;
  }
};

/**
 * Mirror a Chat message into the Inbox system.
 * Called after a /message/send so /inbox clients (e.g. the owner dashboard) receive it.
 */
export const mirrorChatToInbox = async ({
  senderId,
  recipientId,
  text = "",
  attachments = [],
}) => {
  try {
    if (!senderId || !recipientId) return null;

    let conversation = await Inbox.findOne({
      isGroup: false,
      participants: { $all: [senderId, recipientId] },
    });

    if (!conversation) {
      conversation = await Inbox.create({
        participants: [senderId, recipientId],
        isGroup: false,
        messages: [],
        lastMessageAt: new Date(),
      });
    }

    const first = attachments[0] || {};
    const lastText = text || first.fileName || (attachments.length ? "Shared an attachment" : "");

    conversation.messages.push({
      sender_id: senderId,
      content: text || "",
      fileUrl: first.url || "",
      fileName: first.fileName || "",
      fileType: first.fileType || "",
      isRead: false,
      sentAt: new Date(),
    });
    conversation.lastMessage = lastText;
    conversation.lastMessageAt = new Date();
    await conversation.save();

    const saved = conversation.messages[conversation.messages.length - 1];
    const payload = {
      conversationId: conversation._id,
      message: saved.toObject ? saved.toObject() : saved,
      lastMessage: lastText,
      lastMessageAt: conversation.lastMessageAt,
    };

    conversation.participants.forEach((participantId) => {
      safeEmit(`user:${participantId}`, "inbox:new-message", payload);
    });

    return { conversationId: conversation._id };
  } catch (error) {
    console.warn("mirrorChatToInbox failed:", error.message);
    return null;
  }
};
