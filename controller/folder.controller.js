import mongoose from "mongoose";
import httpStatus from "http-status";
import Folder from "../model/folder.model.js";
import Chat from "../model/chat.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

/**
 * Create Folder
 * POST /api/v1/folders
 */
export const createFolder = catchAsync(async (req, res) => {
  const { name } = req.body;

  if (!name || !name.trim()) {
    throw new AppError(httpStatus.BAD_REQUEST, "Folder name is required");
  }

  const existingFolder = await Folder.findOne({
    name: name.trim(),
    createdBy: req.user._id,
  });

  if (existingFolder) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "A folder with this name already exists"
    );
  }

  const folder = await Folder.create({
    name: name.trim(),
    createdBy: req.user._id,
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Folder created successfully",
    data: folder,
  });
});

/**
 * Get My Folders
 * GET /api/v1/folders
 */
export const getMyFolders = catchAsync(async (req, res) => {
  const folders = await Folder.find({ createdBy: req.user._id })
    .sort({ createdAt: -1 })
    .lean();

  const formattedFolders = folders.map((folder) => ({
    ...folder,
    chatsCount: folder.chats?.length || 0,
  }));

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Folders retrieved successfully",
    data: formattedFolders,
  });
});

/**
 * Rename Folder
 * PATCH /api/v1/folders/:folderId
 */
export const renameFolder = catchAsync(async (req, res) => {
  const { folderId } = req.params;
  const { name } = req.body;

  if (!mongoose.Types.ObjectId.isValid(folderId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid folder id");
  }

  if (!name || !name.trim()) {
    throw new AppError(httpStatus.BAD_REQUEST, "Folder name is required");
  }

  const folder = await Folder.findOne({
    _id: folderId,
    createdBy: req.user._id,
  });

  if (!folder) {
    throw new AppError(httpStatus.NOT_FOUND, "Folder not found");
  }

  const duplicateFolder = await Folder.findOne({
    _id: { $ne: folderId },
    createdBy: req.user._id,
    name: name.trim(),
  });

  if (duplicateFolder) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "A folder with this name already exists"
    );
  }

  folder.name = name.trim();
  await folder.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Folder renamed successfully",
    data: folder,
  });
});

/**
 * Delete Folder
 * DELETE /api/v1/folders/:folderId
 */
export const deleteFolder = catchAsync(async (req, res) => {
  const { folderId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(folderId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid folder id");
  }

  const folder = await Folder.findOne({
    _id: folderId,
    createdBy: req.user._id,
  });

  if (!folder) {
    throw new AppError(httpStatus.NOT_FOUND, "Folder not found");
  }

  // Remove this folderId from all related chats
  await Chat.updateMany(
    { _id: { $in: folder.chats } },
    { $pull: { archivedInFolders: folder._id } }
  );

  // Set isArchived = false for chats that no longer belong to any folder
  await Chat.updateMany(
    {
      _id: { $in: folder.chats },
      archivedInFolders: { $size: 0 },
    },
    { $set: { isArchived: false } }
  );

  await Folder.deleteOne({ _id: folder._id });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Folder deleted successfully",
    data: null,
  });
});

/**
 * Add Chat To Folder
 * POST /api/v1/folders/:folderId/chats
 */
export const addChatToFolder = catchAsync(async (req, res) => {
  const { folderId } = req.params;
  const { chatId } = req.body;

  if (!mongoose.Types.ObjectId.isValid(folderId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid folder id");
  }

  if (!mongoose.Types.ObjectId.isValid(chatId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid chat id");
  }

  const folder = await Folder.findOne({
    _id: folderId,
    createdBy: req.user._id,
  });

  if (!folder) {
    throw new AppError(httpStatus.NOT_FOUND, "Folder not found");
  }

  const chat = await Chat.findOne({
    _id: chatId,
    participants: req.user._id,
  });

  if (!chat) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "Chat not found or you do not have access to this chat"
    );
  }

  const alreadyExistsInFolder = folder.chats.some(
    (id) => id.toString() === chatId
  );

  if (alreadyExistsInFolder) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Chat already exists in this folder"
    );
  }

  folder.chats.push(chat._id);
  await folder.save();

  const alreadyArchivedInFolder = chat.archivedInFolders.some(
    (id) => id.toString() === folderId
  );

  if (!alreadyArchivedInFolder) {
    chat.archivedInFolders.push(folder._id);
  }

  chat.isArchived = true;
  await chat.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Chat added to folder successfully",
    data: folder,
  });
});

/**
 * Remove Chat From Folder
 * DELETE /api/v1/folders/:folderId/chats/:chatId
 */
export const removeChatFromFolder = catchAsync(async (req, res) => {
  const { folderId, chatId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(folderId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid folder id");
  }

  if (!mongoose.Types.ObjectId.isValid(chatId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid chat id");
  }

  const folder = await Folder.findOne({
    _id: folderId,
    createdBy: req.user._id,
  });

  if (!folder) {
    throw new AppError(httpStatus.NOT_FOUND, "Folder not found");
  }

  const chat = await Chat.findOne({
    _id: chatId,
    participants: req.user._id,
  });

  if (!chat) {
    throw new AppError(
      httpStatus.NOT_FOUND,
      "Chat not found or you do not have access to this chat"
    );
  }

  folder.chats = folder.chats.filter((id) => id.toString() !== chatId);
  await folder.save();

  chat.archivedInFolders = chat.archivedInFolders.filter(
    (id) => id.toString() !== folderId
  );

  if (chat.archivedInFolders.length === 0) {
    chat.isArchived = false;
  }

  await chat.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Chat removed from folder successfully",
    data: folder,
  });
});

/**
 * Get Folder Chats
 * GET /api/v1/folders/:folderId/chats
 */
export const getFolderChats = catchAsync(async (req, res) => {
  const { folderId } = req.params;

  if (!mongoose.Types.ObjectId.isValid(folderId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid folder id");
  }

  const folder = await Folder.findOne({
    _id: folderId,
    createdBy: req.user._id,
  }).populate({
    path: "chats",
    populate: [
      {
        path: "participants",
        select: "name email profileImage",
      },
      {
        path: "lastMessage",
        populate: {
          path: "sender",
          select: "name email profileImage",
        },
      },
    ],
  });

  if (!folder) {
    throw new AppError(httpStatus.NOT_FOUND, "Folder not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Folder chats retrieved successfully",
    data: {
      _id: folder._id,
      name: folder.name,
      chatsCount: folder.chats.length,
      chats: folder.chats,
    },
  });
});