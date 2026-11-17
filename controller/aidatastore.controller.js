import catchAsync from "../utils/catchAsync.js";
import AiDataStore from "../model/aidatastore.model.js";
import sendResponse from "../utils/sendResponse.js";
import { runKoraAgent } from "../utils/koraAgent/index.js";
import httpStatus from "http-status";
import AppError from "../errors/AppError.js";

export const createAiData = catchAsync(async (req, res) => {
    const userId = req.user?._id;
    const rawMessage = req.body.userMessage ?? req.body.message;
    const userMessage = typeof rawMessage === "string" ? rawMessage.trim() : "";
    // Only the caller's own token — never a token from the body (it would let a user act as someone else).
    const token = req.headers.authorization?.split(" ")[1];

    if (!userMessage) {
        throw new AppError(httpStatus.BAD_REQUEST, "message is required");
    }

    if (!token) {
        throw new AppError(httpStatus.UNAUTHORIZED, "Token not found");
    }

    // Previously proxied to the external Python service (koraai-1.onrender.com/chat);
    // now runs the in-process Node Kora agent.
    let aiResponse;
    try {
        const out = await runKoraAgent({ user: req.user, token, message: userMessage });
        aiResponse = { reply: out.reply, session_id: String(userId), role: out.role, user_id: String(userId) };
    } catch (e) {
        throw new AppError(e.statusCode || httpStatus.BAD_GATEWAY, e.message);
    }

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

