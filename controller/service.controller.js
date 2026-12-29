import mongoose from "mongoose";
import httpStatus from "http-status";
import Service from "../model/service.model.js";
import User from "../model/user.model.js";
import Employee from "../model/employee.model.js";
import { assertPermission } from "../utils/novyaPermissions.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

// Whose services a caller may read: null means all (platform administrators only).
const readableOwner = async (user) => {
  if (user.role === "business_owner") return user._id;
  if (user.role === "employee") {
    const employee = await Employee.findOne({ userId: user._id }).select("owner_id").lean();
    if (employee?.owner_id) return employee.owner_id;
  }
  if (user.role === "admin") {
    await assertPermission(user, "platform.administer");
    return null;
  }
  throw new AppError(httpStatus.FORBIDDEN, "You do not have access to these services");
};

const findServiceOrFail = async (id) => {
  if (!isValidObjectId(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid service id");
  }

  const service = await Service.findById(id).populate(
    "owner_id",
    "name email"
  );

  if (!service) {
    throw new AppError(httpStatus.NOT_FOUND, "Service not found");
  }

  return service;
};

// =========================
// CREATE: business_owner only
// =========================
export const createService = catchAsync(async (req, res) => {
  if (req.user.role !== "business_owner") {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Only business owners can create services"
    );
  }

  const { name, description, duration, price, isActive } = req.body;

  if (!name || !name.trim()) {
    throw new AppError(httpStatus.BAD_REQUEST, "Service name is required");
  }

  const trimmedName = name.trim();

  const existing = await Service.findOne({
    owner_id: req.user._id,
    name: trimmedName,
  });

  if (existing) {
    throw new AppError(
      httpStatus.CONFLICT,
      "You already have a service with this name"
    );
  }

  const service = await Service.create({
    name: trimmedName,
    description: description?.trim() || "",
    duration: duration !== undefined ? Number(duration) : 60,
    price: price !== undefined ? Number(price) : 0,
    isActive: typeof isActive === "boolean" ? isActive : true,
    owner_id: req.user._id,
  });

  const result = await Service.findById(service._id).populate(
    "owner_id",
    "name email"
  );

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Service created successfully",
    data: result,
  });
});

// =========================
// GET ALL: all roles
// =========================
export const getAllServices = catchAsync(async (req, res) => {
  const {
    search = "",
    isActive,
    owner,
    page = 1,
    limit = 50,
  } = req.query;

  const filter = {};

  const scope = await readableOwner(req.user);
  if (scope) {
    filter.owner_id = scope;
  } else if (owner && isValidObjectId(owner)) {
    filter.owner_id = owner;
  }

  if (search) {
    filter.$or = [
      { name: { $regex: search, $options: "i" } },
      { description: { $regex: search, $options: "i" } },
    ];
  }

  if (typeof isActive !== "undefined" && isActive !== "") {
    filter.isActive = isActive === "true" || isActive === true;
  }

  const skip = (Number(page) - 1) * Number(limit);

  const [services, total] = await Promise.all([
    Service.find(filter)
      .populate("owner_id", "name email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Service.countDocuments(filter),
  ]);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Services retrieved successfully",
    data: services,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
    },
  });
});

// =========================
// GET BY ID: all roles
// =========================
export const getServiceById = catchAsync(async (req, res) => {
  const { id } = req.params;
  const service = await findServiceOrFail(id);

  const scope = await readableOwner(req.user);
  if (scope && String(service.owner_id?._id || service.owner_id) !== String(scope)) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You can only view services from your own shop"
    );
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Service retrieved successfully",
    data: service,
  });
});

// =========================
// UPDATE: all roles
// =========================
export const updateService = catchAsync(async (req, res) => {
  const { id } = req.params;
  const service = await findServiceOrFail(id);

  if (
    req.user.role === "business_owner" &&
    service.owner_id?._id?.toString() !== req.user._id.toString()
  ) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You can only update services from your own shop"
    );
  }

  const { name, description, duration, price, isActive } = req.body;

  if (typeof name === "string") {
    const trimmedName = name.trim();
    if (!trimmedName) {
      throw new AppError(httpStatus.BAD_REQUEST, "Service name cannot be empty");
    }

    if (trimmedName !== service.name) {
      const duplicate = await Service.findOne({
        _id: { $ne: service._id },
        owner_id: service.owner_id?._id || service.owner_id,
        name: trimmedName,
      });

      if (duplicate) {
        throw new AppError(
          httpStatus.CONFLICT,
          "Another service with this name already exists for this owner"
        );
      }
    }

    service.name = trimmedName;
  }

  if (typeof description === "string") {
    service.description = description.trim();
  }

  if (typeof duration !== "undefined") {
    service.duration = Number(duration);
  }

  if (typeof price !== "undefined") {
    service.price = Number(price);
  }

  if (typeof isActive === "boolean") {
    service.isActive = isActive;
  }

  await service.save();

  const result = await Service.findById(service._id).populate(
    "owner_id",
    "name email"
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Service updated successfully",
    data: result,
  });
});

// =========================
// DELETE: all roles
// =========================
export const deleteService = catchAsync(async (req, res) => {
  const { id } = req.params;
  const service = await findServiceOrFail(id);

  if (
    req.user.role === "business_owner" &&
    service.owner_id?._id?.toString() !== req.user._id.toString()
  ) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You can only delete services from your own shop"
    );
  }

  await Service.findByIdAndDelete(service._id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Service deleted successfully",
    data: { _id: service._id },
  });
});
