import httpStatus from "http-status";
import SubscriberService from "../utils/notify.service.js";

export const subscribe = async (
  req,
  res,
  next
) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(
        httpStatus.BAD_REQUEST
      ).json({
        success: false,
        message: "Email is required",
      });
    }

    const result =
      await SubscriberService.createNotify({
        email,
      });

    res.status(
      httpStatus.CREATED
    ).json({
      success: true,
      message:
        "Successfully notified",
      data: result,
    });
  } catch (error) {
    next(error);
  }
};

export const getSubscribers =
  async (req, res, next) => {
    try {
      const result =
        await SubscriberService.getAllNotified();

      res.status(
        httpStatus.OK
      ).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  };