import mongoose from "mongoose";
import httpStatus from "http-status";
import Chat from "../model/chat.model.js";
import User from "../model/user.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { getIO } from "../utils/socket.js";
import Message from "../model/message.model.js";
import { isBusinessMember, sameBusiness } from "../utils/businessScope.js";

const ensureValidObjectId = (id, fieldName = "id") => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
};

const formatDirectChat = (chat, currentUserId) => {
  const otherParticipant =
    chat.participants?.find(
      (participant) => participant._id.toString() !== currentUserId.toString()
    ) || null;

  const unreadCountForMe =
    chat.unreadCount?.get?.(currentUserId.toString()) ||
    chat.unreadCount?.[currentUserId.toString()] ||
    0;

  const isArchivedForMe = chat.archivedBy?.some(
    (userId) => userId.toString() === currentUserId.toString()
  );

  return {
    ...chat.toObject(),
    otherParticipant,
    unreadCountForMe,
    isArchivedForMe,
  };
};


export const openConversation = catchAsync(async (req, res) => {
  const { userId, chatId } = req.body || {};

  let chat = null;

  // =========================
  // CASE 1: chatId provided
  // =========================
  if (chatId) {
    ensureValidObjectId(chatId, "chat id");

    chat = await Chat.findOne({
      _id: chatId,
      participants: req.user._id,
      type: "direct",
    })
      .populate("participants", "name email profileImage")
      .populate({
        path: "lastMessage",
        populate: {
          path: "sender",
          select: "name email profileImage",
        },
      });

    if (!chat) {
      throw new AppError(httpStatus.NOT_FOUND, "Chat not found");
    }
  }

  // =========================
  // CASE 2: userId provided
  // =========================
  else if (userId) {
    ensureValidObjectId(userId, "user id");

    if (req.user._id.toString() === userId) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "You cannot chat with yourself"
      );
    }

    const receiver = await User.findById(userId);

    if (!receiver) {
      throw new AppError(httpStatus.NOT_FOUND, "User not found");
    }

    // Owners and employees may only start chats inside their own business.
    if ((isBusinessMember(req.user) || isBusinessMember(receiver)) && !sameBusiness(req.user, receiver)) {
      throw new AppError(httpStatus.NOT_FOUND, "User not found");
    }

    chat = await Chat.findOne({
      type: "direct",
      participants: { $all: [req.user._id, userId], $size: 2 },
    })
      .populate("participants", "name email profileImage")
      .populate({
        path: "lastMessage",
        populate: {
          path: "sender",
          select: "name email profileImage",
        },
      });

    if (!chat) {
      const unreadMap = new Map();
      unreadMap.set(req.user._id.toString(), 0);
      unreadMap.set(userId.toString(), 0);

      chat = await Chat.create({
        type: "direct",
        participants: [req.user._id, userId],
        unreadCount: unreadMap,
      });

      chat = await Chat.findById(chat._id)
        .populate("participants", "name email profileImage")
        .populate({
          path: "lastMessage",
          populate: {
            path: "sender",
            select: "name email profileImage",
          },
        });
    }
  } else {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Either userId or chatId is required"
    );
  }

  const messages = await Message.find({
    chatId: chat._id,
    deletedFor: { $ne: req.user._id },
  })
    .populate("sender", "name email profileImage")
    .populate({
      path: "replyTo",
      populate: {
        path: "sender",
        select: "name email profileImage",
      },
    })
    .sort({ createdAt: 1 });

  const formattedChat = formatDirectChat(chat, req.user._id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Conversation opened successfully",
    data: {
      chat: formattedChat,
      messages,
    },
  });
});


export const getMyChats = catchAsync(async (req, res) => {
  const { searchTerm = "" } = req.query;
  const trimmedSearch = searchTerm.trim().toLowerCase();

  const chats = await Chat.find({
    participants: req.user._id,
    archivedBy: { $ne: req.user._id },
  })
    .populate("participants", "name email profileImage")
    .populate({
      path: "lastMessage",
      populate: {
        path: "sender",
        select: "name email profileImage",
      },
    })
    .sort({ lastMessageAt: -1, updatedAt: -1 });

  const filteredChats = trimmedSearch
    ? chats.filter((chat) => {
        const otherParticipant = chat.participants?.find(
          (participant) =>
            participant._id.toString() !== req.user._id.toString()
        );

        if (!otherParticipant) return false;

        return (
          otherParticipant.name?.toLowerCase().includes(trimmedSearch) ||
          otherParticipant.email?.toLowerCase().includes(trimmedSearch)
        );
      })
    : chats;

  const formattedChats = filteredChats.map((chat) =>
    formatDirectChat(chat, req.user._id)
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: trimmedSearch
      ? "Chats searched successfully"
      : "Chats retrieved successfully",
    data: formattedChats,
  });
});



// export const toggleArchiveChat = catchAsync(async (req, res) => {
//   const { id } = req.params;

//   ensureValidObjectId(id, "chat id");

//   const chat = await Chat.findOne({
//     _id: id,
//     participants: req.user._id,
//   });

//   if (!chat) {
//     throw new AppError(httpStatus.NOT_FOUND, "Chat not found");
//   }

//   const isArchived = chat.archivedBy.some(
//     (userId) => userId.toString() === req.user._id.toString()
//   );

//   let eventName = "";
//   let message = "";

//   if (isArchived) {
//     chat.archivedBy = chat.archivedBy.filter(
//       (userId) => userId.toString() !== req.user._id.toString()
//     );
//     eventName = "chat-unarchived";
//     message = "Chat unarchived successfully";
//   } else {
//     chat.archivedBy.push(req.user._id);
//     eventName = "chat-archived";
//     message = "Chat archived successfully";
//   }

//   await chat.save();

//   const io = getIO();
//   io.to(`user:${req.user._id}`).emit(eventName, {
//     chatId: chat._id,
//     userId: req.user._id,
//   });

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message,
//     data: {
//       chatId: chat._id,
//       isArchivedForMe: !isArchived,
//     },
//   });
// });

// export const getDirectChat = catchAsync(async (req, res) => {
//   const { id } = req.params;
//   const { userId } = req.body || {};

//   let chat = null;

//   if (id) {
//     ensureValidObjectId(id, "chat id");

//     chat = await Chat.findOne({
//       _id: id,
//       participants: req.user._id,
//       type: "direct",
//     })
//       .populate("participants", "name email profileImage")
//       .populate({
//         path: "lastMessage",
//         populate: {
//           path: "sender",
//           select: "name email profileImage",
//         },
//       });

//     if (!chat) {
//       throw new AppError(httpStatus.NOT_FOUND, "Chat not found");
//     }

//     const formattedChat = formatDirectChat(chat, req.user._id);

//     return sendResponse(res, {
//       statusCode: httpStatus.OK,
//       success: true,
//       message: "Chat retrieved successfully",
//       data: formattedChat,
//     });
//   }

//   if (!userId) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       "Either chat id or receiver userId is required"
//     );
//   }

//   ensureValidObjectId(userId, "user id");

//   if (req.user._id.toString() === userId) {
//     throw new AppError(httpStatus.BAD_REQUEST, "You cannot chat with yourself");
//   }

//   const receiver = await User.findById(userId);
//   if (!receiver) {
//     throw new AppError(httpStatus.NOT_FOUND, "User not found");
//   }

//   chat = await Chat.findOne({
//     type: "direct",
//     participants: { $all: [req.user._id, userId], $size: 2 },
//   })
//     .populate("participants", "name email profileImage")
//     .populate({
//       path: "lastMessage",
//       populate: {
//         path: "sender",
//         select: "name email profileImage",
//       },
//     });

//   if (!chat) {
//     const unreadMap = new Map();
//     unreadMap.set(req.user._id.toString(), 0);
//     unreadMap.set(userId.toString(), 0);

//     chat = await Chat.create({
//       type: "direct",
//       participants: [req.user._id, userId],
//       unreadCount: unreadMap,
//     });

//     chat = await Chat.findById(chat._id)
//       .populate("participants", "name email profileImage")
//       .populate({
//         path: "lastMessage",
//         populate: {
//           path: "sender",
//           select: "name email profileImage",
//         },
//       });
//   }

//   const formattedChat = formatDirectChat(chat, req.user._id);

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Chat fetched successfully",
//     data: formattedChat,
//   });
// });



export const getRecentConversations = catchAsync(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 10, 50);

  const chats = await Chat.find({
    participants: req.user._id,
    archivedBy: { $ne: req.user._id },
    lastMessageAt: { $ne: null }, // only chats that actually have a message
  })
    .populate("participants", "name email profileImage")
    .populate({
      path: "lastMessage",
      populate: {
        path: "sender",
        select: "name email profileImage",
      },
    })
    .sort({ lastMessageAt: -1 })
    .limit(limit);

  const formattedChats = chats.map((chat) =>
    formatDirectChat(chat, req.user._id)
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Recent conversations retrieved successfully",
    data: formattedChats,
  });
});