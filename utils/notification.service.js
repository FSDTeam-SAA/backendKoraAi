import Notification from "../model/notification.model.js";
import { getIO } from "./socket.js";

const normalizeRecipientIds = ({ recipients = [], recipient = null }) => {
  const combinedRecipients = [...recipients, recipient]
    .filter(Boolean)
    .map((item) => item.toString());

  return [...new Set(combinedRecipients)];
};

export const emitNotificationUnreadCount = async (userId) => {
  const recipientId = userId?.toString();

  if (!recipientId) {
    return 0;
  }

  const unreadCount = await Notification.countDocuments({
    recipient: recipientId,
    isRead: false,
  });

  const io = getIO();
  io.to(`user:${recipientId}`).emit("notification:unread-count", {
    unreadCount,
  });

  return unreadCount;
};

export const createNotifications = async ({
  recipient = null,
  recipients = [],
  sender = null,
  type,
  title,
  body = "",
  link = "",
  reference = null,
  referenceModel = null,
  metadata = {},
}) => {
  const recipientIds = normalizeRecipientIds({ recipients, recipient });

  if (!recipientIds.length) {
    return [];
  }

  const createdNotifications = await Notification.insertMany(
    recipientIds.map((recipientId) => ({
      recipient: recipientId,
      sender: sender || null,
      type,
      title,
      body,
      link,
      reference: reference || undefined,
      referenceModel: referenceModel || undefined,
      metadata,
    }))
  );

  const populatedNotifications = await Notification.find({
    _id: { $in: createdNotifications.map((item) => item._id) },
  })
    .populate("sender", "name email profileImage role")
    .sort({ createdAt: -1 });

  const io = getIO();

  await Promise.all(
    recipientIds.map(async (recipientId) => {
      const notification = populatedNotifications.find(
        (item) => item.recipient.toString() === recipientId
      );

      if (notification) {
        io.to(`user:${recipientId}`).emit("notification:new", notification);
      }

      await emitNotificationUnreadCount(recipientId);
    })
  );

  return populatedNotifications;
};
