import mongoose from "mongoose";
import httpStatus from "http-status";
import Call from "../model/call.model.js";
import Chat from "../model/chat.model.js";
import User from "../model/user.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { startMissedCallTimeout } from "../utils/callTimeout.js";
import { getIO } from "../utils/socket.js";
import { createNotifications } from "../utils/notification.service.js";

const ensureValidObjectId = (id, fieldName = "id") => {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, `Invalid ${fieldName}`);
  }
};

const populateCall = (query) => {
  return query
    .populate("caller", "name email profileImage")
    .populate("receiver", "name email profileImage")
    .populate("chatId", "type participants lastMessage lastMessageText lastMessageAt");
};

export const startCall = catchAsync(async (req, res) => {
  const { receiver, type, chatId } = req.body;

  if (!receiver) {
    throw new AppError(httpStatus.BAD_REQUEST, "Receiver is required");
  }

  ensureValidObjectId(receiver, "receiver id");

  if (receiver === req.user._id.toString()) {
    throw new AppError(httpStatus.BAD_REQUEST, "You cannot call yourself");
  }

  if (type && !["audio", "video"].includes(type)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid call type");
  }

  const receiverUser = await User.findById(receiver);
  if (!receiverUser) {
    throw new AppError(httpStatus.NOT_FOUND, "Receiver not found");
  }

  if (chatId) {
    ensureValidObjectId(chatId, "chat id");

    const chat = await Chat.findById(chatId);
    if (!chat) {
      throw new AppError(httpStatus.NOT_FOUND, "Chat not found");
    }

    const isParticipant = chat.participants.some(
      (participant) => participant.toString() === req.user._id.toString()
    );

    const hasReceiver = chat.participants.some(
      (participant) => participant.toString() === receiver.toString()
    );

    if (!isParticipant || !hasReceiver) {
      throw new AppError(httpStatus.FORBIDDEN, "Unauthorized call access");
    }
  }

  const busyCall = await Call.findOne({
    $or: [
      { caller: receiver, status: { $in: ["ringing", "accepted"] } },
      { receiver: receiver, status: { $in: ["ringing", "accepted"] } },
    ],
  });

  if (busyCall) {
    const call = await Call.create({
      caller: req.user._id,
      receiver,
      chatId: chatId || null,
      type: type || "audio",
      status: "busy",
      endedAt: new Date(),
    });

    const populatedCall = await populateCall(Call.findById(call._id));

    return sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "User is busy",
      data: populatedCall,
    });
  }

  const call = await Call.create({
    caller: req.user._id,
    receiver,
    chatId: chatId || null,
    type: type || "audio",
    status: "ringing",
  });

  startMissedCallTimeout(call._id);

  const populatedCall = await populateCall(Call.findById(call._id));

  const io = getIO();
  io.to(`user:${receiver}`).emit("incoming-call", populatedCall);

  await createNotifications({
    recipient: receiver,
    sender: req.user._id,
    type: "call",
    title: `Incoming ${call.type} call`,
    body: `${req.user.name} is calling you`,
    link: `/call/${call._id}`,
    reference: call._id,
    referenceModel: "Call",
    metadata: {
      status: call.status,
      callType: call.type,
      chatId: call.chatId?.toString?.() || null,
    },
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Call started successfully",
    data: populatedCall,
  });
});

export const acceptCall = catchAsync(async (req, res) => {
  const { id } = req.params;

  ensureValidObjectId(id, "call id");

  const existingCall = await Call.findById(id);

  if (!existingCall) {
    throw new AppError(httpStatus.NOT_FOUND, "Call not found");
  }

  if (existingCall.receiver.toString() !== req.user._id.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "Only receiver can accept this call");
  }

  const call = await Call.findOneAndUpdate(
    {
      _id: id,
      receiver: req.user._id,
      status: "ringing",
    },
    {
      status: "accepted",
      startedAt: new Date(),
    },
    {
      returnDocument: 'after',
    }
  );

  if (!call) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Call already ${existingCall.status}`
    );
  }

  const populatedCall = await populateCall(Call.findById(call._id));

  const io = getIO();
  io.to(`user:${call.caller}`).emit("call-accepted", populatedCall);

  await createNotifications({
    recipient: call.caller,
    sender: req.user._id,
    type: "call",
    title: "Call accepted",
    body: `${req.user.name} accepted your ${call.type} call`,
    link: `/call/${call._id}`,
    reference: call._id,
    referenceModel: "Call",
    metadata: {
      status: call.status,
      callType: call.type,
    },
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Call accepted successfully",
    data: populatedCall,
  });
});

export const rejectCall = catchAsync(async (req, res) => {
  const { id } = req.params;

  ensureValidObjectId(id, "call id");

  const call = await Call.findById(id);

  if (!call) {
    throw new AppError(httpStatus.NOT_FOUND, "Call not found");
  }

  if (call.receiver.toString() !== req.user._id.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "Only receiver can reject this call");
  }

  if (call.status !== "ringing") {
    throw new AppError(httpStatus.BAD_REQUEST, `Call already ${call.status}`);
  }

  call.status = "rejected";
  call.endedAt = new Date();
  await call.save();

  const populatedCall = await populateCall(Call.findById(call._id));

  const io = getIO();
  io.to(`user:${call.caller}`).emit("call-rejected", populatedCall);

  await createNotifications({
    recipient: call.caller,
    sender: req.user._id,
    type: "call",
    title: "Call rejected",
    body: `${req.user.name} rejected your ${call.type} call`,
    link: `/call/${call._id}`,
    reference: call._id,
    referenceModel: "Call",
    metadata: {
      status: call.status,
      callType: call.type,
    },
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Call rejected successfully",
    data: populatedCall,
  });
});

export const cancelCall = catchAsync(async (req, res) => {
  const { id } = req.params;

  ensureValidObjectId(id, "call id");

  const call = await Call.findById(id);

  if (!call) {
    throw new AppError(httpStatus.NOT_FOUND, "Call not found");
  }

  if (call.caller.toString() !== req.user._id.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "Only caller can cancel this call");
  }

  if (call.status !== "ringing") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Only ringing call can be cancelled"
    );
  }

  call.status = "cancelled";
  call.endedAt = new Date();
  await call.save();

  const populatedCall = await populateCall(Call.findById(call._id));

  const io = getIO();
  io.to(`user:${call.receiver}`).emit("call-cancelled", populatedCall);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Call cancelled successfully",
    data: populatedCall,
  });
});

export const endCall = catchAsync(async (req, res) => {
  const { id } = req.params;

  ensureValidObjectId(id, "call id");

  const call = await Call.findById(id);

  if (!call) {
    throw new AppError(httpStatus.NOT_FOUND, "Call not found");
  }

  const isParticipant =
    call.caller.toString() === req.user._id.toString() ||
    call.receiver.toString() === req.user._id.toString();

  if (!isParticipant) {
    throw new AppError(httpStatus.FORBIDDEN, "Unauthorized");
  }

  if (call.status !== "accepted") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Only accepted call can be ended. Current status is ${call.status}`
    );
  }

  call.status = "ended";
  call.endedAt = new Date();
  call.duration = call.startedAt
    ? Math.floor((call.endedAt - call.startedAt) / 1000)
    : 0;

  await call.save();

  const populatedCall = await populateCall(Call.findById(call._id));

  const io = getIO();
  io.to(`user:${call.caller}`).emit("call-ended", populatedCall);
  io.to(`user:${call.receiver}`).emit("call-ended", populatedCall);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Call ended successfully",
    data: populatedCall,
  });
});

export const getMyCalls = catchAsync(async (req, res) => {
  const calls = await populateCall(
    Call.find({
      $or: [{ caller: req.user._id }, { receiver: req.user._id }],
    }).sort({ createdAt: -1 })
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Call history retrieved successfully",
    data: calls,
  });
});

export const getSingleCall = catchAsync(async (req, res) => {
  const { id } = req.params;

  ensureValidObjectId(id, "call id");

  const call = await populateCall(
    Call.findOne({
      _id: id,
      $or: [{ caller: req.user._id }, { receiver: req.user._id }],
    })
  );

  if (!call) {
    throw new AppError(httpStatus.NOT_FOUND, "Call not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Call retrieved successfully",
    data: call,
  });
});
