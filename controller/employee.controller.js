import mongoose from "mongoose";
import httpStatus from "http-status";
import User from "../model/user.model.js";
import Employee from "../model/employee.model.js";
import Appointment from "../model/appointment.model.js";
import Attendance from "../model/attendance.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { employeeWelcomeTemplate, sendEmail } from "../utils/sendEmail.js";

const EMPLOYEE_STATUSES = ["working", "on_break", "on_leave", "off"];
const ACTIVE_EMPLOYEE_STATUSES = ["working", "on_break"];
const APPOINTMENT_ACTIVE_STATUSES = ["upcoming", "rescheduled", "started", "ongoing"];
const APPOINTMENT_NON_CANCELLED_STATUSES = [
  "upcoming",
  "rescheduled",
  "started",
  "ongoing",
  "completed",
  "no_show",
];

const buildTimeOnDate = (dateValue, timeString) => {
  const date = new Date(dateValue);
  const [hours, minutes] = String(timeString || "00:00")
    .split(":")
    .map((value) => Number(value));

  date.setHours(hours || 0, minutes || 0, 0, 0);
  return date;
};

export const createEmployee = catchAsync(async (req, res) => {
  const { name, email, password, phoneNumber, position, workingHours, daysOff } = req.body;
  const userId = req.user._id;

  
  if (!name || !email || !password || !phoneNumber) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: name, email, password, and phoneNumber must be provided"
    );
  }

  
  const existingUser = await User.findByEmail(email);
  if (existingUser) {
    throw new AppError(httpStatus.CONFLICT, "Email already registered");
  }


  const user = new User({
    name: name.trim(),
    email: email.toLowerCase().trim(),
    password,
    phoneNumber: phoneNumber.trim(),
    role: "employee",
    addedBy: userId,
    businessOwnerId: userId,
    verificationInfo: {
      verified: true,
    },
  });

  await user.save();


  const employee = await Employee.create({
    userId: user._id,
    owner_id: userId,
    position: position || "Barber",
    workingHours: workingHours || { start: "09:00", end: "18:00" },
    daysOff: daysOff || ["sunday"],
    status: "working"
  });

  // Send the login credentials to the employee's email.
  // Do not fail employee creation if the email cannot be sent.
  try {
    await sendEmail(
      user.email,
      "Welcome to KoraAI Team",
      employeeWelcomeTemplate({
        employeeName: user.name,
        email: user.email,
        password,
        position: employee.position,
        ownerName: req.user.name,
        loginUrl: process.env.FRONTEND_URL || "http://localhost:3001",
      })
    );
  } catch (error) {
    console.error("Failed to send employee welcome email:", error?.message);
  }


  const populatedEmployee = await Employee.findById(employee._id)
    .populate("userId", "name email phoneNumber profileImage");

  
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Employee created successfully",
    data: populatedEmployee
  });
});

export const getAllEmployees = catchAsync(async (req, res) => {
  const { page = 1, limit = 10, status, search } = req.query;
  const userId = req.user._id;

  const filter = { owner_id: userId };

  if (status) {
    if (!EMPLOYEE_STATUSES.includes(status)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Status must be one of: ${EMPLOYEE_STATUSES.join(", ")}`
      );
    }
    filter.status = status;
  }

  if (search) {
    const regex = { $regex: search.trim(), $options: "i" };
    const matchingUsers = await User.find({
      businessOwnerId: userId,
      role: "employee",
      name: regex,
    }).select("_id");
    filter.$or = [
      { userId: { $in: matchingUsers.map((u) => u._id) } },
      { position: regex },
    ];
  }

  const skip = (Number(page) - 1) * Number(limit);

  // Fetch employees and total count in parallel
  const [employees, total] = await Promise.all([
    Employee.find(filter)
      .populate("userId", "name email phoneNumber profileImage")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(Number(limit)),
    Employee.countDocuments(filter)
  ]);

  // Calculate summary statistics
  const summary = {
    totalEmployees: total,
    activeEmployees: employees.filter((employee) =>
      ACTIVE_EMPLOYEE_STATUSES.includes(employee.status)
    ).length,
    totalAppointments: employees.reduce(
      (sum, employee) => sum + (employee.totalAppointments || 0),
      0
    ),
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employees fetched successfully",
    data: employees,
    meta: {
      total,
      page: Number(page),
      limit: Number(limit),
      totalPages: Math.ceil(total / Number(limit)),
      summary
    }
  });
});

// Business owner: live attendance for the whole team (today by default)
const formatAttendanceWorkedTime = (minutes) => {
  const total = minutes || 0;
  const hours = Math.floor(total / 60);
  const rem = total % 60;
  if (hours > 0 && rem > 0) return `${hours}h ${rem}m`;
  if (hours > 0) return `${hours}h`;
  return `${rem}m`;
};

export const getTeamAttendance = catchAsync(async (req, res) => {
  const ownerId = req.user._id;
  const date = req.query.date || new Date().toISOString().split("T")[0];

  const employees = await Employee.find({ owner_id: ownerId })
    .populate("userId", "name profileImage")
    .select("userId position status");

  const userIds = employees.map((employee) => employee.userId?._id).filter(Boolean);

  const records = await Attendance.find({
    userId: { $in: userIds },
    date,
  });

  const byUser = {};
  records.forEach((record) => {
    byUser[String(record.userId)] = record;
  });

  const data = employees.map((employee) => {
    const record = byUser[String(employee.userId?._id)] || null;

    return {
      employeeId: employee._id,
      userId: employee.userId?._id || null,
      name: employee.userId?.name || "Employee",
      profileImage: employee.userId?.profileImage || null,
      position: employee.position,
      status: employee.status,
      attendance: record
        ? {
            date: record.date,
            checkInTime: record.checkInTime,
            checkOutTime: record.checkOutTime,
            totalWorkedTime: formatAttendanceWorkedTime(record.totalWorkedMinutes),
            isActiveSession: record.isActiveSession,
          }
        : null,
    };
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Team attendance fetched",
    data,
    meta: {
      date,
      totalEmployees: employees.length,
      checkedIn: data.filter((item) => item.attendance?.checkInTime).length,
      activeNow: data.filter((item) => item.attendance?.isActiveSession).length,
    },
  });
});

export const getEmployeeById = catchAsync(async (req, res) => {
  const { id } = req.params;

 
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

 
  const employee = await Employee.findById(id)
    .populate("userId", "name email phoneNumber profileImage");

  
  if (!employee) {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  const upcomingAppointments = await Appointment.countDocuments({
    employee: employee.userId,
    appointmentDate: { $gte: new Date() },
    status: { $in: APPOINTMENT_ACTIVE_STATUSES }
  });

  
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employee fetched successfully",
    data: {
      ...employee.toObject(),
      upcomingAppointments
    }
  });
});

export const updateEmployee = catchAsync(async (req, res) => {
  const { id } = req.params;
  // Who the record belongs to (userId, owner_id) and its performance figures can never be set from the request.
  const editable = ["position", "status", "workingHours", "daysOff", "koraGoAccess", "last_working_date", "name", "email", "phoneNumber"];
  const updateData = Object.fromEntries(editable.filter((key) => req.body?.[key] !== undefined).map((key) => [key, req.body[key]]));

  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Sanitize update data
  if (updateData.position) {
    updateData.position = updateData.position.trim();
  }
  if (updateData.workingHours) {
    validateWorkingHours(updateData.workingHours);
  }
  if (updateData.daysOff && Array.isArray(updateData.daysOff)) {
    const validDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
    const invalidDays = updateData.daysOff.filter(day => !validDays.includes(day.toLowerCase()));
    if (invalidDays.length > 0) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Invalid days: ${invalidDays.join(", ")}`
      );
    }
    updateData.daysOff = updateData.daysOff.map(day => day.toLowerCase());
  }

  // Update employee
  const employee = await Employee.findByIdAndUpdate(
    id,
    updateData,
    { returnDocument: 'after', runValidators: true }
  ).populate("userId", "name email phoneNumber profileImage");

  // Check if employee exists
  if (!employee) {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  // If user data needs update, handle separately
  if (updateData.name || updateData.email || updateData.phoneNumber) {
    const userUpdate = {};
    if (updateData.name) userUpdate.name = updateData.name.trim();
    if (updateData.email) userUpdate.email = updateData.email.toLowerCase().trim();
    if (updateData.phoneNumber) userUpdate.phoneNumber = updateData.phoneNumber.trim();
    
    await User.findByIdAndUpdate(employee.userId, userUpdate);
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employee updated successfully",
    data: employee
  });
});

// Helper function to validate working hours
const validateWorkingHours = (workingHours) => {
  if (!workingHours.start || !workingHours.end) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Working hours must include start and end time"
    );
  }
  
  const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
  if (!timeRegex.test(workingHours.start) || !timeRegex.test(workingHours.end)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Working hours must be in HH:MM format"
    );
  }
};

export const deleteEmployee = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Find employee
  const employee = await Employee.findById(id);
  if (!employee) {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  // Check for future appointments
  const futureAppointments = await Appointment.countDocuments({
    employee: employee.userId,
    appointmentDate: { $gte: new Date() },
    status: { $in: APPOINTMENT_ACTIVE_STATUSES }
  });

  if (futureAppointments > 0) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Cannot delete employee with ${futureAppointments} upcoming appointments. Reassign or cancel appointments first.`
    );
  }

  // Delete employee and associated user
  await User.findByIdAndDelete(employee.userId);
  await Employee.findByIdAndDelete(id);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employee deleted successfully",
    data: null
  });
});

export const getEmployeeSchedule = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { startDate, endDate } = req.query;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Find employee to get user ID
  const employee = await Employee.findById(id).populate(
    "userId",
    "name email phoneNumber profileImage"
  );
  if (!employee) {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  // Build date filter
  const filter = { employee: employee.userId._id };
  if (startDate && endDate) {
    filter.appointmentDate = {
      $gte: new Date(startDate),
      $lte: new Date(endDate)
    };
  } else {
    // Default to next 7 days
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const nextWeek = new Date();
    nextWeek.setDate(nextWeek.getDate() + 7);
    nextWeek.setHours(23, 59, 59, 999);

    filter.appointmentDate = {
      $gte: today,
      $lte: nextWeek
    };
  }

  // Fetch appointments — populate BOTH client (self-bookings) and customer (owner/staff-created)
  const appointments = await Appointment.find(filter)
    .populate("client", "name email phoneNumber profileImage")
    .populate("customer", "name email phone")
    .sort({ appointmentDate: 1, startTime: 1 });

  // Format schedule — prefer the customer record, fall back to the client (booking user)
  const schedule = appointments.map(app => ({
    id: app._id,
    customer: app.customer || app.client,
    service: app.service,
    date: app.appointmentDate,
    startTime: app.startTime,
    endTime: app.endTime,
    status: app.status,
    bookingNotes: app.bookingNotes,
    startedAt: app.startedAt,
    completedAt: app.completedAt,
  }));

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employee schedule fetched successfully",
    data: {
      employee: {
        id: employee._id,
        name: employee.userId?.name || "Unknown",
        position: employee.position
      },
      schedule,
      totalAppointments: appointments.length,
      dateRange: {
        start: startDate || new Date().toISOString(),
        end: endDate || new Date(Date.now() + 7 * 86400000).toISOString()
      }
    }
  });
});

export const updateEmployeeSchedule = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { workingHours, daysOff } = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Validate working hours if provided
  if (workingHours) {
    validateWorkingHours(workingHours);
  }

  // Validate days off if provided
  if (daysOff && Array.isArray(daysOff)) {
    const validDays = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
    const invalidDays = daysOff.filter(day => !validDays.includes(day.toLowerCase()));
    if (invalidDays.length > 0) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        `Invalid days: ${invalidDays.join(", ")}`
      );
    }
  }

  // Prepare update data
  const updateData = {};
  if (workingHours) updateData.workingHours = workingHours;
  if (daysOff) updateData.daysOff = daysOff.map(day => day.toLowerCase());

  // Update employee schedule
  const employee = await Employee.findByIdAndUpdate(
    id,
    updateData,
    { returnDocument: 'after', runValidators: true }
  );

  // Check if employee exists
  if (!employee) {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employee schedule updated successfully",
    data: {
      workingHours: employee.workingHours,
      daysOff: employee.daysOff
    }
  });
});

export const getEmployeePerformance = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Find employee
  const employee = await Employee.findById(id)
    .populate("userId", "name email profileImage");

  if (!employee) {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  const employeeUserId = employee.userId?._id;
  const currentMonth = new Date();
  currentMonth.setDate(1);
  currentMonth.setHours(0, 0, 0, 0);

  const [stats, monthlyAppointments] = await Promise.all([
    Appointment.aggregate([
      { $match: { employee: employeeUserId } },
      {
        $group: {
          _id: "$status",
          count: { $sum: 1 },
        }
      }
    ]),
    Appointment.countDocuments({
      employee: employeeUserId,
      appointmentDate: { $gte: currentMonth },
      status: { $in: APPOINTMENT_NON_CANCELLED_STATUSES },
    }),
  ]);

  const getStatusCount = (statusKey) =>
    stats.find((item) => item._id === statusKey)?.count || 0;

  const totalAppointments = stats.reduce((sum, item) => sum + item.count, 0);

  // Format statistics
  const performanceData = {
    employee: {
      id: employee._id,
      name: employee.userId?.name,
      position: employee.position,
      joinDate: employee.createdAt
    },
    lifetimeStats: {
      totalAppointments,
      totalRevenue: employee.totalRevenue || 0,
      completedAppointments: getStatusCount("completed"),
      cancelledAppointments: getStatusCount("cancelled"),
      upcomingAppointments:
        getStatusCount("upcoming") +
        getStatusCount("rescheduled") +
        getStatusCount("started") +
        getStatusCount("ongoing"),
      noShows: getStatusCount("no_show"),
      averageRating: employee.avgRating || 0,
      utilizationRate: employee.utilizationRate || 0,
    },
    monthlyPerformance: {
      appointments: monthlyAppointments,
      revenue: 0,
      month: currentMonth.toLocaleString('default', { month: 'long' })
    },
    statusBreakdown: stats
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employee performance fetched successfully",
    data: performanceData
  });
});

export const toggleEmployeeStatus = catchAsync(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Validate status
  if (!status || !EMPLOYEE_STATUSES.includes(status)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      `Status must be one of: ${EMPLOYEE_STATUSES.join(", ")}`
    );
  }

  // Update employee status
  const employee = await Employee.findByIdAndUpdate(
    id,
    { status },
    { returnDocument: 'after' }
  ).populate("userId", "name email");

  // Check if employee exists
  if (!employee) {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  // If setting to inactive or on_leave, check for future appointments
  if (status === "off" || status === "on_leave") {
    const futureAppointments = await Appointment.countDocuments({
      employee: employee.userId,
      appointmentDate: { $gte: new Date() },
      status: { $in: APPOINTMENT_ACTIVE_STATUSES }
    });

    if (futureAppointments > 0) {
      // Add warning but don't block
      return sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: `Employee status updated to ${status} but has ${futureAppointments} upcoming appointments`,
        data: employee,
        warning: true
      });
    }
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `Employee status updated to ${status} successfully`,
    data: employee
  });
});
