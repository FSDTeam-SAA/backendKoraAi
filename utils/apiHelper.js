import axios from "axios";
import httpStatus from "http-status";
import AppError from "../errors/AppError.js";

export const aiHelper = async (data) => {
    try {
        const body = new URLSearchParams();
        body.append("token", data.token);
        body.append("message", data.message);

        const response = await axios.post('https://koraai-1.onrender.com/chat', body, {
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/x-www-form-urlencoded',
            }
        });

        return response.data;
    } catch (error) {
        const statusCode = error.response?.status || httpStatus.BAD_GATEWAY;
        const detail = error.response?.data?.detail;
        const message = typeof detail === "string"
            ? detail
            : "AI service request failed";

        throw new AppError(statusCode, message);
    }
};
