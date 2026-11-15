import httpStatus from "http-status";
import Contact from "../model/contact.model.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../errors/AppError.js";
import sendResponse from "../utils/sendResponse.js";

export const createContactMessage = catchAsync(async (req, res) => {
  const { firstName, lastName, workEmail, company, message } = req.body;

  if (!firstName || !lastName || !workEmail || !company || !message) {
    throw new AppError(httpStatus.BAD_REQUEST, "All fields are required");
  }

  const contact = await Contact.create({
    firstName,
    lastName,
    workEmail,
    company,
    message,
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Message sent successfully",
    data: contact,
  });
});

export const getAllContactMessages = catchAsync(async (req, res) => {
  const contacts = await Contact.find().sort({ createdAt: -1 });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Contact messages retrieved successfully",
    data: contacts,
  });
});

export const getSingleContactMessage = catchAsync(async (req, res) => {
  const contact = await Contact.findById(req.params.id);

  if (!contact) {
    throw new AppError(httpStatus.NOT_FOUND, "Contact message not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Contact message retrieved successfully",
    data: contact,
  });
});

export const updateContactMessageStatus = catchAsync(async (req, res) => {
  const { status } = req.body;

  if (!["new", "read", "replied", "closed"].includes(status)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid status");
  }

  const contact = await Contact.findByIdAndUpdate(
    req.params.id,
    { status },
    { returnDocument: 'after' }
  );

  if (!contact) {
    throw new AppError(httpStatus.NOT_FOUND, "Contact message not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Contact status updated successfully",
    data: contact,
  });
});

export const deleteContactMessage = catchAsync(async (req, res) => {
  const contact = await Contact.findByIdAndDelete(req.params.id);

  if (!contact) {
    throw new AppError(httpStatus.NOT_FOUND, "Contact message not found");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Contact message deleted successfully",
    data: null,
  });
});    