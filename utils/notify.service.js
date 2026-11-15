import Notify from "../model/notify.model.js";

const createNotify = async (payload) => {
  const existingNotify =
    await Notify.findOne({
      email: payload.email,
    });

  if (existingNotify) {
    throw new Error(
      "Email already notified"
    );
  }

  const result =
    await Notify.create(payload);

  return result;
};

const getAllNotified = async () => {
  return await Notify.find().sort({
    createdAt: -1,
  });
};

export default {
  createNotify,
  getAllNotified,
};