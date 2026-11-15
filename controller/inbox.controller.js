import mongoose from "mongoose";
import httpStatus from "http-status";
import Inbox from "../model/inbox.model.js";
import User from "../model/user.model.js";
import SalePartner from "../model/salePartner.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { getIO } from "../utils/socket.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import { mirrorInboxToChat } from "../utils/messageBridge.js";

// Emit safely — never crash a request if io isn't ready.
const safeEmit = (room, event, payload) => {
  try {
    getIO().to(room).emit(event, payload);
  } catch (error) {
    console.warn(`Socket emit failed (${event} -> ${room}):`, error.message);
  }
};

const normalizeRole = (role) => String(role || "").trim();

// Who is this user allowed to start a conversation with?
const allowedPeerFilter = async (currentUser, internal = false) => {
  const role = normalizeRole(currentUser.role);
  const id = currentUser._id;

  if (role === "admin") {
    if (internal) return { role: "admin", isBlocked: { $ne: true }, _id: { $ne: id } };
    return { role: "sale_partner", _id: { $ne: id } };
  }
  if (role === "sale_partner") {
    return {
      _id: { $ne: id },
      role: { $in: ["admin", "business_owner"] },
    };
  }
  if (role === "business_owner") {
    const businessOwner = await User.findById(id).select("addedBy");
    const creatorPartnerId = businessOwner?.addedBy || null;

    const peerFilters = [
      {
        role: "employee",
        $or: [{ businessOwnerId: id }, { addedBy: id }],
      },
    ];

    if (creatorPartnerId) {
      peerFilters.push({
        _id: creatorPartnerId,
        role: "sale_partner",
      });
    }

    return {
      _id: { $ne: id },
      $or: peerFilters,
    };
  }
  if (role === "employee") {
    const employee = await User.findById(id).select("businessOwnerId addedBy");
    const ownerId = employee?.businessOwnerId || employee?.addedBy;
    if (!ownerId) return { _id: { $exists: false } };
    return { _id: ownerId };
  }
  return { _id: { $exists: false } };
};

const ensureMessagingPermission = async (sender, recipientId, internal = false) => {
  const filter = await allowedPeerFilter(sender, internal);
  const recipient = await User.findOne({
    ...filter,
    _id: recipientId,
  }).select("_id name email role profileImage");

  if (!recipient) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You are not allowed to chat with this user"
    );
  }

  return recipient;
};

const inboxParticipantProjection = "name email phoneNumber profileImage role createdAt";

export const getConversations = catchAsync(async (req, res) => {
  const userId = req.user._id;

  // Validate user ID
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid user ID");
  }

  // Fetch all conversations where user is a participant
  const staffIds = req.internalInbox ? await User.find({ role: "admin" }).distinct("_id") : null;
  const scopeFilter = staffIds ? { $and: [{ participants: userId }, { participants: { $not: { $elemMatch: { $nin: staffIds } } } }] } : { participants: userId };
  const conversations = await Inbox.find(scopeFilter)
    .populate("participants", inboxParticipantProjection)
    .sort({ lastMessageAt: -1 });

  // Calculate unread counts for each conversation
  const conversationsWithUnread = conversations.map(conv => {
    const unreadCount = conv.messages.filter(
      msg => msg.sender_id.toString() !== userId.toString() && !msg.isRead
    ).length;
    
    return {
      ...conv.toObject(),
      unreadCount
    };
  });

  // Prepare summary
  const summary = {
    totalConversations: conversations.length,
    unreadTotal: conversationsWithUnread.reduce((sum, c) => sum + c.unreadCount, 0),
    groupChats: conversations.filter(c => c.isGroup).length,
    directChats: conversations.filter(c => !c.isGroup).length
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Conversations fetched successfully",
    data: conversationsWithUnread,
    meta: { summary }
  });
});

export const getConversationById = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user._id;

  // Validate conversation ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid conversation ID");
  }

  // Find conversation and verify user is a participant
  const conversation = await Inbox.findOne({
    _id: id,
    participants: userId
  }).populate("participants", inboxParticipantProjection);

  // Check if conversation exists
  if (!conversation) {
    throw new AppError(httpStatus.NOT_FOUND, "Conversation not found or you don't have access");
  }

  // Mark messages as read when fetched
  let updatedMessages = false;
  conversation.messages.forEach(msg => {
    if (msg.sender_id.toString() !== userId.toString() && !msg.isRead) {
      msg.isRead = true;
      msg.readAt = new Date();
      updatedMessages = true;
    }
  });

  if (updatedMessages) {
    await conversation.save();
  }

  // Calculate unread count for response
  const unreadCount = conversation.messages.filter(
    msg => msg.sender_id.toString() !== userId.toString() && !msg.isRead
  ).length;

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Conversation fetched successfully",
    data: {
      ...conversation.toObject(),
      unreadCount
    }
  });
});

export const sendMessage = catchAsync(async (req, res) => {
  const { recipientId, conversationId, content } = req.body;
  const userId = req.user._id;
  const uploadedFile = req.file;

  // Validate required fields
  if ((!recipientId && !conversationId) || (!content && !uploadedFile)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "recipientId with message content or a file is required"
    );
  }

  // Validate recipient ID
  if ((!conversationId && !mongoose.Types.ObjectId.isValid(recipientId)) || (conversationId && !mongoose.Types.ObjectId.isValid(conversationId))) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid recipient ID");
  }

  // Prevent sending message to self
  if (recipientId && recipientId.toString() === userId.toString()) {
    throw new AppError(httpStatus.BAD_REQUEST, "Cannot send message to yourself");
  }

  // Validate content
  const trimmedContent = String(content || "").trim();
  if (!trimmedContent && !uploadedFile) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Message content cannot be empty"
    );
  }

  if (trimmedContent.length > 5000) {
    throw new AppError(httpStatus.BAD_REQUEST, "Message cannot exceed 5000 characters");
  }

  let conversation = conversationId ? await Inbox.findOne({ _id: conversationId, participants: userId, isGroup: true }) : null;
  if (conversationId && !conversation) throw new AppError(httpStatus.NOT_FOUND, 'Group conversation not found');
  const recipient = conversation ? null : await ensureMessagingPermission(req.user, recipientId, req.internalInbox);

  let uploadedFileUrl = "";
  let uploadedFileName = "";
  let uploadedFileType = "";

  if (uploadedFile) {
    const cloudinaryFile = await uploadOnCloudinary(uploadedFile.buffer, {
      resource_type: "auto",
    });
    uploadedFileUrl = cloudinaryFile?.secure_url || "";
    uploadedFileName = uploadedFile.originalname || "";
    uploadedFileType = uploadedFile.mimetype || "";
  }

  // Find existing conversation or create new one
  conversation ||= await Inbox.findOne({
    participants: { $all: [userId, recipientId] },
    isGroup: false
  });

  if (!conversation) {
    conversation = await Inbox.create({
      participants: [userId, recipientId],
      isGroup: false,
      messages: [],
      lastMessageAt: new Date()
    });
  }

  // Add new message
  const newMessage = {
    sender_id: userId,
    content: trimmedContent,
    fileUrl: uploadedFileUrl,
    fileName: uploadedFileName,
    fileType: uploadedFileType,
    isRead: false,
    sentAt: new Date()
  };

  const lastMessageText =
    trimmedContent || uploadedFileName || "Shared an attachment";

  conversation.messages.push(newMessage);
  conversation.lastMessage = lastMessageText;
  conversation.lastMessageAt = new Date();
  await conversation.save();

  // Get the newly added message
  const savedMessage = conversation.messages[conversation.messages.length - 1];

  // Populate sender info for response
  const populatedMessage = {
    ...savedMessage.toObject(),
    sender: {
      _id: userId,
      name: req.user.name,
      profileImage: req.user.profileImage,
    },
  };

  // Real-time broadcast to every participant's user-room.
  const payload = {
    conversationId: conversation._id,
    message: populatedMessage,
    lastMessage: lastMessageText,
    lastMessageAt: conversation.lastMessageAt,
  };
  conversation.participants.forEach((participantId) => {
    safeEmit(`user:${participantId}`, "inbox:new-message", payload);
  });
  safeEmit(`chat:${conversation._id}`, "inbox:new-message", payload);

  // Mirror into the Chat system so /chat clients (e.g. the employee app) receive it too.
  if (!conversation.isGroup) await mirrorInboxToChat({
    senderId: userId,
    recipientId,
    content: trimmedContent,
    fileUrl: uploadedFileUrl,
    fileName: uploadedFileName,
    fileType: uploadedFileType,
  });

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Message sent successfully",
    data: {
      message: populatedMessage,
      conversationId: conversation._id,
      recipient,
    },
  });
});

// List users the current user is allowed to chat with (role-filtered).
export const getAvailableRecipients = catchAsync(async (req, res) => {
  const filter = await allowedPeerFilter(req.user, req.internalInbox);
  const { q } = req.query;
  if (req.query.recipientId) {
    if (!mongoose.Types.ObjectId.isValid(req.query.recipientId)) throw new AppError(400, 'Invalid recipient ID');
    const permissionScope = { ...filter }; Object.keys(filter).forEach(key => delete filter[key]);
    filter.$and = [permissionScope, { _id: req.query.recipientId }];
  }
  if (q) {
    const term = String(q).trim();
    if (term) {
      const escaped = term.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const search = { $or: [{ name: { $regex: escaped, $options: 'i' } }, { email: { $regex: escaped, $options: 'i' } }] };
      const permissionScope = { ...filter }; Object.keys(filter).forEach(key => delete filter[key]);
      filter.$and = [permissionScope, search];
    }
  }

  const users = await User.find(filter)
    .select("name email role profileImage")
    .sort({ name: 1 })
    .limit(50);

  // For sale_partners we surface businessName too for nicer display.
  let enriched = users;
  const hasPartnerRecipient = users.some(
    (user) => normalizeRole(user.role) === "sale_partner"
  );

  if (hasPartnerRecipient) {
    const partnerProfiles = await SalePartner.find({
      userId: { $in: users.map((u) => u._id) },
    }).select("userId businessName tier");
    const map = new Map(partnerProfiles.map((p) => [String(p.userId), p]));
    enriched = users.map((u) => ({
      ...u.toObject(),
      partner: map.get(String(u._id)) || null,
    }));
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Available recipients fetched",
    data: enriched,
  });
});

export const createGroupConversation = catchAsync(async (req, res) => {
  const { participantIds, groupName } = req.body;
  const userId = req.user._id;

  // Validate participant IDs
  if (!Array.isArray(participantIds) || participantIds.length < 2) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Provide at least 2 participants for group conversation"
    );
  }

  // Validate all participant IDs
  const allParticipantIds = [userId.toString(), ...participantIds];
  const uniqueParticipants = [...new Set(allParticipantIds)];

  for (const pId of uniqueParticipants) {
    if (!mongoose.Types.ObjectId.isValid(pId)) {
      throw new AppError(httpStatus.BAD_REQUEST, `Invalid participant ID: ${pId}`);
    }
  }
  if (uniqueParticipants.length < 3 || uniqueParticipants.length > 51) throw new AppError(httpStatus.BAD_REQUEST, 'Choose between 2 and 50 other participants');
  for (const pId of uniqueParticipants.filter(id => id !== String(userId))) await ensureMessagingPermission(req.user, pId, req.internalInbox);

  // Validate group name
  const trimmedGroupName = groupName?.trim();
  if (!trimmedGroupName || trimmedGroupName.length === 0) {
    throw new AppError(httpStatus.BAD_REQUEST, "Group name is required");
  }

  if (trimmedGroupName.length > 50) {
    throw new AppError(httpStatus.BAD_REQUEST, "Group name cannot exceed 50 characters");
  }

  // Check if group already exists with same participants
  const existingGroup = await Inbox.findOne({
    participants: { $all: uniqueParticipants, $size: uniqueParticipants.length },
    isGroup: true
  });

  if (existingGroup) {
    throw new AppError(httpStatus.CONFLICT, "A group with these participants already exists");
  }

  // Create group conversation
  const conversation = await Inbox.create({
    participants: uniqueParticipants,
    isGroup: true,
    groupName: trimmedGroupName,
    messages: [],
    createdBy: userId,
    createdAt: new Date(),
    lastMessageAt: new Date()
  });

  // Populate participants info
  const populatedConversation = await Inbox.findById(conversation._id)
    .populate("participants", "name email profileImage role");

  // Tell every participant a new conversation exists.
  populatedConversation.participants.forEach((participant) => {
    safeEmit(`user:${participant._id}`, "inbox:new-conversation", {
      conversation: populatedConversation,
    });
  });

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Group conversation created successfully",
    data: populatedConversation
  });
});

export const deleteMessage = catchAsync(async (req, res) => {
  const { conversationId, messageId } = req.params;
  const userId = req.user._id;

  // Validate IDs
  if (!mongoose.Types.ObjectId.isValid(conversationId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid conversation ID");
  }

  if (!mongoose.Types.ObjectId.isValid(messageId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid message ID");
  }

  // Find conversation
  const conversation = await Inbox.findById(conversationId);
  if (!conversation) {
    throw new AppError(httpStatus.NOT_FOUND, "Conversation not found");
  }

  // Verify user is participant
  if (!conversation.participants.includes(userId)) {
    throw new AppError(httpStatus.FORBIDDEN, "You don't have access to this conversation");
  }

  // Find the message
  const message = conversation.messages.id(messageId);
  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, "Message not found");
  }

  // Check permission - only sender can delete
  if (message.sender_id.toString() !== userId.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "You can only delete your own messages");
  }

  // Check if message is too old to delete (optional: 1 hour limit)
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  if (message.sentAt < oneHourAgo) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Messages can only be deleted within 1 hour of sending"
    );
  }

  // Delete message
  message.deleteOne();
  
  // Update last message if needed
  if (conversation.messages.length > 0) {
    const lastMsg = conversation.messages[conversation.messages.length - 1];
    conversation.lastMessage = lastMsg.content;
    conversation.lastMessageAt = lastMsg.sentAt;
  } else {
    conversation.lastMessage = null;
    conversation.lastMessageAt = null;
  }

  await conversation.save();

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Message deleted successfully",
    data: null
  });
});

export const editMessage = catchAsync(async (req, res) => {
  const { conversationId, messageId } = req.params;
  const { content } = req.body;
  const userId = req.user._id;

  if (!mongoose.Types.ObjectId.isValid(conversationId) || !mongoose.Types.ObjectId.isValid(messageId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid ID(s)");
  }

  const trimmed = String(content || "").trim();
  if (!trimmed) {
    throw new AppError(httpStatus.BAD_REQUEST, "Content cannot be empty");
  }

  const conversation = await Inbox.findOne({ _id: conversationId, participants: userId });
  if (!conversation) {
    throw new AppError(httpStatus.NOT_FOUND, "Conversation not found");
  }

  const message = conversation.messages.id(messageId);
  if (!message) {
    throw new AppError(httpStatus.NOT_FOUND, "Message not found");
  }

  if (message.sender_id.toString() !== userId.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "You can only edit your own messages");
  }

  message.content = trimmed;
  message.isEdited = true;
  message.editedAt = new Date();
  await conversation.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Message edited successfully",
    data: message,
  });
});

export const deleteConversation = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user._id;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid conversation ID");
  }

  const conversation = await Inbox.findOne({ _id: id, participants: userId });
  if (!conversation) {
    throw new AppError(httpStatus.NOT_FOUND, "Conversation not found");
  }

  await Inbox.findByIdAndDelete(id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Conversation deleted successfully",
    data: null,
  });
});

export const markAsRead = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user._id;

  // Validate conversation ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid conversation ID");
  }

  // Find conversation
  const conversation = await Inbox.findById(id);
  if (!conversation) {
    throw new AppError(httpStatus.NOT_FOUND, "Conversation not found");
  }

  // Verify user is participant
  if (!conversation.participants.includes(userId)) {
    throw new AppError(httpStatus.FORBIDDEN, "You don't have access to this conversation");
  }

  // Mark unread messages as read
  let updatedCount = 0;
  conversation.messages.forEach(msg => {
    if (msg.sender_id.toString() !== userId.toString() && !msg.isRead) {
      msg.isRead = true;
      msg.readAt = new Date();
      updatedCount++;
    }
  });

  if (updatedCount > 0) {
    await conversation.save();
    // Notify the other participants so their unread badges update.
    conversation.participants.forEach((participantId) => {
      if (String(participantId) === String(userId)) return;
      safeEmit(`user:${participantId}`, "inbox:read", {
        conversationId: id,
        readerId: userId,
        readAt: new Date(),
      });
    });
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `Marked ${updatedCount} message(s) as read`,
    data: { updatedCount, conversationId: id }
  });
});

export const searchMessages = catchAsync(async (req, res) => {
  const { q = "" } = req.query;
  const userId = req.user._id;

  // Validate search query
  const searchQuery = q.trim();
  if (!searchQuery || searchQuery.length < 2) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Search query must be at least 2 characters long"
    );
  }

  // Find conversations with matching messages
  const conversations = await Inbox.find({
    participants: userId,
    "messages.content": { $regex: searchQuery, $options: "i" }
  }).populate("participants", "name email profileImage");

  // Extract and format matching messages
  const searchResults = [];
  conversations.forEach(conversation => {
    const matchingMessages = conversation.messages
      .filter(msg => 
        msg.content.toLowerCase().includes(searchQuery.toLowerCase())
      )
      .map(msg => ({
        messageId: msg._id,
        content: msg.content,
        senderId: msg.sender_id,
        sentAt: msg.sentAt,
        isRead: msg.isRead,
        conversationId: conversation._id,
        conversationType: conversation.isGroup ? "group" : "direct",
        conversationName: conversation.isGroup 
          ? conversation.groupName 
          : conversation.participants.find(p => p._id.toString() !== userId.toString())?.name
      }));

    searchResults.push(...matchingMessages);
  });

  // Sort by most recent
  searchResults.sort((a, b) => new Date(b.sentAt) - new Date(a.sentAt));

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Search completed successfully",
    data: searchResults,
    meta: {
      query: searchQuery,
      totalMatches: searchResults.length,
      conversationsWithMatches: conversations.length
    }
  });
});


// Add participant to group conversation
export const addGroupParticipant = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { participantId } = req.body;
  const userId = req.user._id;

  // Validate IDs
  if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(participantId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid ID(s)");
  }

  // Find conversation
  const conversation = await Inbox.findById(id);
  if (!conversation) {
    throw new AppError(httpStatus.NOT_FOUND, "Conversation not found");
  }

  // Verify it's a group and user is admin/creator
  if (!conversation.isGroup) {
    throw new AppError(httpStatus.BAD_REQUEST, "Cannot add participants to direct chat");
  }

  // Check if user is creator or has admin rights
  if (conversation.createdBy?.toString() !== userId.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "Only group creator can add participants");
  }

  // Check if participant already exists
  if (conversation.participants.includes(participantId)) {
    throw new AppError(httpStatus.CONFLICT, "Participant already in group");
  }

  // Add participant
  conversation.participants.push(participantId);
  
  // Add system message
  conversation.messages.push({
    sender_id: userId,
    content: `Added a new participant to the group`,
    isRead: false,
    sentAt: new Date(),
    isSystemMessage: true
  });

  await conversation.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Participant added to group",
    data: conversation
  });
});


//OPTIONAL
// Leave group conversation
export const leaveGroup = catchAsync(async (req, res) => {
  const { id } = req.params;
  const userId = req.user._id;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid conversation ID");
  }

  // Find conversation
  const conversation = await Inbox.findById(id);
  if (!conversation) {
    throw new AppError(httpStatus.NOT_FOUND, "Conversation not found");
  }

  // Verify it's a group
  if (!conversation.isGroup) {
    throw new AppError(httpStatus.BAD_REQUEST, "Cannot leave direct chat");
  }

  // Remove participant
  conversation.participants = conversation.participants.filter(
    p => p.toString() !== userId.toString()
  );

  // Add system message
  conversation.messages.push({
    sender_id: userId,
    content: "Left the group",
    isRead: false,
    sentAt: new Date(),
    isSystemMessage: true
  });

  await conversation.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Left the group successfully",
    data: null
  });
});
