import mongoose from "mongoose";
import httpStatus from "http-status";
import Appointment from "../model/appointment.model.js";
import Customer from "../model/customer.model.js";
import Employee from "../model/employee.model.js";
import User from "../model/user.model.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../errors/AppError.js";
import sendResponse from "../utils/sendResponse.js";
import { createNotifications } from "../utils/notification.service.js";
import Attendance from "../model/attendance.model.js";
import Leave from "../model/leave.model.js";
import { assertBusinessWallClockHours, loadBusinessOpeningHours, openingHoursForDate } from '../utils/businessOpeningHours.js';
import { ownerContext } from './businessOverview.controller.js';
import { businessOwnerIdOf, escapeRegex } from '../utils/businessScope.js';
import { NvReservationBlock } from '../model/novyaBooking.model.js';


const timeToMin = (t) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};

const minToTime = (m) => {
  const h = String(Math.floor(m / 60)).padStart(2, "0");
  const mm = String(m % 60).padStart(2, "0");
  return `${h}:${mm}`;
};

const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

const getDayRange = (date) => {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);

  const end = new Date(date);
  end.setHours(23, 59, 59, 999);

  return { start, end };
};

const normalizeDateOnly = (dateValue) => {
  const date = new Date(dateValue);

  if (Number.isNaN(date.getTime())) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid appointment date");
  }

  // Calendar day, stored as UTC midnight whatever timezone the server runs in.
  date.setUTCHours(0, 0, 0, 0);
  return date;
};

// The calendar day of a stored date: UTC midnight, or (older rows) the server's local midnight.
// Adding half a day before reading it in UTC gives the right day for both, on any server timezone.
const formatLocalDate = (date) => new Date(date.getTime() + 12 * 3600000).toISOString().slice(0, 10);

const parseTimeToDate = (timeString) => {
  if (!timeString || typeof timeString !== "string") {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid time format");
  }

  const time = timeString.trim().toUpperCase();

  const amPmMatch = time.match(/^(\d{1,2}):(\d{2})\s?(AM|PM)$/);

  if (amPmMatch) {
    let hours = parseInt(amPmMatch[1], 10);
    const minutes = parseInt(amPmMatch[2], 10);
    const period = amPmMatch[3];

    if (hours < 1 || hours > 12 || minutes < 0 || minutes > 59) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid time format");
    }

    if (period === "PM" && hours !== 12) {
      hours += 12;
    }

    if (period === "AM" && hours === 12) {
      hours = 0;
    }

    const date = new Date();
    date.setHours(hours, minutes, 0, 0);
    return date;
  }

  const twentyFourHourMatch = time.match(/^(\d{1,2}):(\d{2})$/);

  if (twentyFourHourMatch) {
    const hours = parseInt(twentyFourHourMatch[1], 10);
    const minutes = parseInt(twentyFourHourMatch[2], 10);

    if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid time format");
    }

    const date = new Date();
    date.setHours(hours, minutes, 0, 0);
    return date;
  }

  throw new AppError(httpStatus.BAD_REQUEST, "Invalid time format");
};

const normalizeTimeString = (timeString) => {
  const date = parseTimeToDate(timeString);
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
};

const timeStringToMinutes = (timeString) => {
  const normalized = normalizeTimeString(timeString);
  const [hours, minutes] = normalized.split(":").map(Number);
  return hours * 60 + minutes;
};

const minutesToTimeString = (minutes) => {
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
};

const hasTimeOverlap = ({
  existingStartTime,
  existingEndTime,
  newStartTime,
  newEndTime,
}) => {
  const existingStart = timeStringToMinutes(existingStartTime);
  const existingEnd = timeStringToMinutes(existingEndTime);
  const newStart = timeStringToMinutes(newStartTime);
  const newEnd = timeStringToMinutes(newEndTime);

  return newStart < existingEnd && newEnd > existingStart;
};

const buildAppointmentSlotLabel = (appointment) => {
  return `${formatLocalDate(new Date(appointment.appointmentDate))} at ${appointment.startTime}`;
};

const getAppointmentGuestName = (appointment, fallback = "Customer") =>
  appointment?.customer?.name || appointment?.client?.name || fallback;

const populateAppointmentRelations = (query) =>
  query
    .populate("client", "name email phoneNumber profileImage")
    .populate("customer", "name email phone")
    .populate("employee", "name email phoneNumber profileImage");

const getOwnerEmployeeIds = async (ownerId) => {
  const employees = await Employee.find({ owner_id: ownerId }).select("userId");
  return employees.map((item) => item.userId).filter(Boolean);
};

const validateOwnerCustomer = async (customerId, ownerId) => {
  if (!isValidObjectId(customerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid customer id");
  }

  const customer = await Customer.findOne({ _id: customerId, owner_id: ownerId });

  if (!customer) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found");
  }

  return customer;
};

const validateCustomerForRole = async (customerId, user) => {
  if (!isValidObjectId(customerId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid customer id");
  }

  const filter = { _id: customerId };

  if (user.role === "business_owner") {
    filter.owner_id = user._id;
  } else if (user.role === "sale_partner") {
    filter.partner_id = user._id;
  }

  const customer = await Customer.findOne(filter);

  if (!customer) {
    throw new AppError(httpStatus.NOT_FOUND, "Customer not found");
  }

  return customer;
};

const validateOwnerEmployee = async (employeeId, ownerId) => {
  await validateEmployeeUser(employeeId);

  const employeeRecord = await Employee.findOne({
    owner_id: ownerId,
    userId: employeeId,
  });

  if (!employeeRecord) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "This employee does not belong to your team"
    );
  }

  return employeeRecord;
};

const throwDuplicateSlotError = (error) => {
  if (error?.code === 11000) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This time range overlaps with an existing appointment"
    );
  }

  throw error;
};

const WEEKDAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
// The employee's own schedule: working hours, weekly days off and approved leave.
const assertEmployeeAvailable = async ({ employee, employeeRecord, day, startTime, endTime }) => {
  const weekday = WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];
  if ((employeeRecord.daysOff || []).map((value) => String(value).toLowerCase()).includes(weekday)) {
    throw new AppError(httpStatus.BAD_REQUEST, `This employee does not work on ${weekday[0].toUpperCase()}${weekday.slice(1)}s`);
  }
  const hours = employeeRecord.workingHours || {};
  if (hours.start && hours.end && (timeStringToMinutes(startTime) < timeStringToMinutes(hours.start) || timeStringToMinutes(endTime) > timeStringToMinutes(hours.end))) {
    throw new AppError(httpStatus.BAD_REQUEST, `Outside this employee's working hours (${hours.start}–${hours.end})`);
  }
  const onLeave = await Leave.exists({ user: employee, status: "Approved", startDate: { $lte: new Date(`${day}T23:59:59.999Z`) }, endDate: { $gte: new Date(`${day}T00:00:00.000Z`) } });
  if (onLeave) throw new AppError(httpStatus.BAD_REQUEST, "This employee is on approved leave that day");
};

const checkSlotConflict = async ({
  employee,
  appointmentDate,
  startTime,
  endTime,
  excludeAppointmentId = null,
  ownerId = null,
  location = null,
}) => {
  const employeeRecord = await Employee.findOne({ userId: employee, ...(ownerId ? { owner_id: ownerId } : {}) }).select('owner_id workingHours daysOff').lean();
  if (employeeRecord) {
    await assertBusinessWallClockHours({ ownerId: employeeRecord.owner_id, locationId: location, day: formatLocalDate(new Date(appointmentDate)), startMinute: timeStringToMinutes(startTime), endMinute: timeStringToMinutes(endTime) });
    await assertEmployeeAvailable({ employee, employeeRecord, day: formatLocalDate(new Date(appointmentDate)), startTime, endTime });
  }
  const query = {
    employee,
    appointmentDate,
    status: { $in: ["upcoming", "started", "ongoing", "rescheduled"] },
  };

  if (excludeAppointmentId) {
    query._id = { $ne: excludeAppointmentId };
  }

  const existingAppointments = await Appointment.find(query).select(
    "startTime endTime"
  );

  const conflict = existingAppointments.find((item) =>
    hasTimeOverlap({
      existingStartTime: item.startTime,
      existingEndTime: item.endTime,
      newStartTime: startTime,
      newEndTime: endTime,
    })
  );

  if (conflict) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This time range overlaps with an existing appointment"
    );
  }
};

// const checkActiveSessionConflict = async (employee) => {
//   const query = {
//     employee,
//     status: { $in: ["started", "ongoing"] },
//   };

//   const activeSession = await Appointment.findOne(query);

//   if (activeSession) {
//     throw new AppError(
//       httpStatus.BAD_REQUEST,
//       "You already have an active session. Complete the current session before starting another one"
//     );
//   }
// };


const checkActiveSessionConflict = async ({
  employee,
  excludeAppointmentId = null,
}) => {
  const query = {
    employee,
    status: { $in: ["started", "ongoing"] },
  };

  if (excludeAppointmentId) {
    query._id = { $ne: excludeAppointmentId };
  }

  const activeSession = await Appointment.findOne(query);

  if (activeSession) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "You already have an active session. Complete the current session before starting another one"
    );
  }
};

const validateEmployeeUser = async (employeeId) => {
  if (!isValidObjectId(employeeId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee id");
  }

  const employee = await User.findById(employeeId);

  if (!employee || employee.role !== "employee") {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  return employee;
};

// =========================
// USER: GET AVAILABLE SLOTS
// =========================
export const getAvailableSlots = catchAsync(async (req, res) => {
  const { employee, date } = req.query;

  if (!employee || !date) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "employee and date are required"
    );
  }

  await validateEmployeeUser(employee);
  if (req.user.role === 'business_owner') await validateOwnerEmployee(employee, req.user._id);
  else if (req.user.role === 'employee' && String(req.user._id) !== String(employee)) throw new AppError(403, 'Only your own availability can be viewed');

  const appointmentDate = normalizeDateOnly(date);

  const bookedAppointments = await Appointment.find({
    employee,
    appointmentDate,
    status: { $in: ["upcoming", "started", "ongoing", "rescheduled"] },
  })
    .select("startTime endTime status")
    .sort({ startTime: 1 });

  const normalizedAppointments = bookedAppointments
    .map((item) => ({
      startTime: normalizeTimeString(item.startTime),
      endTime: normalizeTimeString(item.endTime),
      status: item.status,
    }))
    .sort((a, b) => timeStringToMinutes(a.startTime) - timeStringToMinutes(b.startTime));

  const employeeRecord = await Employee.findOne({ userId: employee, ...(req.user.role === 'business_owner' ? { owner_id: req.user._id } : {}) }).select('owner_id workingHours daysOff').lean();
  const policy = employeeRecord ? await loadBusinessOpeningHours(employeeRecord.owner_id, req.query.location) : null;
  let opening = openingHoursForDate(policy, formatLocalDate(appointmentDate));
  if (employeeRecord) {
    const day = formatLocalDate(appointmentDate), weekday = WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()];
    const off = (employeeRecord.daysOff || []).map((value) => String(value).toLowerCase()).includes(weekday) ||
      await Leave.exists({ user: employee, status: "Approved", startDate: { $lte: new Date(`${day}T23:59:59.999Z`) }, endDate: { $gte: new Date(`${day}T00:00:00.000Z`) } });
    if (off) opening = { ...(opening || {}), closed: true };
  }
  const availableRanges = [];
  let cursor = opening && !opening.closed ? Math.max(opening.startMinute, timeStringToMinutes(employeeRecord?.workingHours?.start || '00:00')) : timeStringToMinutes('08:00');
  const workingEndTime = opening && !opening.closed ? Math.min(opening.endMinute, timeStringToMinutes(employeeRecord?.workingHours?.end || '23:59')) : timeStringToMinutes('17:00');
  if (!opening?.closed) {
    for (const item of normalizedAppointments) {
      const start = Math.max(cursor, Math.min(workingEndTime, timeStringToMinutes(item.startTime)));
      if (start > cursor) availableRanges.push({ startTime: minutesToTimeString(cursor), endTime: minutesToTimeString(start) });
      cursor = Math.max(cursor, timeStringToMinutes(item.endTime));
      if (cursor >= workingEndTime) break;
    }
    if (cursor < workingEndTime) availableRanges.push({ startTime: minutesToTimeString(cursor), endTime: minutesToTimeString(workingEndTime) });
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Available slots retrieved successfully",
    data: {
      employee,
      date: formatLocalDate(appointmentDate),
      availableRanges,
    },
  });
});

// =========================
// USER: CREATE APPOINTMENT
// =========================
export const createAppointment = catchAsync(async (req, res) => {
  const {
    customer,
    employee,
    appointmentDate,
    startTime,
    endTime,
    bookingNotes,
    title,
    service,
    location,
    color,
  } = req.body;

  if (!employee || !appointmentDate || !startTime || !endTime) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "employee, appointmentDate, startTime and endTime are required"
    );
  }

  const appointmentDateObj = normalizeDateOnly(appointmentDate);
  const normalizedStartTime = normalizeTimeString(startTime);
  const normalizedEndTime = normalizeTimeString(endTime);

  const startTimeMinutes = timeStringToMinutes(normalizedStartTime);
  const endTimeMinutes = timeStringToMinutes(normalizedEndTime);

  if (endTimeMinutes <= startTimeMinutes) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "End time must be greater than start time"
    );
  }

  let customerRecord = null;
  const role = req.user.role;
  const staffRoles = ["admin", "sale_partner", "business_owner"];

  if (staffRoles.includes(role)) {
    if (!customer) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "customer is required to create an appointment"
      );
    }

    customerRecord = await validateCustomerForRole(customer, req.user);

    if (role === "business_owner") {
      await validateOwnerEmployee(employee, req.user._id);
    } else {
      await validateEmployeeUser(employee);
    }
  } else if (role === "user") {
    await validateEmployeeUser(employee);
  } else {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You are not allowed to create an appointment"
    );
  }

  await checkSlotConflict({
    employee,
    appointmentDate: appointmentDateObj,
    startTime: normalizedStartTime,
    endTime: normalizedEndTime,
    ownerId: role === 'business_owner' ? req.user._id : customerRecord?.owner_id,
    location,
  });

  try {
    const appointment = await Appointment.create({
      client: req.user.role === "user" ? req.user._id : null,
      customer: customerRecord?._id || null,
      employee,
      createdBy: req.user._id,
      appointmentDate: appointmentDateObj,
      startTime: normalizedStartTime,
      endTime: normalizedEndTime,
      bookingNotes: bookingNotes?.trim() || "",
      title: title?.trim() || "",
      service: service?.trim() || "",
      location: location?.trim() || "",
      color: color?.trim() || "#2563eb",
      status: "upcoming",
    });

    const result = await populateAppointmentRelations(
      Appointment.findById(appointment._id)
    );

    await createNotifications({
      recipient: employee,
      sender: req.user._id,
      type: "appointment",
      title: "New appointment booked",
      body: `${req.user.name} booked ${getAppointmentGuestName(result, "a customer")} for ${buildAppointmentSlotLabel(result)}`,
      link: `/appointment/${result._id}`,
      reference: result._id,
      referenceModel: "Appointment",
      metadata: {
        status: result.status,
        appointmentDate: formatLocalDate(new Date(result.appointmentDate)),
        startTime: result.startTime,
        endTime: result.endTime,
      },
    });

    sendResponse(res, {
      statusCode: httpStatus.CREATED,
      success: true,
      message: "Appointment created successfully",
      data: result,
    });
  } catch (error) {
    throwDuplicateSlotError(error);
  }
});

// =========================
// USER + EMPLOYEE: GET APPOINTMENTS
// =========================
// export const getAppointments = catchAsync(async (req, res) => {
//   const { status = "all", date, startDate, endDate, limit } = req.query;

//   const query = {};

//   if (req.user.role === "user") {
//     query.client = req.user._id;
//   } else if (req.user.role === "employee") {
//     query.employee = req.user._id;
//   } else if (req.user.role === "business_owner") {
//     const ownerEmployeeIds = await getOwnerEmployeeIds(req.user._id);
//     query.$or = [
//       { createdBy: req.user._id },
//       { employee: { $in: ownerEmployeeIds } },
//     ];
//   } else if (req.user.role === "sale_partner") {
//     const partnerCustomerIds = (
//       await Customer.find({ partner_id: req.user._id }).select("_id")
//     ).map((item) => item._id);

//     query.$or = [
//       { createdBy: req.user._id },
//       { customer: { $in: partnerCustomerIds } },
//     ];
//   }
//   // admin: no role filter — sees all appointments

//   if (status !== "all") {
//     query.status = status;
//   }

//   if (startDate && endDate) {
//     query.appointmentDate = {
//       $gte: new Date(startDate),
//       $lte: new Date(endDate),
//     };
//   } else if (date) {
//     const { start, end } = getDayRange(date);

//     query.appointmentDate = {
//       $gte: start,
//       $lte: end,
//     };
//   }

//   if (status === "upcoming") {
//     const today = new Date();
//     today.setHours(0, 0, 0, 0);

//     query.appointmentDate = {
//       ...(query.appointmentDate || {}),
//       $gte: today,
//     };
//   }

//   let appointmentsQuery = Appointment.find(query).sort({
//     appointmentDate: 1,
//     startTime: 1,
//   });

//   appointmentsQuery = populateAppointmentRelations(appointmentsQuery);

//   if (limit) {
//     appointmentsQuery = appointmentsQuery.limit(Number(limit));
//   }

//   const appointments = await appointmentsQuery;

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Appointments retrieved successfully",
//     data: appointments,
//   });
// });

//getAllAppointments

// export const getAppointments = catchAsync(async (req, res) => {
//   const {
//     status = "all",
//     date,
//     startDate,
//     endDate,
//     limit,
//     includeCalendar = "true",
//   } = req.query;

//   const query = {};

//   if (req.user.role === "user") {
//     query.client = req.user._id;
//   } else if (req.user.role === "employee") {
//     query.employee = req.user._id;
//   } else if (req.user.role === "business_owner") {
//     const ownerEmployeeIds = await getOwnerEmployeeIds(req.user._id);
//     query.$or = [
//       { createdBy: req.user._id },
//       { employee: { $in: ownerEmployeeIds } },
//     ];
//   } else if (req.user.role === "sale_partner") {
//     const partnerCustomerIds = (
//       await Customer.find({ partner_id: req.user._id }).select("_id")
//     ).map((item) => item._id);

//     query.$or = [
//       { createdBy: req.user._id },
//       { customer: { $in: partnerCustomerIds } },
//     ];
//   }

//   if (status !== "all") {
//     query.status = status;
//   }

//   let rangeStart = null;
//   let rangeEnd = null;

//   if (startDate && endDate) {
//     rangeStart = new Date(startDate);
//     rangeStart.setHours(0, 0, 0, 0);

//     rangeEnd = new Date(endDate);
//     rangeEnd.setHours(23, 59, 59, 999);

//     query.appointmentDate = {
//       $gte: rangeStart,
//       $lte: rangeEnd,
//     };
//   } else if (date) {
//     const { start, end } = getDayRange(date);

//     rangeStart = start;
//     rangeEnd = end;

//     query.appointmentDate = {
//       $gte: start,
//       $lte: end,
//     };
//   }

//   if (status === "upcoming") {
//     const today = new Date();
//     today.setHours(0, 0, 0, 0);

//     query.appointmentDate = {
//       ...(query.appointmentDate || {}),
//       $gte: today,
//     };

//     if (!rangeStart || rangeStart < today) {
//       rangeStart = today;
//     }
//   }

//   let appointmentsQuery = Appointment.find(query).sort({
//     appointmentDate: 1,
//     startTime: 1,
//   });

//   appointmentsQuery = populateAppointmentRelations(appointmentsQuery);

//   if (limit) {
//     appointmentsQuery = appointmentsQuery.limit(Number(limit));
//   }

//   const appointments = await appointmentsQuery;

//   let calendarItems = [];

//   if (includeCalendar === "true" && rangeStart && rangeEnd) {
//     const appointmentItems = appointments.map((item) => ({
//       type: "appointment",
//       date: formatLocalDate(new Date(item.appointmentDate)),
//       day: new Date(item.appointmentDate).getDate(),
//       color: "#8b5cf6",
//       title: item.title || "Appointment",
//       startTime: item.startTime,
//       endTime: item.endTime,
//       status: item.status,
//       data: item,
//     }));

//     const attendanceDateStart = formatLocalDate(rangeStart);
//     const attendanceDateEnd = formatLocalDate(rangeEnd);

//     const attendanceQuery = {
//       date: {
//         $gte: attendanceDateStart,
//         $lte: attendanceDateEnd,
//       },
//       $or: [
//         { isOnBreak: true },
//         { totalBreakMinutes: { $gt: 0 } },
//       ],
//     };

//     const leaveQuery = {
//       status: { $in: ["Pending", "Approved"] },
//       startDate: { $lte: rangeEnd },
//       endDate: { $gte: rangeStart },
//     };

//     if (req.user.role === "employee" || req.user.role === "user") {
//       attendanceQuery.userId = req.user._id;
//       leaveQuery.user = req.user._id;
//     } else if (req.user.role === "business_owner") {
//       const ownerEmployeeIds = await getOwnerEmployeeIds(req.user._id);
//       attendanceQuery.userId = { $in: ownerEmployeeIds };
//       leaveQuery.user = { $in: ownerEmployeeIds };
//     }

//     const breakRecords = await Attendance.find(attendanceQuery);

//     const breakItems = breakRecords.map((item) => ({
//       type: "break",
//       date: item.date,
//       day: Number(item.date.split("-")[2]),
//       color: "#f59e0b",
//       title: "Break",
//       isOnBreak: item.isOnBreak,
//       breakStartTime: item.breakStartTime || null,
//       totalBreakMinutes: item.totalBreakMinutes || 0,
//       data: item,
//     }));

//     const leaves = await Leave.find(leaveQuery);

//     const leaveItems = [];

//     leaves.forEach((leave) => {
//       const leaveStart = new Date(leave.startDate);
//       leaveStart.setHours(0, 0, 0, 0);

//       const leaveEnd = new Date(leave.endDate);
//       leaveEnd.setHours(0, 0, 0, 0);

//       const loopStart = leaveStart < rangeStart ? rangeStart : leaveStart;
//       const loopEnd = leaveEnd > rangeEnd ? rangeEnd : leaveEnd;

//       for (
//         let d = new Date(loopStart);
//         d <= loopEnd;
//         d.setDate(d.getDate() + 1)
//       ) {
//         leaveItems.push({
//           type: "leave",
//           date: formatLocalDate(new Date(d)),
//           day: d.getDate(),
//           color: "#ef4444",
//           title: leave.leaveType || "Leave",
//           status: leave.status,
//           leaveType: leave.leaveType,
//           reason: leave.reason,
//           data: leave,
//         });
//       }
//     });

//     calendarItems = [
//       ...appointmentItems,
//       ...breakItems,
//       ...leaveItems,
//     ].sort((a, b) => {
//       if (a.date === b.date) {
//         return a.type.localeCompare(b.type);
//       }

//       return new Date(a.date) - new Date(b.date);
//     });
//   }

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Appointments retrieved successfully",
//     data: {
//       appointments,
//       calendarItems,
//     },
//   });
// });


// export const getAppointments = catchAsync(async (req, res) => {
//   const {
//     status = "all",
//     date,
//     startDate,
//     endDate,
//     limit,
//     includeCalendar = "true",
//   } = req.query;

//   const query = {};

//   if (req.user.role === "user") {
//     query.client = req.user._id;
//   } else if (req.user.role === "employee") {
//     query.employee = req.user._id;
//   } else if (req.user.role === "business_owner") {
//     const ownerEmployeeIds = await getOwnerEmployeeIds(req.user._id);
//     query.$or = [
//       { createdBy: req.user._id },
//       { employee: { $in: ownerEmployeeIds } },
//     ];
//   } else if (req.user.role === "sale_partner") {
//     const partnerCustomerIds = (
//       await Customer.find({ partner_id: req.user._id }).select("_id")
//     ).map((item) => item._id);

//     query.$or = [
//       { createdBy: req.user._id },
//       { customer: { $in: partnerCustomerIds } },
//     ];
//   }

//   if (status === "upcoming") {
//     query.status = { $in: ["upcoming", "rescheduled"] };
//   } else if (status !== "all") {
//     query.status = status;
//   }

//   let rangeStart = null;
//   let rangeEnd = null;

//   if (startDate && endDate) {
//     rangeStart = new Date(startDate);
//     rangeStart.setHours(0, 0, 0, 0);

//     rangeEnd = new Date(endDate);
//     rangeEnd.setHours(23, 59, 59, 999);

//     query.appointmentDate = {
//       $gte: rangeStart,
//       $lte: rangeEnd,
//     };
//   } else if (date) {
//     const { start, end } = getDayRange(date);

//     rangeStart = start;
//     rangeEnd = end;

//     query.appointmentDate = {
//       $gte: start,
//       $lte: end,
//     };
//   }

//   if (status === "upcoming") {
//     const today = new Date();
//     today.setHours(0, 0, 0, 0);

//     query.appointmentDate = {
//       ...(query.appointmentDate || {}),
//       $gte: today,
//     };

//     if (!rangeStart || rangeStart < today) {
//       rangeStart = today;
//     }
//   }

//   let appointmentsQuery = Appointment.find(query).sort({
//     appointmentDate: 1,
//     startTime: 1,
//   });

//   appointmentsQuery = populateAppointmentRelations(appointmentsQuery);

//   if (limit) {
//     appointmentsQuery = appointmentsQuery.limit(Number(limit));
//   }

//   let appointments = await appointmentsQuery;

//   // remove expired appointments from upcoming
//   if (status === "upcoming") {
//     const now = new Date();

//     appointments = appointments.filter((item) => {
//       const appointmentDate = new Date(item.appointmentDate);

//       const [endHour, endMinute] = normalizeTimeString(item.endTime)
//         .split(":")
//         .map(Number);

//       const appointmentEndDateTime = new Date(appointmentDate);
//       appointmentEndDateTime.setHours(endHour, endMinute, 0, 0);

//       return appointmentEndDateTime > now;
//     });
//   }

//   let calendarItems = [];

//   if (includeCalendar === "true" && rangeStart && rangeEnd) {
//     const appointmentItems = appointments.map((item) => ({
//       type: "appointment",
//       date: formatLocalDate(new Date(item.appointmentDate)),
//       day: new Date(item.appointmentDate).getDate(),
//       color: "#8b5cf6",
//       title: item.title || "Appointment",
//       startTime: item.startTime,
//       endTime: item.endTime,
//       status: item.status,
//       data: item,
//     }));

//     const attendanceDateStart = formatLocalDate(rangeStart);
//     const attendanceDateEnd = formatLocalDate(rangeEnd);

//     const attendanceQuery = {
//       date: {
//         $gte: attendanceDateStart,
//         $lte: attendanceDateEnd,
//       },
//       $or: [{ isOnBreak: true }, { totalBreakMinutes: { $gt: 0 } }],
//     };

//     const leaveQuery = {
//       status: { $in: ["Pending", "Approved"] },
//       startDate: { $lte: rangeEnd },
//       endDate: { $gte: rangeStart },
//     };

//     if (req.user.role === "employee" || req.user.role === "user") {
//       attendanceQuery.userId = req.user._id;
//       leaveQuery.user = req.user._id;
//     } else if (req.user.role === "business_owner") {
//       const ownerEmployeeIds = await getOwnerEmployeeIds(req.user._id);
//       attendanceQuery.userId = { $in: ownerEmployeeIds };
//       leaveQuery.user = { $in: ownerEmployeeIds };
//     }

//     const breakRecords = await Attendance.find(attendanceQuery);

//     const breakItems = breakRecords.map((item) => ({
//       type: "break",
//       date: item.date,
//       day: Number(item.date.split("-")[2]),
//       color: "#f59e0b",
//       title: "Break",
//       isOnBreak: item.isOnBreak,
//       breakStartTime: item.breakStartTime || null,
//       totalBreakMinutes: item.totalBreakMinutes || 0,
//       data: item,
//     }));

//     const leaves = await Leave.find(leaveQuery);

//     const leaveItems = [];

//     leaves.forEach((leave) => {
//       const leaveStart = new Date(leave.startDate);
//       leaveStart.setHours(0, 0, 0, 0);

//       const leaveEnd = new Date(leave.endDate);
//       leaveEnd.setHours(0, 0, 0, 0);

//       const loopStart = leaveStart < rangeStart ? rangeStart : leaveStart;
//       const loopEnd = leaveEnd > rangeEnd ? rangeEnd : leaveEnd;

//       for (
//         let d = new Date(loopStart);
//         d <= loopEnd;
//         d.setDate(d.getDate() + 1)
//       ) {
//         leaveItems.push({
//           type: "leave",
//           date: formatLocalDate(new Date(d)),
//           day: d.getDate(),
//           color: "#ef4444",
//           title: leave.leaveType || "Leave",
//           status: leave.status,
//           leaveType: leave.leaveType,
//           reason: leave.reason,
//           data: leave,
//         });
//       }
//     });

//     calendarItems = [
//       ...appointmentItems,
//       ...breakItems,
//       ...leaveItems,
//     ].sort((a, b) => {
//       if (a.date === b.date) {
//         return a.type.localeCompare(b.type);
//       }

//       return new Date(a.date) - new Date(b.date);
//     });
//   }

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Appointments retrieved successfully",
//     data: {
//       appointments,
//       calendarItems,
//     },
//   });
// });


export const getAppointments = catchAsync(async (req, res) => {
  const {
    status = "all",
    date,
    startDate,
    endDate,
    limit,
    includeCalendar = "true",
  } = req.query;

  const query = {};

  if (req.user.role === "user") {
    query.client = req.user._id;
  } else if (req.user.role === "employee") {
    query.employee = req.user._id;
  } else if (req.user.role === "business_owner") {
    const ownerEmployeeIds = await getOwnerEmployeeIds(req.user._id);

    query.$or = [
      { createdBy: req.user._id },
      { employee: { $in: ownerEmployeeIds } },
    ];
  } else if (req.user.role === "sale_partner") {
    const partnerCustomerIds = (
      await Customer.find({ partner_id: req.user._id }).select("_id")
    ).map((item) => item._id);

    query.$or = [
      { createdBy: req.user._id },
      { customer: { $in: partnerCustomerIds } },
    ];
  }

  if (status === "upcoming") {
    query.status = { $in: ["upcoming", "rescheduled"] };
  } else if (status !== "all") {
    query.status = status;
  }

  let rangeStart = null;
  let rangeEnd = null;

  if (startDate && endDate) {
    rangeStart = new Date(startDate);
    rangeStart.setHours(0, 0, 0, 0);

    rangeEnd = new Date(endDate);
    rangeEnd.setHours(23, 59, 59, 999);
  } else if (date) {
    const { start, end } = getDayRange(date);
    rangeStart = start;
    rangeEnd = end;
  } else {
    const today = new Date();

    rangeStart = new Date(today);
    rangeStart.setHours(0, 0, 0, 0);

    rangeEnd = new Date(today);
    rangeEnd.setHours(23, 59, 59, 999);
  }

  query.appointmentDate = {
    $gte: rangeStart,
    $lte: rangeEnd,
  };

  let appointmentsQuery = Appointment.find(query).sort({
    appointmentDate: 1,
    startTime: 1,
  });

  appointmentsQuery = populateAppointmentRelations(appointmentsQuery);

  if (limit) {
    appointmentsQuery = appointmentsQuery.limit(Number(limit));
  }

  let appointments = await appointmentsQuery;

  if (status === "upcoming") {
    const now = new Date();

    appointments = appointments.filter((item) => {
      const appointmentDate = new Date(item.appointmentDate);

      const [endHour, endMinute] = normalizeTimeString(item.endTime)
        .split(":")
        .map(Number);

      const appointmentEndDateTime = new Date(appointmentDate);
      appointmentEndDateTime.setHours(endHour, endMinute, 0, 0);

      return appointmentEndDateTime > now;
    });
  }

  let calendarItems = [];

  if (includeCalendar === "true" && rangeStart && rangeEnd) {
    const appointmentItems = appointments.map((item) => ({
      type: "appointment",
      date: formatLocalDate(new Date(item.appointmentDate)),
      day: new Date(item.appointmentDate).getDate(),
      color: "#8b5cf6",
      title: item.title || "Appointment",
      startTime: item.startTime,
      endTime: item.endTime,
      status: item.status,
      data: item,
    }));

    const attendanceDateStart = formatLocalDate(rangeStart);
    const attendanceDateEnd = formatLocalDate(rangeEnd);

    const attendanceQuery = {
      date: {
        $gte: attendanceDateStart,
        $lte: attendanceDateEnd,
      },
      $or: [{ isOnBreak: true }, { totalBreakMinutes: { $gt: 0 } }],
    };

    const leaveQuery = {
      status: { $in: ["Pending", "Approved"] },
      startDate: { $lte: rangeEnd },
      endDate: { $gte: rangeStart },
    };

    if (req.user.role === "employee" || req.user.role === "user") {
      attendanceQuery.userId = req.user._id;
      leaveQuery.user = req.user._id;
    } else if (req.user.role === "business_owner") {
      const ownerEmployeeIds = await getOwnerEmployeeIds(req.user._id);
      attendanceQuery.userId = { $in: ownerEmployeeIds };
      leaveQuery.user = { $in: ownerEmployeeIds };
    }

    const breakRecords = await Attendance.find(attendanceQuery);

    const breakItems = breakRecords.map((item) => ({
      type: "break",
      date: item.date,
      day: Number(item.date.split("-")[2]),
      color: "#f59e0b",
      title: "Break",
      isOnBreak: item.isOnBreak,
      breakStartTime: item.breakStartTime || null,
      totalBreakMinutes: item.totalBreakMinutes || 0,
      data: item,
    }));

    const leaves = await Leave.find(leaveQuery);

    const leaveItems = [];

    leaves.forEach((leave) => {
      const leaveStart = new Date(leave.startDate);
      leaveStart.setHours(0, 0, 0, 0);

      const leaveEnd = new Date(leave.endDate);
      leaveEnd.setHours(0, 0, 0, 0);

      const loopStart = leaveStart < rangeStart ? rangeStart : leaveStart;
      const loopEnd = leaveEnd > rangeEnd ? rangeEnd : leaveEnd;

      for (
        let d = new Date(loopStart);
        d <= loopEnd;
        d.setDate(d.getDate() + 1)
      ) {
        leaveItems.push({
          type: "leave",
          date: formatLocalDate(new Date(d)),
          day: d.getDate(),
          color: "#ef4444",
          title: leave.leaveType || "Leave",
          status: leave.status,
          leaveType: leave.leaveType,
          reason: leave.reason,
          data: leave,
        });
      }
    });

    calendarItems = [
      ...appointmentItems,
      ...breakItems,
      ...leaveItems,
    ].sort((a, b) => {
      if (a.date === b.date) {
        return a.type.localeCompare(b.type);
      }

      return new Date(a.date) - new Date(b.date);
    });
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Appointments retrieved successfully",
    data: {
      appointments,
      calendarItems,
    },
  });
});

// =========================
// USER + EMPLOYEE: GET SINGLE APPOINTMENT
// =========================
export const getSingleAppointment = catchAsync(async (req, res) => {
  const { id } = req.params;

  if (!isValidObjectId(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid appointment id");
  }

  const appointment = await populateAppointmentRelations(
    Appointment.findById(id)
  )
    .populate("createdBy", "name email role")
    .populate("cancelledBy", "name email role");

  if (!appointment) {
    throw new AppError(httpStatus.NOT_FOUND, "Appointment not found");
  }

  const isClient =
    appointment.client?._id?.toString() === req.user._id.toString();
  const isEmployee =
    appointment.employee?._id?.toString() === req.user._id.toString();
  const isCreator =
    appointment.createdBy?._id?.toString() === req.user._id.toString();
  const isAdmin = req.user.role === "admin";

  if (!isClient && !isEmployee && !isCreator && !isAdmin) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You are not authorized to view this appointment"
    );
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Appointment details retrieved successfully",
    data: appointment,
  });
});

// =========================
// USER + EMPLOYEE: UPDATE APPOINTMENT
// =========================
// export const updateAppointment = catchAsync(async (req, res) => {
//   const { id } = req.params;
//   const {
//     appointmentDate,
//     startTime,
//     endTime,
//     status,
//     internalNotes,
//     aiSummary,
//     title,
//     service,
//     location,
//     color,
//     bookingNotes,
//   } = req.body;

//   if (!isValidObjectId(id)) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Invalid appointment id");
//   }

//   const appointment = await Appointment.findById(id);

//   if (!appointment) {
//     throw new AppError(httpStatus.NOT_FOUND, "Appointment not found");
//   }

//   const isClient =
//     appointment.client?.toString() === req.user._id.toString();
//   const isEmployee = appointment.employee.toString() === req.user._id.toString();
//   const isCreator =
//     appointment.createdBy?.toString() === req.user._id.toString();
//   const previousStatus = appointment.status;
//   const isRescheduleRequest = Boolean(appointmentDate || startTime || endTime);
//   const canManageSchedule = isClient || isCreator;

//   if (!canManageSchedule && !isEmployee) {
//     throw new AppError(
//       httpStatus.FORBIDDEN,
//       "You are not authorized to update this appointment"
//     );
//   }

//   if (canManageSchedule) {
//     if (appointmentDate || startTime || endTime) {
//       if (!appointmentDate || !startTime || !endTime) {
//         throw new AppError(
//           httpStatus.BAD_REQUEST,
//           "appointmentDate, startTime and endTime are required for reschedule"
//         );
//       }

//       if (
//         ["completed", "cancelled", "started", "ongoing", "no_show"].includes(
//           appointment.status
//         )
//       ) {
//         throw new AppError(
//           httpStatus.BAD_REQUEST,
//           `Cannot reschedule a ${appointment.status} appointment`
//         );
//       }

//       const newDate = normalizeDateOnly(appointmentDate);
//       const normalizedStartTime = normalizeTimeString(startTime);
//       const normalizedEndTime = normalizeTimeString(endTime);

//       const startTimeMinutes = timeStringToMinutes(normalizedStartTime);
//       const endTimeMinutes = timeStringToMinutes(normalizedEndTime);

//       if (endTimeMinutes <= startTimeMinutes) {
//         throw new AppError(
//           httpStatus.BAD_REQUEST,
//           "End time must be greater than start time"
//         );
//       }

//       await checkSlotConflict({
//         employee: appointment.employee,
//         appointmentDate: newDate,
//         startTime: normalizedStartTime,
//         endTime: normalizedEndTime,
//         excludeAppointmentId: appointment._id,
//       });

//       appointment.rescheduledFromDate = appointment.appointmentDate;
//       appointment.rescheduledFromStartTime = appointment.startTime;
//       appointment.rescheduledFromEndTime = appointment.endTime;
//       appointment.appointmentDate = newDate;
//       appointment.startTime = normalizedStartTime;
//       appointment.endTime = normalizedEndTime;
//       appointment.status = "rescheduled";
//       appointment.startedAt = null;
//       appointment.ongoingAt = null;
//       appointment.completedAt = null;
//       appointment.cancelledAt = null;
//       appointment.cancelledBy = null;
//     }

//     if (status === "cancelled") {
//       if (
//         ["completed", "cancelled", "started", "ongoing", "no_show"].includes(
//           appointment.status
//         )
//       ) {
//         throw new AppError(
//           httpStatus.BAD_REQUEST,
//           `Cannot cancel a ${appointment.status} appointment`
//         );
//       }

//       appointment.status = "cancelled";
//       appointment.cancelledAt = new Date();
//       appointment.cancelledBy = req.user._id;
//     }

//     if (
//       status &&
//       ["started", "ongoing", "completed", "no_show", "upcoming"].includes(status)
//     ) {
//       throw new AppError(
//         httpStatus.FORBIDDEN,
//         "Only employees can perform this status update"
//       );
//     }

//     if (typeof internalNotes === "string" || typeof aiSummary === "string") {
//       throw new AppError(
//         httpStatus.FORBIDDEN,
//         "Only employees can update internal notes or AI summary"
//       );
//     }

//     if (typeof title === "string") appointment.title = title.trim();
//     if (typeof service === "string") appointment.service = service.trim();
//     if (typeof location === "string") appointment.location = location.trim();
//     if (typeof color === "string" && color.trim()) appointment.color = color.trim();
//     if (typeof bookingNotes === "string") appointment.bookingNotes = bookingNotes.trim();
//   }

//   // EMPLOYEE ACTIONS
//   if (isEmployee) {
//     if (appointmentDate || startTime || endTime) {
//       throw new AppError(
//         httpStatus.FORBIDDEN,
//         "Employee cannot reschedule appointment from this flow"
//       );
//     }

//     if (status) {
//       const allowedStatuses = [
//         "started",
//         "ongoing",
//         "completed",
//         "cancelled",
//         "no_show",
//         "upcoming",
//       ];

//       if (!allowedStatuses.includes(status)) {
//         throw new AppError(httpStatus.BAD_REQUEST, "Invalid status");
//       }

//       if (status === "started") {
//         if (!["upcoming", "rescheduled"].includes(appointment.status)) {
//           throw new AppError(
//             httpStatus.BAD_REQUEST,
//             "Only booked appointment can be started"
//           );
//         }

//         const today = new Date();
//         today.setHours(0, 0, 0, 0);

//         const appointmentDay = new Date(appointment.appointmentDate);
//         appointmentDay.setHours(0, 0, 0, 0);

//         if (appointmentDay.getTime() !== today.getTime()) {
//           throw new AppError(
//             httpStatus.BAD_REQUEST,
//             "Session can only be started on appointment day"
//           );
//         }

//         const now = new Date();
//         const nowMinutes = now.getHours() * 60 + now.getMinutes();
//         const scheduledStartMinutes = timeStringToMinutes(appointment.startTime);

//         if (nowMinutes < scheduledStartMinutes) {
//           throw new AppError(
//             httpStatus.BAD_REQUEST,
//             "Cannot start session before scheduled time"
//           );
//         }

//         await checkActiveSessionConflict({
//           employee: appointment.employee,
//           excludeAppointmentId: appointment._id,
//         });

//         appointment.status = "started";
//         appointment.startedAt = new Date();
//         appointment.ongoingAt = null;
//         appointment.completedAt = null;
//         appointment.cancelledAt = null;
//         appointment.cancelledBy = null;
//       }

//       if (status === "ongoing") {
//         if (appointment.status !== "started") {
//           throw new AppError(
//             httpStatus.BAD_REQUEST,
//             "Only started appointment can be moved to ongoing"
//           );
//         }

//         appointment.status = "ongoing";
//         appointment.ongoingAt = new Date();
//       }

//       if (status === "completed") {
//         if (appointment.status !== "ongoing") {
//           throw new AppError(
//             httpStatus.BAD_REQUEST,
//             "Only ongoing appointment can be completed"
//           );
//         }

//         appointment.status = "completed";
//         appointment.completedAt = new Date();
//       }

//       if (status === "cancelled") {
//         if (
//           ["completed", "cancelled", "no_show"].includes(appointment.status)
//         ) {
//           throw new AppError(
//             httpStatus.BAD_REQUEST,
//             `Cannot cancel a ${appointment.status} appointment`
//           );
//         }

//         appointment.status = "cancelled";
//         appointment.cancelledAt = new Date();
//         appointment.cancelledBy = req.user._id;
//       }

//       if (status === "no_show") {
//         if (!["upcoming", "rescheduled"].includes(appointment.status)) {
//           throw new AppError(
//             httpStatus.BAD_REQUEST,
//             "Only booked appointment can be marked as no show"
//           );
//         }

//         appointment.status = "no_show";
//       }

//       if (status === "upcoming") {
//         throw new AppError(
//           httpStatus.BAD_REQUEST,
//           "Employee cannot reset appointment to upcoming"
//         );
//       }
//     }

//     if (typeof internalNotes === "string") {
//       appointment.internalNotes = internalNotes.trim();
//     }

//     if (typeof aiSummary === "string") {
//       appointment.aiSummary = aiSummary.trim();
//     }
//   }

//   try {
//     await appointment.save();
//   } catch (error) {
//     throwDuplicateSlotError(error);
//   }

//   const result = await populateAppointmentRelations(
//     Appointment.findById(appointment._id)
//   );

//   if (canManageSchedule) {
//     if (result.status === "cancelled") {
//       await createNotifications({
//         recipient: result.employee._id,
//         sender: req.user._id,
//         type: "appointment",
//         title: "Appointment cancelled",
//         body: `${req.user.name} cancelled ${buildAppointmentSlotLabel(result)}`,
//         link: `/appointment/${result._id}`,
//         reference: result._id,
//         referenceModel: "Appointment",
//         metadata: {
//           status: result.status,
//         },
//       });
//     } else if (isRescheduleRequest) {
//       await createNotifications({
//         recipient: result.employee._id,
//         sender: req.user._id,
//         type: "appointment",
//         title: "Appointment rescheduled",
//         body: `${req.user.name} moved the appointment to ${buildAppointmentSlotLabel(result)}`,
//         link: `/appointment/${result._id}`,
//         reference: result._id,
//         referenceModel: "Appointment",
//         metadata: {
//           status: result.status,
//           appointmentDate: formatLocalDate(new Date(result.appointmentDate)),
//           startTime: result.startTime,
//           endTime: result.endTime,
//         },
//       });
//     }
//   }

//   if (isEmployee && previousStatus !== result.status && result.client?._id) {
//     await createNotifications({
//       recipient: result.client._id,
//       sender: req.user._id,
//       type: "appointment",
//       title: `Appointment ${result.status.replace("_", " ")}`,
//       body: `${req.user.name} updated your appointment to ${result.status} for ${buildAppointmentSlotLabel(result)}`,
//       link: `/appointment/${result._id}`,
//       reference: result._id,
//       referenceModel: "Appointment",
//       metadata: {
//         previousStatus,
//         status: result.status,
//       },
//     });
//   }

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Appointment updated successfully",
//     data: result,
//   });
// });


export const updateAppointment = catchAsync(async (req, res) => {
  const { id } = req.params;
  const {
    appointmentDate,
    startTime,
    endTime,
    status,
    internalNotes,
    aiSummary,
    title,
    service,
    location,
    color,
    bookingNotes,
    employee: requestedEmployee,
  } = req.body;

  if (!isValidObjectId(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid appointment id");
  }

  const appointment = await Appointment.findById(id);

  if (!appointment) {
    throw new AppError(httpStatus.NOT_FOUND, "Appointment not found");
  }

  const isClient = appointment.client?.toString() === req.user._id.toString();
  const isEmployee = appointment.employee.toString() === req.user._id.toString();
  const isCreator = appointment.createdBy?.toString() === req.user._id.toString();

  const previousStatus = appointment.status;
  const isRescheduleRequest = Boolean(appointmentDate || startTime || endTime);
  const owner = req.user.role === 'business_owner' ? await ownerContext(req) : null;
  const ownsAppointment = owner && await Appointment.exists({ $and: [{ _id: appointment._id }, owner.scope] });
  const canManageSchedule = isClient || isCreator || ownsAppointment;

  if (!canManageSchedule && !isEmployee) {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "You are not authorized to update this appointment"
    );
  }
  // Provider (organization) bookings are edited through the business schedule so availability
  // reservations stay consistent. The assigned employee may still move the session through its
  // states (start, complete, no-show, cancel) from the employee app.
  const providerBooking = Boolean(appointment.org_id);
  const statusOnlyByEmployee = isEmployee && status !== undefined && !isRescheduleRequest &&
    [internalNotes, aiSummary, title, service, location, color, bookingNotes].every((value) => value === undefined);
  if (providerBooking && !statusOnlyByEmployee) throw new AppError(409, 'Use the business schedule appointment actions for a provider booking so availability reservations stay consistent');

  // Reassignment: only the owning business or the staff member who booked it may hand the
  // appointment to another employee. Provider bookings hold staff reservations, so they are rebooked instead.
  const previousEmployee = appointment.employee;
  const reassign = requestedEmployee !== undefined && requestedEmployee !== null && requestedEmployee !== '' && String(requestedEmployee) !== String(appointment.employee);
  if (reassign) {
    if (!ownsAppointment && !(isCreator && req.user.role !== 'user')) throw new AppError(httpStatus.FORBIDDEN, 'Only the business can assign this appointment to another employee');
    if (providerBooking) throw new AppError(409, 'This online booking reserved the employee. Cancel it and book again to change the employee.');
    if (["completed", "cancelled", "started", "no_show"].includes(appointment.status)) throw new AppError(httpStatus.BAD_REQUEST, `Cannot reassign a ${appointment.status} appointment`);
    if (req.user.role === 'business_owner') await validateOwnerEmployee(requestedEmployee, req.user._id);
    else await validateEmployeeUser(requestedEmployee);
    if (!isRescheduleRequest) await checkSlotConflict({ employee: requestedEmployee, appointmentDate: appointment.appointmentDate, startTime: appointment.startTime, endTime: appointment.endTime, excludeAppointmentId: appointment._id, ownerId: req.user.role === 'business_owner' ? req.user._id : null, location: typeof location === 'string' ? location : appointment.location });
    appointment.employee = requestedEmployee;
  }

  // CLIENT / CREATOR ACTIONS
  if (canManageSchedule && !providerBooking) {
    if (typeof location === 'string' && location !== appointment.location && !isRescheduleRequest) await checkSlotConflict({ employee: appointment.employee, appointmentDate: appointment.appointmentDate, startTime: appointment.startTime, endTime: appointment.endTime, excludeAppointmentId: appointment._id, ownerId: req.user.role === 'business_owner' ? req.user._id : null, location });
    if (appointmentDate || startTime || endTime) {
      if (!appointmentDate || !startTime || !endTime) {
        throw new AppError(
          httpStatus.BAD_REQUEST,
          "appointmentDate, startTime and endTime are required for reschedule"
        );
      }

      if (["completed", "cancelled", "started", "no_show"].includes(appointment.status)) {
        throw new AppError(
          httpStatus.BAD_REQUEST,
          `Cannot reschedule a ${appointment.status} appointment`
        );
      }

      const newDate = normalizeDateOnly(appointmentDate);
      const normalizedStartTime = normalizeTimeString(startTime);
      const normalizedEndTime = normalizeTimeString(endTime);

      if (
        timeStringToMinutes(normalizedEndTime) <=
        timeStringToMinutes(normalizedStartTime)
      ) {
        throw new AppError(
          httpStatus.BAD_REQUEST,
          "End time must be greater than start time"
        );
      }

      await checkSlotConflict({
        employee: appointment.employee,
        appointmentDate: newDate,
        startTime: normalizedStartTime,
        endTime: normalizedEndTime,
        excludeAppointmentId: appointment._id,
        ownerId: req.user.role === 'business_owner' ? req.user._id : null,
        location: location === undefined ? appointment.location : location,
      });

      appointment.rescheduledFromDate = appointment.appointmentDate;
      appointment.rescheduledFromStartTime = appointment.startTime;
      appointment.rescheduledFromEndTime = appointment.endTime;
      appointment.appointmentDate = newDate;
      appointment.startTime = normalizedStartTime;
      appointment.endTime = normalizedEndTime;
      appointment.status = "rescheduled";
      appointment.startedAt = null;
      appointment.ongoingAt = null;
      appointment.completedAt = null;
      appointment.cancelledAt = null;
      appointment.cancelledBy = null;
    }

    if (status === "cancelled") {
      if (["completed", "cancelled", "started", "no_show"].includes(appointment.status)) {
        throw new AppError(
          httpStatus.BAD_REQUEST,
          `Cannot cancel a ${appointment.status} appointment`
        );
      }

      appointment.status = "cancelled";
      appointment.cancelledAt = new Date();
      appointment.cancelledBy = req.user._id;
    }

    if (status && ["started", "completed", "no_show", "upcoming"].includes(status)) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Only employees can perform this status update"
      );
    }

    if (typeof internalNotes === "string" || typeof aiSummary === "string") {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Only employees can update internal notes or AI summary"
      );
    }

    if (typeof title === "string") appointment.title = title.trim();
    if (typeof service === "string") appointment.service = service.trim();
    if (typeof location === "string") appointment.location = location.trim();
    if (typeof color === "string" && color.trim()) appointment.color = color.trim();
    if (typeof bookingNotes === "string") appointment.bookingNotes = bookingNotes.trim();
  }

  // EMPLOYEE ACTIONS
  if (isEmployee) {
    if (appointmentDate || startTime || endTime) {
      throw new AppError(
        httpStatus.FORBIDDEN,
        "Employee cannot reschedule appointment from this flow"
      );
    }

    if (status) {
      const allowedStatuses = ["started", "completed", "cancelled", "no_show"];

      if (!allowedStatuses.includes(status)) {
        throw new AppError(httpStatus.BAD_REQUEST, "Invalid status");
      }

      if (status === "started") {
        if (["completed", "cancelled", "no_show"].includes(appointment.status)) {
          throw new AppError(
            httpStatus.BAD_REQUEST,
            `Cannot start a ${appointment.status} appointment`
          );
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const appointmentDay = new Date(appointment.appointmentDate);
        appointmentDay.setHours(0, 0, 0, 0);

        if (appointmentDay.getTime() > today.getTime()) {
          throw new AppError(
            httpStatus.BAD_REQUEST,
            "Session cannot be started before appointment day"
          );
        }

        await checkActiveSessionConflict({
          employee: appointment.employee,
          excludeAppointmentId: appointment._id,
        });

        appointment.status = "started";
        appointment.startedAt = appointment.startedAt || new Date();
        appointment.ongoingAt = null;
        appointment.completedAt = null;
        appointment.cancelledAt = null;
        appointment.cancelledBy = null;
      }

      if (status === "completed") {
        if (appointment.status !== "started") {
          throw new AppError(
            httpStatus.BAD_REQUEST,
            "Only started appointment can be completed"
          );
        }

        appointment.status = "completed";
        appointment.completedAt = new Date();
      }

      if (status === "cancelled") {
        if (["completed", "cancelled", "no_show"].includes(appointment.status)) {
          throw new AppError(
            httpStatus.BAD_REQUEST,
            `Cannot cancel a ${appointment.status} appointment`
          );
        }

        appointment.status = "cancelled";
        appointment.cancelledAt = new Date();
        appointment.cancelledBy = req.user._id;
      }

      if (status === "no_show") {
        if (!["upcoming", "rescheduled"].includes(appointment.status)) {
          throw new AppError(
            httpStatus.BAD_REQUEST,
            "Only booked appointment can be marked as no show"
          );
        }

        appointment.status = "no_show";
      }
    }

    if (typeof internalNotes === "string") {
      appointment.internalNotes = internalNotes.trim();
    }

    if (typeof aiSummary === "string") {
      appointment.aiSummary = aiSummary.trim();
    }
  }

  if (providerBooking && previousStatus !== appointment.status) {
    appointment.history = [...(appointment.history || []), { action: appointment.status, actor: String(req.user._id), at: new Date(), before: { status: previousStatus } }];
  }

  try {
    await appointment.save();
  } catch (error) {
    throwDuplicateSlotError(error);
  }

  // A cancelled provider booking frees its reserved time for new bookings.
  if (providerBooking && appointment.status === "cancelled" && previousStatus !== "cancelled") {
    await NvReservationBlock.deleteMany({ appointment_id: appointment._id, org_id: appointment.org_id });
  }

  const result = await populateAppointmentRelations(
    Appointment.findById(appointment._id)
  );

  if (canManageSchedule) {
    if (result.status === "cancelled") {
      await createNotifications({
        recipient: result.employee._id,
        sender: req.user._id,
        type: "appointment",
        title: "Appointment cancelled",
        body: `${req.user.name} cancelled ${buildAppointmentSlotLabel(result)}`,
        link: `/appointment/${result._id}`,
        reference: result._id,
        referenceModel: "Appointment",
        metadata: {
          status: result.status,
        },
      });
    } else if (reassign) {
      await createNotifications({
        recipient: result.employee._id,
        sender: req.user._id,
        type: "appointment",
        title: "New appointment assigned",
        body: `${req.user.name} assigned you ${getAppointmentGuestName(result, "a customer")} for ${buildAppointmentSlotLabel(result)}`,
        link: `/appointment/${result._id}`,
        reference: result._id,
        referenceModel: "Appointment",
        metadata: { status: result.status, appointmentDate: formatLocalDate(new Date(result.appointmentDate)), startTime: result.startTime, endTime: result.endTime },
      });
      await createNotifications({
        recipient: previousEmployee,
        sender: req.user._id,
        type: "appointment",
        title: "Appointment reassigned",
        body: `${req.user.name} moved ${buildAppointmentSlotLabel(result)} to ${result.employee?.name || "another employee"}`,
        link: `/appointment/${result._id}`,
        reference: result._id,
        referenceModel: "Appointment",
        metadata: { status: result.status },
      });
    } else if (isRescheduleRequest) {
      await createNotifications({
        recipient: result.employee._id,
        sender: req.user._id,
        type: "appointment",
        title: "Appointment rescheduled",
        body: `${req.user.name} moved the appointment to ${buildAppointmentSlotLabel(result)}`,
        link: `/appointment/${result._id}`,
        reference: result._id,
        referenceModel: "Appointment",
        metadata: {
          status: result.status,
          appointmentDate: formatLocalDate(new Date(result.appointmentDate)),
          startTime: result.startTime,
          endTime: result.endTime,
        },
      });
    }
  }

  if (isEmployee && previousStatus !== result.status && result.client?._id) {
    await createNotifications({
      recipient: result.client._id,
      sender: req.user._id,
      type: "appointment",
      title: `Appointment ${result.status.replace("_", " ")}`,
      body: `${req.user.name} updated your appointment to ${result.status} for ${buildAppointmentSlotLabel(result)}`,
      link: `/appointment/${result._id}`,
      reference: result._id,
      referenceModel: "Appointment",
      metadata: {
        previousStatus,
        status: result.status,
      },
    });
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Appointment updated successfully",
    data: result,
  });
});

// =========================
// EMPLOYEE: GET CALENDAR
// =========================
export const getAppointmentCalendar = catchAsync(async (req, res) => {
  if (req.user.role !== "employee") {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Only employee can access calendar"
    );
  }

  const { month, year } = req.query;

  if (!month || !year) {
    throw new AppError(httpStatus.BAD_REQUEST, "month and year are required");
  }

  const monthNum = Number(month);
  const yearNum = Number(year);

  if (
    Number.isNaN(monthNum) ||
    Number.isNaN(yearNum) ||
    monthNum < 1 ||
    monthNum > 12
  ) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid month or year");
  }

  const startDate = new Date(yearNum, monthNum - 1, 1);
  const endDate = new Date(yearNum, monthNum, 0, 23, 59, 59, 999);

  const appointments = await Appointment.find({
    employee: req.user._id,
    appointmentDate: {
      $gte: startDate,
      $lte: endDate,
    },
    status: { $ne: "cancelled" },
  }).select("appointmentDate status");

  const data = appointments.map((item) => {
    const d = new Date(item.appointmentDate);

    return {
      date: d.getDate(),
      fullDate: formatLocalDate(d),
      status: item.status,
    };
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Calendar overview retrieved successfully",
    data,
  });
});

// =========================
// EMPLOYEE: GET DAILY BRIEFING
// =========================
export const getDailyBriefing = catchAsync(async (req, res) => {
  if (req.user.role !== "employee") {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Only employee can access daily briefing"
    );
  }

  const today = new Date();
  // Use separate date objects to calculate start and end of the day
  const startOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 0, 0, 0, 0); // Start at midnight
  const endOfDay = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59, 59, 999); // End just before midnight


  const appointments = await Appointment.find({
    employee: req.user._id,
    appointmentDate: {
      $gte: startOfDay, // Start of the day
      $lte: endOfDay,   // End of the day
    },
    status: {
      $in: ["upcoming", "rescheduled", "started", "ongoing", "completed"],
    },
  })
    .populate("client", "name email phoneNumber profileImage")
    .sort({ startTime: 1 });

  

  const totalAppointments = appointments.length;

  const urgentAppointments = appointments.filter(
    (item) => item.isUrgent === true || item.priority === "urgent"
  ).length;

  const firstAppointment =
    appointments.find((item) =>
      ["upcoming", "rescheduled", "started", "ongoing"].includes(item.status)
    ) || null;

  let description = "You have no appointments scheduled for today.";

  if (firstAppointment) {
    const clientName = getAppointmentGuestName(firstAppointment, "your client");
    description = `Your first appointment starts at ${firstAppointment.startTime} with ${clientName}. Traffic is light today, so you're on schedule.`;
  }

  const urgentText =
    urgentAppointments > 0
      ? `${totalAppointments} appointments today, ${urgentAppointments} urgent`
      : `${totalAppointments} appointments today`;

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Daily briefing retrieved successfully",
    data: {
      title: "Daily Briefing",
      subtitle: urgentText,
      description,
      buttonText: "See Details",
    },
  });
});


export const getAllEmployees = catchAsync(async (req, res) => {
  const { search, limit = 50, page = 1 } = req.query;

  // Only colleagues of the caller's own business (its employees and its owner).
  const ownerId = businessOwnerIdOf(req.user);
  if (!ownerId) throw new AppError(httpStatus.FORBIDDEN, "Only business owners and employees can list colleagues");
  const query = {
    _id: { $ne: req.user._id },
    $and: [{ $or: [{ role: "employee", businessOwnerId: ownerId }, { _id: ownerId }] }],
  };

  if (search) {
    const pattern = escapeRegex(String(search).slice(0, 100));
    query.$and.push({ $or: [
      { name: { $regex: pattern, $options: "i" } },
      { email: { $regex: pattern, $options: "i" } },
      { phoneNumber: { $regex: pattern, $options: "i" } },
    ] });
  }

  const skip = (Number(page) - 1) * Number(limit);

  const employees = await User.find(query)
    .select("name email phoneNumber profileImage role createdAt")
    .limit(Number(limit))
    .skip(skip)
    .sort({ createdAt: -1 });

  const total = await User.countDocuments(query);

  // =========================
  // DATE RANGE: TODAY + NEXT DAY
  // =========================
  const dates = [];
  for (let i = 0; i < 2; i++) {
    const d = new Date();
    d.setDate(d.getDate() + i);
    dates.push(d);
  }

  const WORK_START = "08:00";
  const WORK_END = "17:00";

  const resultEmployees = await Promise.all(
    employees.map(async (emp) => {
      const employeeSlots = {};

      for (const date of dates) {
        const dayKey = date.toISOString().split("T")[0];

        const bookings = await Appointment.find({
          employee: emp._id,
          status: { $in: ["upcoming", "rescheduled", "started", "ongoing"] },
          appointmentDate: {
            $gte: new Date(date.setHours(0, 0, 0, 0)),
            $lte: new Date(date.setHours(23, 59, 59, 999)),
          },
        }).select("startTime endTime");

        // convert to minutes
        const busy = bookings
          .map((b) => ({
            start: timeToMin(b.startTime),
            end: timeToMin(b.endTime),
          }))
          .sort((a, b) => a.start - b.start);

        const free = [];
        let cursor = timeToMin(WORK_START);
        const end = timeToMin(WORK_END);

        for (const b of busy) {
          if (b.start > cursor) {
            free.push({
              startTime: minToTime(cursor),
              endTime: minToTime(b.start),
            });
          }
          cursor = Math.max(cursor, b.end);
        }

        if (cursor < end) {
          free.push({
            startTime: minToTime(cursor),
            endTime: minToTime(end),
          });
        }

        employeeSlots[dayKey] = free;
      }

      return {
        _id: emp._id,
        name: emp.name,
        email: emp.email,
        profileImage: emp.profileImage,
        availableSlots: employeeSlots,
      };
    })
  );

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employees available slots retrieved successfully",
    data: {
      employees: resultEmployees,
    },
  });
});


export const getMyBookings = catchAsync(async (req, res) => {
  if (req.user.role !== "user") {
    throw new AppError(
      httpStatus.FORBIDDEN,
      "Only user can access their bookings"
    );
  }

  const { status, page = 1, limit = 10 } = req.query;

  const query = {
    client: req.user._id,
  };

  // optional status filter
  if (status && status !== "all") {
    query.status = status;
  }

  const skip = (Number(page) - 1) * Number(limit);

  const bookings = await Appointment.find(query)
    .populate("employee", "name email phoneNumber profileImage")
    .populate("client", "name email phoneNumber")
    .sort({ appointmentDate: -1, startTime: 1 })
    .skip(skip)
    .limit(Number(limit));

  const total = await Appointment.countDocuments(query);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "My bookings retrieved successfully",
    data: {
      bookings,
      pagination: {
        total,
        page: Number(page),
        limit: Number(limit),
        totalPages: Math.ceil(total / limit),
      },
    },
  });
});
