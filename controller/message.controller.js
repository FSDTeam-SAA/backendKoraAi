import mongoose from "mongoose";
import httpStatus from "http-status";
import Chat from "../model/chat.model.js";
import Message from "../model/message.model.js";
import Notification from "../model/notification.model.js";
import User from "../model/user.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import { getIO } from "../utils/socket.js";
import { mirrorChatToInbox } from "../utils/messageBridge.js";
import { unreadOf, unreadFor } from "../utils/unreadCount.js";
import {
  createNotifications,
  emitNotificationUnreadCount,
} from "../utils/notification.service.js";
import { isBusinessMember, sameBusiness } from "../utils/businessScope.js";

// Same rule as direct chats: business members only group with people from their own business.
const assertSameBusiness = async (sender, userIds) => {
  const people = await User.find({ _id: { $in: userIds } });
  for (const person of people) {
    if (String(person._id) === String(sender._id)) continue;
    if ((isBusinessMember(sender) || isBusinessMember(person)) && !sameBusiness(sender, person)) {
      throw new AppError(httpStatus.NOT_FOUND, "User not found");
    }
  }
};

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

  const unreadCount = unreadOf(chat);

  chat.participants.forEach((participant) => {
    const participantId = participant.toString();

    if (participantId === req.user._id.toString()) {
      unreadCount[participantId] = 0;
    } else {
      unreadCount[participantId] = (unreadCount[participantId] || 0) + 1;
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

  // Mirror direct messages into the Inbox system so /inbox clients (e.g. the owner dashboard) receive them too.
  if (chat.type === "direct" && chat.participants.length === 2) {
    const otherParticipant = chat.participants.find(
      (participant) => participant.toString() !== req.user._id.toString()
    );

    if (otherParticipant) {
      await mirrorChatToInbox({
        senderId: req.user._id,
        recipientId: otherParticipant,
        text: trimmedText,
        attachments,
      });
    }
  }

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

  const unreadCount = unreadOf(chat);
  unreadCount[req.user._id.toString()] = 0;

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



export const createGroupChat = catchAsync(async (req, res) => {
  const { name, participants, groupImage } = req.body;

  if (!name || !name.trim()) {
    throw new AppError(httpStatus.BAD_REQUEST, "Group name is required");
  }

  if (!participants || !Array.isArray(participants) || participants.length === 0) {
    throw new AppError(httpStatus.BAD_REQUEST, "At least one participant is required");
  }

  // Add current user to participants if not already included
  const allParticipants = [...new Set([
    req.user._id.toString(),
    ...participants.map(p => p.toString())
  ])];

  // Validate all participant IDs
  for (const participantId of allParticipants) {
    if (!mongoose.Types.ObjectId.isValid(participantId)) {
      throw new AppError(httpStatus.BAD_REQUEST, `Invalid participant ID: ${participantId}`);
    }
  }

  // Check if group with same name already exists for these participants (optional)
  await assertSameBusiness(req.user, allParticipants);

  const existingGroup = await Chat.findOne({
    type: "group",
    name: name.trim(),
    participants: { $all: allParticipants, $size: allParticipants.length }
  });

  if (existingGroup) {
    throw new AppError(httpStatus.CONFLICT, "Group chat with same name and members already exists");
  }

  // Create group chat
  const groupChat = await Chat.create({
    type: "group",
    name: name.trim(),
    groupImage: groupImage || null,
    participants: allParticipants,
    admins: [req.user._id], // Creator becomes admin
    createdBy: req.user._id,
    unreadCount: {},
    settings: {
      allowMessagesFromNonAdmins: true,
      allowAddMembers: true
    }
  });

  // Populate group details
  const populatedGroup = await Chat.findById(groupChat._id)
    .populate("participants", "name email profileImage")
    .populate("admins", "name email profileImage")
    .populate("createdBy", "name email profileImage");

  // Create system message for group creation
  const systemMessage = await Message.create({
    chatId: groupChat._id,
    sender: req.user._id,
    text: `${req.user.name} created the group "${name}"`,
    messageType: "system",
    isReadBy: [req.user._id]
  });

  // Update chat with system message
  groupChat.lastMessage = systemMessage._id;
  groupChat.lastMessageText = `${req.user.name} created the group`;
  groupChat.lastMessageAt = new Date();
  await groupChat.save();

  const io = getIO();
  
  // Notify all participants
  allParticipants.forEach(participantId => {
    io.to(`user:${participantId}`).emit("group-created", populatedGroup);
  });

  // Join socket room for the group
  io.to(`chat:${groupChat._id}`).emit("group-updated", populatedGroup);

  // Create notifications for other participants
  const recipientIds = allParticipants.filter(id => id !== req.user._id.toString());
  
  await createNotifications({
    recipients: recipientIds,
    sender: req.user._id,
    type: "group_created",
    title: `Added to group: ${name}`,
    body: `${req.user.name} added you to the group "${name}"`,
    link: `/chat/${groupChat._id}`,
    reference: groupChat._id,
    referenceModel: "Chat",
    metadata: {
      chatId: groupChat._id.toString(),
      groupName: name
    }
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Group chat created successfully",
    data: populatedGroup
  });
});


export const addGroupMembers = catchAsync(async (req, res) => {
  const { chatId } = req.params;
  const { members } = req.body; // Array of user IDs

  if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid chat ID is required");
  }

  if (!members || !Array.isArray(members) || members.length === 0) {
    throw new AppError(httpStatus.BAD_REQUEST, "At least one member to add is required");
  }

  const chat = await Chat.findById(chatId);
  
  if (!chat) {
    throw new AppError(httpStatus.NOT_FOUND, "Group chat not found");
  }

  await assertSameBusiness(req.user, members.filter((m) => mongoose.Types.ObjectId.isValid(m)));

  if (chat.type !== "group") {
    throw new AppError(httpStatus.BAD_REQUEST, "This API is only for group chats");
  }

  // Check if user is admin or group creator
  const isAdmin = chat.admins.some(admin => admin.toString() === req.user._id.toString());
  const isCreator = chat.createdBy.toString() === req.user._id.toString();

  if (!isAdmin && !isCreator) {
    throw new AppError(httpStatus.FORBIDDEN, "Only admins can add members to the group");
  }

  // Filter out existing participants
  const existingParticipants = chat.participants.map(p => p.toString());
  const newMembers = members.filter(m => !existingParticipants.includes(m.toString()));

  if (newMembers.length === 0) {
    throw new AppError(httpStatus.BAD_REQUEST, "All specified members are already in the group");
  }

  // Validate new member IDs
  for (const memberId of newMembers) {
    if (!mongoose.Types.ObjectId.isValid(memberId)) {
      throw new AppError(httpStatus.BAD_REQUEST, `Invalid member ID: ${memberId}`);
    }
  }

  // Add new members
  chat.participants.push(...newMembers);
  
  // Initialize unread count for new members
  const unread = unreadOf(chat);
  newMembers.forEach(memberId => {
    unread[memberId.toString()] = 0;
  });
  chat.unreadCount = unread;

  await chat.save();

  // Create system message for each new member
  const addedByUser = await User.findById(req.user._id).select("name");
  
  for (const memberId of newMembers) {
    const addedMember = await User.findById(memberId).select("name");
    
    const systemMessage = await Message.create({
      chatId: chat._id,
      sender: req.user._id,
      text: `${addedByUser.name} added ${addedMember.name} to the group`,
      messageType: "system",
      isReadBy: [req.user._id]
    });
    
    // Update last message
    chat.lastMessage = systemMessage._id;
    chat.lastMessageText = `${addedByUser.name} added a new member`;
    chat.lastMessageAt = new Date();
    await chat.save();
  }

  const populatedChat = await Chat.findById(chat._id)
    .populate("participants", "name email profileImage")
    .populate("admins", "name email profileImage")
    .populate("createdBy", "name email profileImage");

  const io = getIO();
  
  // Notify all existing participants
  existingParticipants.forEach(participantId => {
    io.to(`user:${participantId}`).emit("group-members-added", {
      chatId: chat._id,
      addedMembers: newMembers,
      addedBy: req.user._id,
      chat: populatedChat
    });
  });

  // Notify new members and join them to socket room
  newMembers.forEach(memberId => {
    io.to(`user:${memberId}`).emit("added-to-group", populatedChat);
    io.sockets.sockets.forEach(socket => {
      if (socket.userId === memberId.toString()) {
        socket.join(`chat:${chat._id}`);
      }
    });
  });

  // Send updates to chat room
  io.to(`chat:${chat._id}`).emit("group-updated", populatedChat);

  // Create notifications for new members
  await createNotifications({
    recipients: newMembers,
    sender: req.user._id,
    type: "group_member_added",
    title: `Added to ${chat.name}`,
    body: `${req.user.name} added you to the group "${chat.name}"`,
    link: `/chat/${chat._id}`,
    reference: chat._id,
    referenceModel: "Chat",
    metadata: {
      chatId: chat._id.toString(),
      groupName: chat.name,
      addedBy: req.user.name
    }
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `${newMembers.length} member(s) added successfully`,
    data: populatedChat
  });
});

export const removeGroupMember = catchAsync(async (req, res) => {
  const { chatId, memberId } = req.params;

  if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid chat ID is required");
  }

  if (!memberId || !mongoose.Types.ObjectId.isValid(memberId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid member ID is required");
  }

  const chat = await Chat.findById(chatId);
  
  if (!chat) {
    throw new AppError(httpStatus.NOT_FOUND, "Group chat not found");
  }

  if (chat.type !== "group") {
    throw new AppError(httpStatus.BAD_REQUEST, "This API is only for group chats");
  }

  // Check if user is admin or group creator
  const isAdmin = chat.admins.some(admin => admin.toString() === req.user._id.toString());
  const isCreator = chat.createdBy.toString() === req.user._id.toString();

  if (!isAdmin && !isCreator) {
    throw new AppError(httpStatus.FORBIDDEN, "Only admins can remove members from the group");
  }

  // Check if member exists in group
  const isMember = chat.participants.some(p => p.toString() === memberId);
  if (!isMember) {
    throw new AppError(httpStatus.NOT_FOUND, "Member not found in this group");
  }

  // Prevent removing creator
  if (chat.createdBy.toString() === memberId) {
    throw new AppError(httpStatus.BAD_REQUEST, "Cannot remove the group creator");
  }

  // Remove member
  chat.participants = chat.participants.filter(p => p.toString() !== memberId);
  chat.admins = chat.admins.filter(admin => admin.toString() !== memberId);
  const unread = unreadOf(chat); delete unread[String(memberId)]; chat.unreadCount = unread;
  
  await chat.save();

  // Create system message
  const removedByUser = await User.findById(req.user._id).select("name");
  const removedMember = await User.findById(memberId).select("name");
  
  const systemMessage = await Message.create({
    chatId: chat._id,
    sender: req.user._id,
    text: `${removedByUser.name} removed ${removedMember.name} from the group`,
    messageType: "system",
    isReadBy: [req.user._id]
  });

  chat.lastMessage = systemMessage._id;
  chat.lastMessageText = `${removedByUser.name} removed a member`;
  chat.lastMessageAt = new Date();
  await chat.save();

  const populatedChat = await Chat.findById(chat._id)
    .populate("participants", "name email profileImage")
    .populate("admins", "name email profileImage")
    .populate("createdBy", "name email profileImage");

  const io = getIO();
  
  // Notify remaining participants
  chat.participants.forEach(participantId => {
    io.to(`user:${participantId}`).emit("group-member-removed", {
      chatId: chat._id,
      removedMember: memberId,
      removedBy: req.user._id,
      chat: populatedChat
    });
  });

  // Notify removed member and remove from socket room
  io.to(`user:${memberId}`).emit("removed-from-group", {
    chatId: chat._id,
    groupName: chat.name,
    removedBy: req.user.name
  });
  
  io.sockets.sockets.forEach(socket => {
    if (socket.userId === memberId) {
      socket.leave(`chat:${chat._id}`);
    }
  });

  // Update chat room
  io.to(`chat:${chat._id}`).emit("group-updated", populatedChat);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Member removed successfully",
    data: populatedChat
  });
});

export const leaveGroup = catchAsync(async (req, res) => {
  const { chatId } = req.params;

  if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid chat ID is required");
  }

  const chat = await Chat.findById(chatId);
  
  if (!chat) {
    throw new AppError(httpStatus.NOT_FOUND, "Group chat not found");
  }

  if (chat.type !== "group") {
    throw new AppError(httpStatus.BAD_REQUEST, "This API is only for group chats");
  }

  const isMember = chat.participants.some(p => p.toString() === req.user._id.toString());
  
  if (!isMember) {
    throw new AppError(httpStatus.BAD_REQUEST, "You are not a member of this group");
  }

  const isCreator = chat.createdBy.toString() === req.user._id.toString();

  if (isCreator && chat.participants.length === 1) {
    // If creator is the only member, delete the group
    await Chat.findByIdAndDelete(chatId);
    await Message.deleteMany({ chatId });
    
    const io = getIO();
    io.to(`chat:${chatId}`).emit("group-deleted", { chatId });
    
    return sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "Group deleted as you were the only member"
    });
  }

  if (isCreator && chat.participants.length > 1) {
    // Transfer admin to another member
    const newAdmin = chat.participants.find(p => p.toString() !== req.user._id.toString());
    if (newAdmin) {
      chat.admins = [newAdmin];
    }
  }

  // Remove user from participants and admins
  chat.participants = chat.participants.filter(p => p.toString() !== req.user._id.toString());
  chat.admins = chat.admins.filter(admin => admin.toString() !== req.user._id.toString());
  const unread = unreadOf(chat); delete unread[req.user._id.toString()]; chat.unreadCount = unread;
  
  await chat.save();

  // Create system message
  const leavingUser = await User.findById(req.user._id).select("name");
  
  const systemMessage = await Message.create({
    chatId: chat._id,
    sender: req.user._id,
    text: `${leavingUser.name} left the group`,
    messageType: "system",
    isReadBy: []
  });

  chat.lastMessage = systemMessage._id;
  chat.lastMessageText = `${leavingUser.name} left the group`;
  chat.lastMessageAt = new Date();
  await chat.save();

  const populatedChat = await Chat.findById(chat._id)
    .populate("participants", "name email profileImage")
    .populate("admins", "name email profileImage")
    .populate("createdBy", "name email profileImage");

  const io = getIO();
  
  // Notify remaining participants
  chat.participants.forEach(participantId => {
    io.to(`user:${participantId}`).emit("member-left", {
      chatId: chat._id,
      leftMember: req.user._id,
      chat: populatedChat
    });
  });

  // Remove user from chat room
  io.sockets.sockets.forEach(socket => {
    if (socket.userId === req.user._id.toString()) {
      socket.leave(`chat:${chat._id}`);
    }
  });

  io.to(`chat:${chat._id}`).emit("group-updated", populatedChat);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "You left the group successfully",
    data: populatedChat
  });
});

export const updateGroupSettings = catchAsync(async (req, res) => {
  const { chatId } = req.params;
  const { name, groupImage, settings } = req.body;

  if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid chat ID is required");
  }

  const chat = await Chat.findById(chatId);
  
  if (!chat) {
    throw new AppError(httpStatus.NOT_FOUND, "Group chat not found");
  }

  if (chat.type !== "group") {
    throw new AppError(httpStatus.BAD_REQUEST, "This API is only for group chats");
  }

  // Check if user is admin or creator
  const isAdmin = chat.admins.some(admin => admin.toString() === req.user._id.toString());
  const isCreator = chat.createdBy.toString() === req.user._id.toString();

  if (!isAdmin && !isCreator) {
    throw new AppError(httpStatus.FORBIDDEN, "Only admins can update group settings");
  }

  let updateMessage = "";
  let updatedFields = [];

  // Update group name
  if (name && name.trim() && name.trim() !== chat.name) {
    chat.name = name.trim();
    updatedFields.push("name");
    updateMessage += `changed group name to "${name.trim()}"`;
  }

  // Update group image
  if (groupImage !== undefined) {
    chat.groupImage = groupImage;
    updatedFields.push("groupImage");
    if (updateMessage) updateMessage += " and ";
    updateMessage += groupImage ? "updated group image" : "removed group image";
  }

  // Update settings
  if (settings) {
    if (settings.allowMessagesFromNonAdmins !== undefined) {
      chat.settings.allowMessagesFromNonAdmins = settings.allowMessagesFromNonAdmins;
      updatedFields.push("allowMessagesFromNonAdmins");
    }
    if (settings.allowAddMembers !== undefined) {
      chat.settings.allowAddMembers = settings.allowAddMembers;
      updatedFields.push("allowAddMembers");
    }
    if (settings.description !== undefined) {
      chat.description = settings.description;
      updatedFields.push("description");
    }
  }

  if (updatedFields.length === 0) {
    throw new AppError(httpStatus.BAD_REQUEST, "No valid fields to update");
  }

  await chat.save();

  // Create system message for significant updates
  if (updatedFields.includes("name") || updatedFields.includes("groupImage")) {
    const updatingUser = await User.findById(req.user._id).select("name");
    
    const systemMessage = await Message.create({
      chatId: chat._id,
      sender: req.user._id,
      text: `${updatingUser.name} ${updateMessage}`,
      messageType: "system",
      isReadBy: [req.user._id]
    });

    chat.lastMessage = systemMessage._id;
    chat.lastMessageText = `${updatingUser.name} updated group settings`;
    chat.lastMessageAt = new Date();
    await chat.save();
  }

  const populatedChat = await Chat.findById(chat._id)
    .populate("participants", "name email profileImage")
    .populate("admins", "name email profileImage")
    .populate("createdBy", "name email profileImage");

  const io = getIO();
  io.to(`chat:${chat._id}`).emit("group-settings-updated", populatedChat);
  io.to(`chat:${chat._id}`).emit("group-updated", populatedChat);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Group settings updated successfully",
    data: populatedChat
  });
});

export const toggleAdminStatus = catchAsync(async (req, res) => {
  const { chatId, memberId } = req.params;
  const { makeAdmin } = req.body; // boolean

  if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid chat ID is required");
  }

  if (!memberId || !mongoose.Types.ObjectId.isValid(memberId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid member ID is required");
  }

  const chat = await Chat.findById(chatId);
  
  if (!chat) {
    throw new AppError(httpStatus.NOT_FOUND, "Group chat not found");
  }

  if (chat.type !== "group") {
    throw new AppError(httpStatus.BAD_REQUEST, "This API is only for group chats");
  }

  // Check if user is creator
  if (chat.createdBy.toString() !== req.user._id.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "Only group creator can manage admins");
  }

  // Check if member exists in group
  const isMember = chat.participants.some(p => p.toString() === memberId);
  if (!isMember) {
    throw new AppError(httpStatus.NOT_FOUND, "Member not found in this group");
  }

  const isCurrentlyAdmin = chat.admins.some(admin => admin.toString() === memberId);

  if (makeAdmin && !isCurrentlyAdmin) {
    chat.admins.push(memberId);
    
    const updatingUser = await User.findById(req.user._id).select("name");
    const newAdmin = await User.findById(memberId).select("name");
    
    const systemMessage = await Message.create({
      chatId: chat._id,
      sender: req.user._id,
      text: `${updatingUser.name} made ${newAdmin.name} an admin`,
      messageType: "system",
      isReadBy: [req.user._id]
    });

    chat.lastMessage = systemMessage._id;
    chat.lastMessageText = `${updatingUser.name} made a new admin`;
    chat.lastMessageAt = new Date();
  } else if (!makeAdmin && isCurrentlyAdmin && chat.createdBy.toString() !== memberId) {
    chat.admins = chat.admins.filter(admin => admin.toString() !== memberId);
    
    const updatingUser = await User.findById(req.user._id).select("name");
    const removedAdmin = await User.findById(memberId).select("name");
    
    const systemMessage = await Message.create({
      chatId: chat._id,
      sender: req.user._id,
      text: `${updatingUser.name} removed ${removedAdmin.name} as admin`,
      messageType: "system",
      isReadBy: [req.user._id]
    });

    chat.lastMessage = systemMessage._id;
    chat.lastMessageText = `${updatingUser.name} removed admin rights`;
    chat.lastMessageAt = new Date();
  } else if (!makeAdmin && isCurrentlyAdmin && chat.createdBy.toString() === memberId) {
    throw new AppError(httpStatus.BAD_REQUEST, "Cannot remove creator's admin status");
  } else {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid operation");
  }

  await chat.save();

  const populatedChat = await Chat.findById(chat._id)
    .populate("participants", "name email profileImage")
    .populate("admins", "name email profileImage")
    .populate("createdBy", "name email profileImage");

  const io = getIO();
  io.to(`chat:${chat._id}`).emit("group-admin-updated", populatedChat);
  io.to(`user:${memberId}`).emit("admin-status-changed", {
    chatId: chat._id,
    isAdmin: makeAdmin
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: makeAdmin ? "Admin added successfully" : "Admin removed successfully",
    data: populatedChat
  });
});

export const getGroupDetails = catchAsync(async (req, res) => {
  const { chatId } = req.params;

  if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid chat ID is required");
  }

  const chat = await Chat.findById(chatId)
    .populate("participants", "name email profileImage isOnline lastSeen")
    .populate("admins", "name email profileImage")
    .populate("createdBy", "name email profileImage");

  if (!chat) {
    throw new AppError(httpStatus.NOT_FOUND, "Chat not found");
  }

  if (chat.type !== "group") {
    throw new AppError(httpStatus.BAD_REQUEST, "This is not a group chat");
  }

  // Check if user is participant
  const isParticipant = chat.participants.some(
    p => p._id.toString() === req.user._id.toString()
  );

  if (!isParticipant) {
    throw new AppError(httpStatus.FORBIDDEN, "You are not a member of this group");
  }

  // Get member count and additional stats
  const memberCount = chat.participants.length;
  const adminCount = chat.admins.length;
  
  // Get last message info
  let lastMessage = null;
  if (chat.lastMessage) {
    lastMessage = await Message.findById(chat.lastMessage)
      .populate("sender", "name email")
      .select("text messageType createdAt attachments isDeletedForEveryone");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Group details retrieved successfully",
    data: {
      ...chat.toObject(),
      memberCount,
      adminCount,
      lastMessage
    }
  });
});

export const getUserGroups = catchAsync(async (req, res) => {
  const { page = 1, limit = 20 } = req.query;

  const skip = (parseInt(page) - 1) * parseInt(limit);

  const groups = await Chat.find({
    type: "group",
    participants: req.user._id,
    archivedBy: { $ne: req.user._id } // Exclude archived groups if needed
  })
    .populate("participants", "name email profileImage")
    .populate("admins", "name email profileImage")
    .populate("createdBy", "name email profileImage")
    .populate({
      path: "lastMessage",
      populate: {
        path: "sender",
        select: "name email profileImage"
      }
    })
    .sort({ lastMessageAt: -1, updatedAt: -1 })
    .skip(skip)
    .limit(parseInt(limit));

  // Get unread counts for each group
  const groupsWithUnread = groups.map(group => {
    const groupObj = group.toObject();
    groupObj.unreadCountForUser = unreadFor(group, req.user._id);
    return groupObj;
  });

  const totalGroups = await Chat.countDocuments({
    type: "group",
    participants: req.user._id
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Groups retrieved successfully",
    data: {
      groups: groupsWithUnread,
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: totalGroups,
        totalPages: Math.ceil(totalGroups / parseInt(limit))
      }
    }
  });
});


export const getGroupMessages = catchAsync(async (req, res) => {
  const { chatId } = req.params;
  const { page = 1, limit = 50, before } = req.query;

  if (!chatId || !mongoose.Types.ObjectId.isValid(chatId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Valid chat ID is required");
  }

  // Verify chat exists and user is participant
  const chat = await Chat.findById(chatId);
  if (!chat) {
    throw new AppError(httpStatus.NOT_FOUND, "Chat not found");
  }

  if (chat.type !== "group") {
    throw new AppError(httpStatus.BAD_REQUEST, "This is not a group chat");
  }

  const isParticipant = chat.participants.some(
    p => p.toString() === req.user._id.toString()
  );

  if (!isParticipant) {
    throw new AppError(httpStatus.FORBIDDEN, "You are not a member of this group");
  }

  const skip = (parseInt(page) - 1) * parseInt(limit);
  const query = {
    chatId,
    deletedFor: { $ne: req.user._id }
  };

  // If 'before' timestamp is provided, get messages before that time
  if (before && mongoose.Types.ObjectId.isValid(before)) {
    query._id = { $lt: before };
  }

  const messages = await Message.find(query)
    .populate("sender", "name email profileImage")
    .populate({
      path: "replyTo",
      populate: {
        path: "sender",
        select: "name email profileImage"
      }
    })
    .sort({ createdAt: -1 })
    .skip(skip)
    .limit(parseInt(limit));

  const totalMessages = await Message.countDocuments(query);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Group messages retrieved successfully",
    data: {
      messages: messages.reverse(), // Reverse to show oldest first
      pagination: {
        page: parseInt(page),
        limit: parseInt(limit),
        total: totalMessages,
        totalPages: Math.ceil(totalMessages / parseInt(limit)),
        hasMore: skip + parseInt(limit) < totalMessages
      }
    }
  });
});

