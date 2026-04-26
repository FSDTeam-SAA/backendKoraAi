import mongoose from "mongoose";
import httpStatus from "http-status";
import Chat from "../model/chat.model.js";
import Message from "../model/message.model.js";
import Notification from "../model/notification.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import { getIO } from "../utils/socket.js";
import {
  createNotifications,
  emitNotificationUnreadCount,
} from "../utils/notification.service.js";

const detectMessageType = (attachments = []) => {
  if (!attachments.length) {
    return "text";
  }

  const fileTypes = attachments.map((item) => item.fileType || "");

  const allImages = fileTypes.every((type) => type.startsWith("image/"));
  if (allImages) return "image";

  const allAudio = fileTypes.every((type) => type.startsWith("audio/"));
  if (allAudio) return "audio";

  return "file";
};

const ensureValidObjectId = (id, fieldName = "id") => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
};

const ensureChatParticipant = async (chatId, userId) => {
  const chat = await Chat.findById(chatId);

  if (!chat) {
    throw new AppError(httpStatus.NOT_FOUND, "Chat not found");
  }

  const isParticipant = chat.participants.some(
    (participant) => participant.toString() === userId.toString()
  );

  if (!isParticipant) {
    throw new AppError(httpStatus.FORBIDDEN, "Unauthorized access to chat");
  }

  return chat;
};

const buildLastMessageText = (message) => {
  if (message?.isDeletedForEveryone) {
    return "Message deleted";
  }

  if (message?.text?.trim()) {
    return message.text.trim();
  }

  if (message?.attachments?.length) {
    if (message.messageType === "image") return "Photo sent";
    if (message.messageType === "audio") return "Audio sent";
    return "Attachment sent";
  }

  return "";
};

const buildMessageNotificationBody = ({ text = "", attachments = [], messageType }) => {
  const trimmedText = text?.trim();

  if (trimmedText) {
    return trimmedText.length > 120
      ? `${trimmedText.slice(0, 117)}...`
      : trimmedText;
  }

  if (attachments.length) {
    if (messageType === "image") return "Sent a photo";
    if (messageType === "audio") return "Sent an audio message";
    return "Sent an attachment";
  }

  return "Sent you a message";
};

export const sendMessage = catchAsync(async (req, res) => {
  const { chatId, text, replyTo } = req.body;

  if (!chatId) {
    throw new AppError(httpStatus.BAD_REQUEST, "chatId is required");
  }

  ensureValidObjectId(chatId, "chat id");

  const chat = await ensureChatParticipant(chatId, req.user._id);

  if (replyTo) {
    ensureValidObjectId(replyTo, "reply message id");

    const repliedMessage = await Message.findOne({
      _id: replyTo,
      chatId,
      isDeletedForEveryone: false,
    });

    if (!repliedMessage) {
      throw new AppError(httpStatus.NOT_FOUND, "Reply message not found");
    }
  }

  const attachments = [];

  if (req.files?.length) {
    for (const file of req.files) {
      const uploaded = await uploadOnCloudinary(file.buffer);

      attachments.push({
        public_id: uploaded.public_id,
        url: uploaded.secure_url,
        fileName: file.originalname,
        fileType: file.mimetype,
      });
    }
  }

  const trimmedText = text?.trim() || "";

  if (!trimmedText && attachments.length === 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Message text or attachment is required"
    );
  }

  const messageType = detectMessageType(attachments);

  const message = await Message.create({
    chatId,
    sender: req.user._id,
    text: trimmedText,
    attachments,
    messageType,
    replyTo: replyTo || null,
    isReadBy: [req.user._id],
  });

  const unreadCount = new Map(chat.unreadCount || {});

  chat.participants.forEach((participant) => {
    const participantId = participant.toString();

    if (participantId === req.user._id.toString()) {
      unreadCount.set(participantId, 0);
    } else {
      unreadCount.set(participantId, (unreadCount.get(participantId) || 0) + 1);
    }
  });

  chat.lastMessage = message._id;
  chat.lastMessageText = buildLastMessageText(message);
  chat.lastMessageAt = new Date();
  chat.unreadCount = unreadCount;

  await chat.save();

  const populatedMessage = await Message.findById(message._id)
    .populate("sender", "name email profileImage")
    .populate({
      path: "replyTo",
      populate: {
        path: "sender",
        select: "name email profileImage",
      },
    });

  const io = getIO();
  console.log("Emitting message to chat:", chatId);
  io.to(`chat:${chatId}`).emit("receive-message", populatedMessage);

  const recipientIds = chat.participants
    .map((participant) => participant.toString())
    .filter((participantId) => participantId !== req.user._id.toString());

  await createNotifications({
    recipients: recipientIds,
    sender: req.user._id,
    type: "message",
    title: `New message from ${req.user.name}`,
    body: buildMessageNotificationBody({
      text: trimmedText,
      attachments,
      messageType,
    }),
    link: `/chat/${chatId}`,
    reference: message._id,
    referenceModel: "Message",
    metadata: {
      chatId: chatId.toString(),
      messageType,
    },
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Message sent successfully",
    data: populatedMessage,
  });
});



export const markMessagesAsRead = catchAsync(async (req, res) => {
  const { chatId } = req.params;

  ensureValidObjectId(chatId, "chat id");

  const chat = await ensureChatParticipant(chatId, req.user._id);

  await Message.updateMany(
    {
      chatId,
      sender: { $ne: req.user._id },
      isReadBy: { $ne: req.user._id },
      deletedFor: { $ne: req.user._id },
      isDeletedForEveryone: false,
    },
    {
      $addToSet: { isReadBy: req.user._id },
    }
  );

  const unreadCount = new Map(chat.unreadCount || {});
  unreadCount.set(req.user._id.toString(), 0);

  chat.unreadCount = unreadCount;
  await chat.save();

  await Notification.updateMany(
    {
      recipient: req.user._id,
      type: "message",
      isRead: false,
      "metadata.chatId": chatId.toString(),
    },
    {
      $set: {
        isRead: true,
        readAt: new Date(),
      },
    }
  );

  const io = getIO();
  io.to(`chat:${chatId}`).emit("messages-read", {
    chatId,
    userId: req.user._id,
  });

  await emitNotificationUnreadCount(req.user._id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Messages marked as read",
  });
});

export const editMessage = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { text } = req.body;

  ensureValidObjectId(id, "message id");

  const message = await Message.findById(id);

  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, "Message not found");
  }

  await ensureChatParticipant(message.chatId, req.user._id);

  if (message.sender.toString() !== req.user._id.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "You can edit only your own message");
  }

  if (message.isDeletedForEveryone) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Deleted message cannot be edited"
    );
  }

  const trimmedText = text?.trim();

  if (!trimmedText) {
    throw new AppError(httpStatus.BAD_REQUEST, "Updated text is required");
  }

  message.text = trimmedText;
  message.isEdited = true;
  message.editedAt = new Date();

  if (!message.attachments?.length) {
    message.messageType = "text";
  }

  await message.save();

  const chat = await Chat.findById(message.chatId);

  if (chat?.lastMessage?.toString() === message._id.toString()) {
    chat.lastMessageText = buildLastMessageText(message);
    await chat.save();
  }

  const updatedMessage = await Message.findById(message._id)
    .populate("sender", "name email profileImage")
    .populate({
      path: "replyTo",
      populate: {
        path: "sender",
        select: "name email profileImage",
      },
    });

  const io = getIO();
  io.to(`chat:${message.chatId}`).emit("message-edited", updatedMessage);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Message edited successfully",
    data: updatedMessage,
  });
});

export const deleteMessageForMe = catchAsync(async (req, res) => {
  const { id } = req.params;

  ensureValidObjectId(id, "message id");

  const message = await Message.findById(id);

  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, "Message not found");
  }

  await ensureChatParticipant(message.chatId, req.user._id);

  const alreadyDeletedForMe = message.deletedFor.some(
    (userId) => userId.toString() === req.user._id.toString()
  );

  if (alreadyDeletedForMe) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Message already deleted for you"
    );
  }

  message.deletedFor.push(req.user._id);
  await message.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Message deleted for you successfully",
  });
});

export const deleteMessageForEveryone = catchAsync(async (req, res) => {
  const { id } = req.params;

  ensureValidObjectId(id, "message id");

  const message = await Message.findById(id);

  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, "Message not found");
  }

  if (message.sender.toString() !== req.user._id.toString()) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You can delete only your own message for everyone"
    );
  }

  await ensureChatParticipant(message.chatId, req.user._id);

  if (message.isDeletedForEveryone) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Message already deleted for everyone"
    );
  }

  message.text = "";
  message.attachments = [];
  message.replyTo = null;
  message.isDeletedForEveryone = true;
  message.deletedAt = new Date();

  await message.save();

  const chat = await Chat.findById(message.chatId);

  if (chat?.lastMessage?.toString() === message._id.toString()) {
    chat.lastMessageText = "Message deleted";
    await chat.save();
  }

  const io = getIO();
  io.to(`chat:${message.chatId}`).emit("message-deleted", {
    messageId: message._id,
    chatId: message.chatId,
    isDeletedForEveryone: true,
    deletedAt: message.deletedAt,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Message deleted for everyone successfully",
  });
});


// export const getMessagesByChat = catchAsync(async (req, res) => {
//   const { chatId } = req.params;

//   ensureValidObjectId(chatId, "chat id");

//   await ensureChatParticipant(chatId, req.user._id);

//   const messages = await Message.find({
//     chatId,
//     deletedFor: { $ne: req.user._id },
//   })
//     .populate("sender", "name email profileImage")
//     .populate({
//       path: "replyTo",
//       populate: {
//         path: "sender",
//         select: "name email profileImage",
//       },
//     })
//     .sort({ createdAt: 1 });

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Messages retrieved successfully",
//     data: messages,
//   });
// });