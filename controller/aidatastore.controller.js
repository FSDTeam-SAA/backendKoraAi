import catchAsync from "../utils/catchAsync.js";
import AiDataStore from "../model/aidatastore.model.js";
import sendResponse from "../utils/sendResponse.js";
import { aiHelper } from "../utils/apiHelper.js";
import httpStatus from "http-status";
import AppError from "../errors/AppError.js";

export const createAiData = catchAsync(async (req, res) => {
    const userId = req.user?._id;
    const rawMessage = req.body.userMessage ?? req.body.message;
    const userMessage = typeof rawMessage === "string" ? rawMessage.trim() : "";
    const token = req.body.token || req.headers.authorization?.split(" ")[1];

    if (!userMessage) {
        throw new AppError(httpStatus.BAD_REQUEST, "message is required");
    }

    if (!token) {
        throw new AppError(httpStatus.UNAUTHORIZED, "Token not found");
    }

    const aiData = {
        token,
        message: userMessage,
    };

    const aiResponse = await aiHelper(aiData);

    const result = await AiDataStore.create({
        userMessage,
        userId,
        aireplay: aiResponse.reply,
        aisession_id: aiResponse.session_id,
        airole: aiResponse.role,
        aiuseId: aiResponse.user_id,
    });

    sendResponse(res, {
        statusCode: httpStatus.CREATED,
        success: true,
        message: "AI data created successfully",
        data: result
    });
});


export const getAiData = catchAsync(async (req, res) => {
    const userId = req.user?._id;

    const aiDataList = await AiDataStore.find({ userId }).sort({ createdAt: -1 });

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: "AI data retrieved successfully",
        data: aiDataList
    });
});


export const deleteAiData = catchAsync(async (req, res) => {
    const userId = req.user?._id;
    const aiDataId = req.params.id;

    const aiData = await AiDataStore.findOneAndDelete({ _id: aiDataId, userId });

    if (!aiData) {
        throw new AppError(httpStatus.NOT_FOUND, "AI data not found");
    }

    sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: "AI data deleted successfully",
        data: aiData
    });
});

