import mongoose from "mongoose";
import httpStatus from "http-status";
import Mail from "../model/mail.model.js";
import User from "../model/user.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import { sendRealEmail } from "../utils/email.service.js";
import { createNotifications } from "../utils/notification.service.js";

const parseBoolean = (value) => value === true || value === "true";

const normalizeEmailList = (to) => {
  if (!to) return [];

  const emailList = Array.isArray(to) ? to : [to];

  return [...new Set(
    emailList
      .map((email) => String(email).trim().toLowerCase())
      .filter(Boolean)
  )];
};

const uploadAttachments = async (files = []) => {
  const attachments = [];

  if (files?.length) {
    for (const file of files) {
      const uploaded = await uploadOnCloudinary(file.buffer);

      attachments.push({
        public_id: uploaded.public_id,
        url: uploaded.secure_url,
        fileName: file.originalname,
        fileType: file.mimetype,
      });
    }
  }

  return attachments;
};

const resolveRecipients = async (emailList = []) => {
  if (!emailList.length) {
    return {
      recipients: [],
      toEmails: [],
      internalEmails: [],
      externalEmails: [],
    };
  }

  const users = await User.find({ email: { $in: emailList } }).select("_id email");

  const internalEmails = users.map((user) => user.email.toLowerCase());
  const externalEmails = emailList.filter(
    (email) => !internalEmails.includes(email)
  );

  return {
    recipients: users.map((user) => user._id),
    toEmails: emailList,
    internalEmails,
    externalEmails,
  };
};

const checkMailAccess = (mail, userId) => {
  const isSender = mail.from?.toString() === userId;
  const isRecipient = mail.to?.some((id) => id.toString() === userId);

  return { isSender, isRecipient };
};

const buildEmailAttachments = (attachments = []) => {
  return attachments.map((file) => ({
    filename: file.fileName,
    path: file.url,
    contentType: file.fileType,
  }));
};

const buildHtmlBody = ({ body = "", originalMail = null, type = "" }) => {
  const safeBody = body || "";

  if (type === "forward" && originalMail) {
    return `
      <div>
        <p>${safeBody}</p>
        <br />
        <hr />
        <p><strong>Forwarded message</strong></p>
        <p><strong>From:</strong> ${originalMail.from?.email || ""}</p>
        <p><strong>Subject:</strong> ${originalMail.subject || ""}</p>
        <div>${originalMail.body || ""}</div>
      </div>
    `;
  }

  return `
    <div>
      <p>${safeBody}</p>
    </div>
  `;
};

const buildMailNotificationBody = ({ subject = "", body = "" }) => {
  const trimmedSubject = subject?.trim();
  const trimmedBody = body?.trim();

  if (trimmedSubject) {
    return trimmedSubject.length > 120
      ? `${trimmedSubject.slice(0, 117)}...`
      : trimmedSubject;
  }

  if (trimmedBody) {
    return trimmedBody.length > 120
      ? `${trimmedBody.slice(0, 117)}...`
      : trimmedBody;
  }

  return "You received a new mail";
};

const sendMailAndUpdateDelivery = async ({
  mail,
  toEmails,
  subject,
  body,
  attachments,
  originalMail = null,
  type = "",
}) => {
  try {
    await sendRealEmail({
      to: toEmails,
      subject,
      text: body || "",
      html: buildHtmlBody({ body, originalMail, type }),
      attachments: buildEmailAttachments(attachments),
    });

    mail.emailDelivery.status = "sent";
    mail.emailDelivery.error = "";
    mail.emailDelivery.sentAt = new Date();
  } catch (error) {
    mail.emailDelivery.status = "failed";
    mail.emailDelivery.error = error.message || "Email sending failed";
  }

  await mail.save();
};

export const createMail = catchAsync(async (req, res) => {
  const { to, subject, body, isDraft } = req.body;

  const draftStatus = parseBoolean(isDraft);
  const trimmedSubject = subject?.trim() || "";
  const trimmedBody = body?.trim() || "";

  const emailList = normalizeEmailList(to);
  const { recipients, toEmails } = await resolveRecipients(emailList);
  const attachments = await uploadAttachments(req.files);

  if (!draftStatus && toEmails.length === 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "At least one recipient email is required"
    );
  }

  if (!draftStatus && !trimmedSubject && !trimmedBody && attachments.length === 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Mail must contain subject, body, or attachment"
    );
  }

  const mail = await Mail.create({
    from: req.user._id,
    to: recipients,
    toEmails,
    subject: trimmedSubject,
    body: trimmedBody,
    isDraft: draftStatus,
    attachments,
    isReadBy: [req.user._id],
    emailDelivery: draftStatus
      ? { status: "pending", error: "", sentAt: null }
      : { status: "pending", error: "", sentAt: null },
  });

  if (!draftStatus) {
    await sendMailAndUpdateDelivery({
      mail,
      toEmails,
      subject: trimmedSubject,
      body: trimmedBody,
      attachments,
    });
  }

  const populatedMail = await Mail.findById(mail._id)
    .populate("from", "name email profileImage")
    .populate("to", "name email profileImage");

  if (!draftStatus && mail.to.length) {
    await createNotifications({
      recipients: mail.to.map((recipientId) => recipientId.toString()),
      sender: req.user._id,
      type: "mail",
      title: `New mail from ${req.user.name}`,
      body: buildMailNotificationBody({
        subject: trimmedSubject,
        body: trimmedBody,
      }),
      link: `/mail/${mail._id}`,
      reference: mail._id,
      referenceModel: "Mail",
      metadata: {
        subject: trimmedSubject,
      },
    });
  }

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: draftStatus
      ? "Draft saved successfully"
      : populatedMail.emailDelivery?.status === "sent"
      ? "Mail sent successfully"
      : "Mail saved, but real email delivery failed",
    data: populatedMail,
  });
});

export const getMails = catchAsync(async (req, res) => {
  const userId = req.user._id;
  const { type = "inbox", search = "", page = 1, limit = 10 } = req.query;

  const query = {
    deletedBy: { $ne: userId },
  };

  if (type === "inbox") {
    query.to = userId;
    query.isDraft = false;
    query.archivedBy = { $ne: userId };
    query.snoozedBy = { $not: { $elemMatch: { user_id: userId, until: { $gt: new Date() } } } };
  } else if (type === "sent") {
    query.from = userId;
    query.isDraft = false;
  } else if (type === "draft") {
    query.from = userId;
    query.isDraft = true;
  } else if (type === "starred") {
    query.isDraft = false;
    query.isStarredBy = userId;
    query.$or = [{ from: userId }, { to: userId }];
  } else if (['archive', 'snoozed', 'trash', 'labels'].includes(type)) {
    query.$or = [{ from: userId }, { to: userId }];
    if (type === 'archive') query.archivedBy = userId;
    if (type === 'snoozed') query.snoozedBy = { $elemMatch: { user_id: userId, until: { $gt: new Date() } } };
    if (type === 'trash') query.deletedBy = userId;
    if (type === 'labels') {
      if (!['Customers', 'Team', 'Finance', 'Marketing'].includes(req.query.label)) throw new AppError(400, 'Choose a valid mail label');
      query.labels = { $elemMatch: { user_id: userId, name: req.query.label } };
    }
  } else {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid mail type");
  }

  if (search?.trim()) {
    const searchRegex = new RegExp(String(search).trim().slice(0, 150).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), "i");

    query.$and = [
      ...(query.$and || []),
      {
        $or: [
          { subject: searchRegex },
          { body: searchRegex },
          { toEmails: searchRegex },
        ],
      },
    ];
  }

  const parsedPage = Math.max(1, Math.floor(Number(page) || 1)), parsedLimit = Math.min(100, Math.max(1, Math.floor(Number(limit) || 25)));
  const skip = (parsedPage - 1) * parsedLimit;

  const mails = await Mail.find(query)
    .populate("from", "name email profileImage")
    .populate("to", "name email profileImage")
    .sort({ updatedAt: -1, createdAt: -1 })
    .skip(skip)
    .limit(parsedLimit);

  const total = await Mail.countDocuments(query);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `${type} mails retrieved successfully`,
    data: {
      mails,
      pagination: {
        page: parsedPage,
        limit: parsedLimit,
        total,
        totalPages: Math.ceil(total / parsedLimit),
      },
    },
  });
});

export const getSingleMail = catchAsync(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid mail id");
  }

  const mail = await Mail.findOne({
    _id: id,
    deletedBy: { $ne: req.user._id },
  })
    .populate("from", "name email profileImage")
    .populate("to", "name email profileImage");

  if (!mail) {
    throw new AppError(httpStatus.NOT_FOUND, "Mail not found");
  }

  const userId = req.user._id.toString();
  const isSender = mail.from?._id?.toString() === userId;
  const isRecipient = mail.to.some((user) => user._id.toString() === userId);

  if (!isSender && !isRecipient) {
    throw new AppError(httpStatus.FORBIDDEN, "Unauthorized");
  }

  const alreadyRead = mail.isReadBy.some((user) => user.toString() === userId);

  if (!alreadyRead) {
    mail.isReadBy.push(req.user._id);
    await mail.save();
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Mail retrieved successfully",
    data: mail,
  });
});

export const updateMail = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { to, subject, body, isDraft, markAsRead } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid mail id");
  }

  const mail = await Mail.findById(id);

  if (!mail) {
    throw new AppError(httpStatus.NOT_FOUND, "Mail not found");
  }

  const userId = req.user._id.toString();
  const { isSender, isRecipient } = checkMailAccess(mail, userId);

  if (!isSender && !isRecipient) {
    throw new AppError(httpStatus.FORBIDDEN, "Unauthorized");
  }

  if (req.body.action !== undefined) {
    const { action } = req.body;
    if (!['archive', 'unarchive', 'snooze', 'unsnooze', 'restore', 'label'].includes(action)) throw new AppError(400, 'Unknown mailbox action');
    if (action === 'archive') { if (!mail.archivedBy.some(id => String(id) === userId)) mail.archivedBy.push(req.user._id); }
    if (action === 'unarchive') mail.archivedBy = mail.archivedBy.filter(id => String(id) !== userId);
    if (action === 'restore') mail.deletedBy = mail.deletedBy.filter(id => String(id) !== userId);
    if (action === 'snooze') {
      const until = new Date(req.body.until);
      if (!Number.isFinite(until.getTime()) || until <= new Date() || until > new Date(Date.now() + 366 * 86400000)) throw new AppError(400, 'Snooze date must be in the next year');
      mail.snoozedBy = [...mail.snoozedBy.filter(row => String(row.user_id) !== userId), { user_id: req.user._id, until }];
    }
    if (action === 'unsnooze') mail.snoozedBy = mail.snoozedBy.filter(row => String(row.user_id) !== userId);
    if (action === 'label') {
      if (!['Customers', 'Team', 'Finance', 'Marketing'].includes(req.body.label)) throw new AppError(400, 'Choose a valid mail label');
      const exists = mail.labels.some(row => String(row.user_id) === userId && row.name === req.body.label);
      mail.labels = exists ? mail.labels.filter(row => String(row.user_id) !== userId || row.name !== req.body.label) : [...mail.labels, { user_id: req.user._id, name: req.body.label }];
    }
    await mail.save(); return sendResponse(res, { statusCode: 200, success: true, message: 'Mailbox updated', data: mail });
  }
  if (markAsRead !== undefined) {
    const alreadyRead = mail.isReadBy.some((user) => user.toString() === userId);

    if (parseBoolean(markAsRead) && !alreadyRead) {
      mail.isReadBy.push(req.user._id);
    }
    if (!parseBoolean(markAsRead)) mail.isReadBy = mail.isReadBy.filter(id => String(id) !== userId);
    await mail.save();

    return sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: parseBoolean(markAsRead) ? "Mail marked as read successfully" : "Mail marked as unread successfully",
      data: mail,
    });
  }

  if (!isSender) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Only the sender can update this mail"
    );
  }

  if (!mail.isDraft) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Only draft mail can be updated"
    );
  }

  if (to !== undefined) {
    const emailList = normalizeEmailList(to);
    const { recipients, toEmails } = await resolveRecipients(emailList);
    mail.to = recipients;
    mail.toEmails = toEmails;
  }

  if (subject !== undefined) {
    mail.subject = subject?.trim() || "";
  }

  if (body !== undefined) {
    mail.body = body?.trim() || "";
  }

  if (req.files?.length) {
    const attachments = await uploadAttachments(req.files);
    mail.attachments = [...(mail.attachments || []), ...attachments];
  }

  const nextDraftStatus =
    isDraft !== undefined ? parseBoolean(isDraft) : mail.isDraft;

  mail.isDraft = nextDraftStatus;

  if (!mail.isDraft && (!mail.toEmails || mail.toEmails.length === 0)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "At least one recipient email is required"
    );
  }

  if (
    !mail.isDraft &&
    !mail.subject?.trim() &&
    !mail.body?.trim() &&
    (!mail.attachments || mail.attachments.length === 0)
  ) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Mail must contain subject, body, or attachment"
    );
  }

  await mail.save();

  if (!mail.isDraft) {
    await sendMailAndUpdateDelivery({
      mail,
      toEmails: mail.toEmails,
      subject: mail.subject,
      body: mail.body,
      attachments: mail.attachments,
    });
  }

  const updatedMail = await Mail.findById(mail._id)
    .populate("from", "name email profileImage")
    .populate("to", "name email profileImage");

  if (!updatedMail.isDraft && updatedMail.to.length) {
    await createNotifications({
      recipients: updatedMail.to.map((recipient) => recipient._id.toString()),
      sender: req.user._id,
      type: "mail",
      title: `New mail from ${req.user.name}`,
      body: buildMailNotificationBody({
        subject: updatedMail.subject,
        body: updatedMail.body,
      }),
      link: `/mail/${updatedMail._id}`,
      reference: updatedMail._id,
      referenceModel: "Mail",
      metadata: {
        subject: updatedMail.subject || "",
      },
    });
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: updatedMail.isDraft
      ? "Draft updated successfully"
      : updatedMail.emailDelivery?.status === "sent"
      ? "Draft sent successfully"
      : "Draft saved, but real email delivery failed",
    data: updatedMail,
  });
});

export const toggleStarMail = catchAsync(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid mail id");
  }

  const mail = await Mail.findById(id);

  if (!mail) {
    throw new AppError(httpStatus.NOT_FOUND, "Mail not found");
  }

  const userId = req.user._id.toString();
  const { isSender, isRecipient } = checkMailAccess(mail, userId);

  if (!isSender && !isRecipient) {
    throw new AppError(httpStatus.FORBIDDEN, "Unauthorized");
  }

  const alreadyStarred = mail.isStarredBy.some(
    (user) => user.toString() === userId
  );

  if (alreadyStarred) {
    mail.isStarredBy = mail.isStarredBy.filter(
      (user) => user.toString() !== userId
    );
  } else {
    mail.isStarredBy.push(req.user._id);
  }

  await mail.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: alreadyStarred
      ? "Mail unstarred successfully"
      : "Mail starred successfully",
    data: mail,
  });
});

export const deleteMail = catchAsync(async (req, res) => {
  const { id } = req.params;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid mail id");
  }

  const mail = await Mail.findById(id);

  if (!mail) {
    throw new AppError(httpStatus.NOT_FOUND, "Mail not found");
  }

  const userId = req.user._id.toString();
  const { isSender, isRecipient } = checkMailAccess(mail, userId);

  if (!isSender && !isRecipient) {
    throw new AppError(httpStatus.FORBIDDEN, "Unauthorized");
  }

  const alreadyDeleted = mail.deletedBy.some(
    (user) => user.toString() === userId
  );

  if (alreadyDeleted) {
    throw new AppError(httpStatus.BAD_REQUEST, "Mail already deleted");
  }

  mail.deletedBy.push(req.user._id);
  await mail.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Mail deleted successfully",
    data: null,
  });
});

export const mailAction = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { type, to, subject, body } = req.body;

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid mail id");
  }

  const originalMail = await Mail.findById(id)
    .populate("from", "name email profileImage")
    .populate("to", "name email profileImage");

  if (!originalMail) {
    throw new AppError(httpStatus.NOT_FOUND, "Original mail not found");
  }

  const userId = req.user._id.toString();
  const userEmail = req.user.email?.toLowerCase?.() || "";

  const isSender = originalMail.from?._id?.toString() === userId;
  const isRecipient = originalMail.to.some(
    (user) => user._id.toString() === userId
  );

  const isExternalRecipient = (originalMail.toEmails || []).some(
    (email) => email.toLowerCase() === userEmail
  );

  if (!isSender && !isRecipient && !isExternalRecipient) {
    throw new AppError(httpStatus.FORBIDDEN, "Unauthorized");
  }

  if (!["reply", "forward"].includes(type)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Action type must be reply or forward"
    );
  }

  const attachments = await uploadAttachments(req.files);
  let recipients = [];
  let toEmails = [];
  let finalSubject = subject?.trim() || "";
  let finalBody = body?.trim() || "";

  if (type === "reply") {
    if (!originalMail.from?.email) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "Original sender email not found"
      );
    }

    recipients = originalMail.from?._id ? [originalMail.from._id] : [];
    toEmails = [originalMail.from.email.toLowerCase()];
    finalSubject = finalSubject || `Re: ${originalMail.subject || ""}`;
  }

  if (type === "forward") {
    const emailList = normalizeEmailList(to);
    const recipientData = await resolveRecipients(emailList);
    recipients = recipientData.recipients;
    toEmails = recipientData.toEmails;

    if (!toEmails.length) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "At least one valid recipient email is required for forwarding"
      );
    }

    finalSubject = finalSubject || `Fwd: ${originalMail.subject || ""}`;
    finalBody =
      finalBody ||
      `---------- Forwarded message ----------
From: ${originalMail.from?.email || ""}
Subject: ${originalMail.subject || ""}
${originalMail.body || ""}`;
  }

  const newMail = await Mail.create({
    from: req.user._id,
    to: recipients,
    toEmails,
    subject: finalSubject,
    body: finalBody,
    isDraft: false,
    attachments,
    isReadBy: [req.user._id],
    emailDelivery: {
      status: "pending",
      error: "",
      sentAt: null,
    },
  });

  await sendMailAndUpdateDelivery({
    mail: newMail,
    toEmails,
    subject: finalSubject,
    body: finalBody,
    attachments,
    originalMail,
    type,
  });

  const populatedMail = await Mail.findById(newMail._id)
    .populate("from", "name email profileImage")
    .populate("to", "name email profileImage");

  if (newMail.to.length) {
    await createNotifications({
      recipients: newMail.to.map((recipientId) => recipientId.toString()),
      sender: req.user._id,
      type: "mail",
      title:
        type === "reply"
          ? `New reply from ${req.user.name}`
          : `Forwarded mail from ${req.user.name}`,
      body: buildMailNotificationBody({
        subject: finalSubject,
        body: finalBody,
      }),
      link: `/mail/${newMail._id}`,
      reference: newMail._id,
      referenceModel: "Mail",
      metadata: {
        actionType: type,
        subject: finalSubject,
      },
    });
  }

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message:
      populatedMail.emailDelivery?.status === "sent"
        ? type === "reply"
          ? "Reply sent successfully"
          : "Mail forwarded successfully"
        : type === "reply"
        ? "Reply saved, but real email delivery failed"
        : "Forward saved, but real email delivery failed",
    data: populatedMail,
  });
});

export const getUnreadCount = catchAsync(async (req, res) => {
  const userId = req.user._id;

  const count = await Mail.countDocuments({
    to: userId,
    isDraft: false,
    deletedBy: { $ne: userId },
    isReadBy: { $ne: userId },
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Unread mail count retrieved successfully",
    data: {
      unreadCount: count,
    },
  });
});
