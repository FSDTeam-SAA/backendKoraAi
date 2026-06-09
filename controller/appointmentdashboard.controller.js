import mongoose from "mongoose";
import httpStatus from "http-status";
import Appointment from "../model/appointment.model.js";
import Customer from "../model/customer.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";

export const createAppointment = catchAsync(async (req, res) => {
  const { customer_id, employees_id, services, date_time, duration, notes } = req.body;
  const userId = req.user._id;
  const userRole = req.user.role;

 
  if (!customer_id || !employees_id || !services || !date_time) {
    throw new AppError(httpStatus.BAD_REQUEST, "Required fields: customer_id, employees_id, services, date_time must be provided");
  }

  
  if (!mongoose.Types.ObjectId.isValid(customer_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid customer ID");
  }

  
  const customer = await Customer.findById(customer_id);
  if (!customer) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found");
  }

  
  const totalPrice = services?.reduce((sum, service) => sum + (service.price || 0), 0) || 0;

  
  const appointment = await Appointment.create({
    owner_id: userId,
    customer_id,
    employees_id,
    services,
    date_time: new Date(date_time),
    duration,
    totalPrice,
    notes: notes?.trim()
  });

  
  await Customer.findByIdAndUpdate(customer_id, {
    $inc: { totalAppointments: 1 },
    lastAppointment: new Date(date_time)
  });

  
  const populatedAppointment = await Appointment.findById(appointment._id)
    .populate("customer_id", "name phone profileImage")
    .populate("employees_id", "name profileImage");

  
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Appointment created successfully",
    data: populatedAppointment
  });
});

export const getAllAppointments = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status, employees_id, startDate, endDate } = req.query;
  const userId = req.user._id;
  const userRole = req.user.role;


  const filter = {};
  
  
  if (userRole === "business_owner") {
    filter.owner_id = userId;
  }
  if (userRole === "employee") {
    filter.employees_id = userId;
  }
  
  if (status) {
    filter.status = status;
  }
  if (employees_id) {
    if (!mongoose.Types.ObjectId.isValid(employees_id)) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
    }
    filter.employees_id = employees_id;
  }
  if (startDate && endDate) {
    filter.date_time = {
      $gte: new Date(startDate),
      $lte: new Date(endDate)
    };
  }

  // Calculate pagination
  const skip = (Number(page) - 1) * Number(limit);

  console.log("Filter for fetching appointments:", filter);

  // Fetch appointments and total count in parallel
  const [appointments, total] = await Promise.all([
    Appointment.find(filter)
      .populate("customer_id", "name phone profileImage")
      .populate("employees_id", "name profileImage")
      .sort({ date_time: 1 })
      .skip(skip)
      .limit(Number(limit)),
    Appointment.countDocuments(filter)
  ]);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Appointments fetched successfully",
    data: appointments,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit)
    }
  });
});

export const getAppointmentById = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid appointment ID");
  }

  // Find appointment with populated data
  const appointment = await Appointment.findById(id)
    .populate("customer_id", "name phone email profileImage")
    .populate("employees_id", "name profileImage")
    .populate("owner_id", "name email");

  // Check if appointment exists
  if (!appointment) {
    throw new AppError(httpStatus.NOT_FOUND, "Appointment not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Appointment fetched successfully",
    data: appointment
  });
});

export const updateAppointment = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = { ...req.body };

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid appointment ID");
  }

  // Recalculate total price if services are updated
  if (updateData.services) {
    updateData.totalPrice = updateData.services.reduce((sum, service) => sum + (service.price || 0), 0);
  }

  // Trim string fields if present
  if (updateData.notes) {
    updateData.notes = updateData.notes.trim();
  }
  if (updateData.date_time) {
    updateData.date_time = new Date(updateData.date_time);
  }

  // Update appointment
  const appointment = await Appointment.findByIdAndUpdate(
    id,
    updateData,
    { new: true, runValidators: true }
  );

  // Check if appointment exists
  if (!appointment) {
    throw new AppError(httpStatus.NOT_FOUND, "Appointment not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Appointment updated successfully",
    data: appointment
  });
});

export const cancelAppointment = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid appointment ID");
  }

  // Cancel appointment
  const appointment = await Appointment.findByIdAndUpdate(
    id,
    { status: "cancelled" },
    { new: true }
  );

  // Check if appointment exists
  if (!appointment) {
    throw new AppError(httpStatus.NOT_FOUND, "Appointment not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Appointment cancelled successfully",
    data: appointment
  });
});

export const rescheduleAppointment = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { date_time, employees_id } = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid appointment ID");
  }

  // Validate required fields
  if (!date_time) {
    throw new AppError(httpStatus.BAD_REQUEST, "New date and time are required");
  }

  // Reschedule appointment
  const appointment = await Appointment.findByIdAndUpdate(
    id,
    {
      date_time: new Date(date_time),
      employees_id: employees_id || undefined,
      status: "pending"
    },
    { new: true }
  );

  // Check if appointment exists
  if (!appointment) {
    throw new AppError(httpStatus.NOT_FOUND, "Appointment not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Appointment rescheduled successfully",
    data: appointment
  });
});

export const confirmAppointment = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid appointment ID");
  }

  // Confirm appointment
  const appointment = await Appointment.findByIdAndUpdate(
    id,
    { status: "confirmed" },
    { new: true }
  );

  // Check if appointment exists
  if (!appointment) {
    throw new AppError(httpStatus.NOT_FOUND, "Appointment not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Appointment confirmed successfully",
    data: appointment
  });
});

export const getAppointmentsByEmployee = catchAsync(async (req, res) => {
  const { employeeId } = req.params;
  const { startDate, endDate } = req.query;

  // Validate employee ID
  if (!mongoose.Types.ObjectId.isValid(employeeId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Build filter object
  const filter = { employees_id: employeeId };
  
  if (startDate && endDate) {
    filter.date_time = {
      $gte: new Date(startDate),
      $lte: new Date(endDate)
    };
  }

  // Fetch appointments
  const appointments = await Appointment.find(filter)
    .populate("customer_id", "name phone")
    .sort({ date_time: 1 });

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employee appointments fetched successfully",
    data: appointments,
    meta: {
      total: appointments.length
    }
  });
});

export const getAppointmentsByCustomer = catchAsync(async (req, res) => {
  const { customerId } = req.params;

  // Validate customer ID
  if (!mongoose.Types.ObjectId.isValid(customerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid customer ID");
  }

  // Check if customer exists
  const customer = await Customer.findById(customerId);
  if (!customer) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found");
  }

  // Fetch appointments
  const appointments = await Appointment.find({ customer_id: customerId })
    .populate("employees_id", "name profileImage")
    .sort({ date_time: -1 });

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Customer appointments fetched successfully",
    data: appointments,
    meta: {
      total: appointments.length
    }
  });
});

export const getTodayAppointments = catchAsync(async (req, res) => {
  const userId = req.user._id;
  const userRole = req.user.role;

  // Calculate today's date range
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  
  const todayEnd = new Date();
  todayEnd.setHours(23, 59, 59, 999);

  // Build filter object
  const filter = {
    date_time: {
      $gte: todayStart,
      $lte: todayEnd
    }
  };

  // Role-based filtering
  if (userRole === "business_owner") {
    filter.owner_id = userId;
  }
  if (userRole === "employee") {
    filter.employees_id = userId;
  }

  // Fetch today's appointments
  const appointments = await Appointment.find(filter)
    .populate("customer_id", "name phone profileImage")
    .populate("employees_id", "name profileImage")
    .sort({ date_time: 1 });

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Today's appointments fetched successfully",
    data: appointments,
    meta: {
      total: appointments.length,
      date: new Date().toISOString().split('T')[0]
    }
  });
});