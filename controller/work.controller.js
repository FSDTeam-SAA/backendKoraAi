import httpStatus from "http-status";
import Attendance from "../model/attendance.model.js";
import Leave from "../model/leave.model.js";
import LeaveBalance from "../model/leaveBalance.model.js";
import User from "../model/user.model.js";
import Employee from "../model/employee.model.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import AppError from "../errors/AppError.js";
import sendResponse from "../utils/sendResponse.js";
import catchAsync from "../utils/catchAsync.js";
import { createNotifications } from "../utils/notification.service.js";
import crypto from "node:crypto";
import { NvMembership } from "../model/novyaMembership.model.js";
import { NvOrganization } from "../model/novyaOrg.model.js";
import { timeSnapshot, captureCustomerTime } from "../utils/customerTime.js";
import { deskTimezone, wallClock } from "../utils/frontDeskScope.js";

const getTodayDateString = () => {
  return new Date().toISOString().split("T")[0];
};

const calculateLeaveDays = (startDate, endDate) => {
  const start = new Date(startDate);
  const end = new Date(endDate);

  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);

  const diffTime = end.getTime() - start.getTime();

  return Math.floor(diffTime / (1000 * 60 * 60 * 24)) + 1;
};

const getLeaveBalanceKey = (leaveType) => {
  if (leaveType === "Casual Leave") return "casualLeave";
  if (leaveType === "Sick Leave") return "sickLeave";
  if (leaveType === "Leave Without Pay") return null;
  return null;
};

const formatDateOnly = (dateValue) => {
  return new Date(dateValue).toISOString().split("T")[0];
};

// ================= ATTENDANCE =================

// 
// The employee's active business: from the x-organization-id header, or their only membership.
async function employeeOrganization(req) {
  const memberships = await NvMembership.find({ user_id: req.user._id, status: "active", role: { $in: ["employee", "manager", "front_desk"] } }).select("org_id").lean();
  const wanted = req.headers["x-organization-id"];
  const ids = memberships.map((m) => String(m.org_id)).filter((id) => !wanted || id === String(wanted));
  const orgs = await NvOrganization.find({ _id: { $in: ids }, status: { $nin: ["suspended", "churned"] } }).select("_id").lean();
  if (!orgs.length) throw new AppError(403, "No active business membership. Contact your manager.");
  if (orgs.length > 1) throw new AppError(400, "Select an organization");
  return orgs[0]._id;
}

const legacyKinds = {
  "check-in": "clock_in", check_in: "clock_in", clock_in: "clock_in",
  "check-out": "clock_out", check_out: "clock_out", clock_out: "clock_out",
  break_start: "break_start", "start-break": "break_start",
  break_end: "break_end", "end-break": "break_end",
};

/**
 * POST /work/attendance { action: "check-in" | "break" | "check-out" | ... }
 * Employee app attendance. Each action is recorded as a versioned time event (the same
 * engine as /business/mobile/time), so the owner dashboard sees it. "break" toggles
 * based on the current server state, read inside the same request.
 */
export const handleAttendance = catchAsync(async (req, res) => {
  if (req.user.role !== "employee") throw new AppError(httpStatus.FORBIDDEN, "Only employees record attendance");
  const action = String(req.body?.action || "").trim().toLowerCase();
  const orgId = await employeeOrganization(req);
  const before = await timeSnapshot(req.user._id, orgId);
  const kind = action === "break" ? (before.state === "break" ? "break_end" : "break_start") : legacyKinds[action];
  if (!kind) throw new AppError(httpStatus.BAD_REQUEST, "Unknown attendance action");
  if (!before.actions.includes(kind)) {
    const messages = { clock_in: "You are already checked in", clock_out: "You are not checked in", break_start: "Check in before starting a break", break_end: "You are not on a break" };
    throw new AppError(httpStatus.CONFLICT, messages[kind] || "Attendance action not allowed now");
  }
  const { snapshot } = await captureCustomerTime({
    userId: req.user._id,
    orgId,
    body: { kind, occurredAt: new Date().toISOString(), deviceId: `app-${req.user._id}`, operationId: crypto.randomUUID(), expectedRevision: before.revision },
  });
  const row = await Attendance.findOne({ userId: req.user._id, org_id: orgId }).sort({ checkInTime: -1, _id: -1 });
  const minutes = row?.totalWorkedMinutes || 0;
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: { clock_in: "Checked in", clock_out: "Checked out", break_start: "Break started", break_end: "Break ended" }[kind],
    data: {
      _id: row?._id,
      userId: req.user._id,
      date: row?.date,
      checkInTime: row?.checkInTime,
      checkOutTime: row?.checkOutTime,
      totalWorkedTime: `${Math.floor(minutes / 60)} hour ${minutes % 60} min`,
      isActiveSession: snapshot.state !== "off",
      isOnBreak: snapshot.state === "break",
      state: snapshot.state,
      createdAt: row?.createdAt,
      updatedAt: row?.updatedAt,
      __v: row?.__v ?? 0,
    },
  });
});
export const getAttendanceData = catchAsync(async (req, res) => {
  const userId = req.user?._id;
  const today = getTodayDateString();

  if (!userId) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not authenticated");
  }

  // The open shift (if any), otherwise today's record. Shift dates follow the business time
  // zone, so a UTC "today" alone can miss the current shift around midnight.
  const todayAttendance =
    (await Attendance.findOne({ userId, isActiveSession: true })) ||
    (await Attendance.findOne({ userId, date: today })) ||
    (await Attendance.findOne({ userId }).sort({ checkInTime: -1, _id: -1 }).then((row) => (row && row.checkInTime && Date.now() - row.checkInTime < 86400000 ? row : null)));

  const records = await Attendance.find({ userId });

  const daysPresent = records.filter((r) => r.checkInTime).length;

  const totalMinutes = records.reduce(
    (sum, r) => sum + (r.totalWorkedMinutes || 0),
    0
  );

  const avgHours =
    daysPresent > 0 ? (totalMinutes / 60 / daysPresent).toFixed(1) : 0;

  const formatWorkedTime = (minutes) => {
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;

    if (hours > 0 && remainingMinutes > 0) {
      return `${hours} hour ${remainingMinutes} min`;
    }
    if (hours > 0) return `${hours} hour`;
    return `${remainingMinutes} min`;
  };

  let formattedTodayAttendance = null;

  if (todayAttendance) {
    const obj = todayAttendance.toObject();

    formattedTodayAttendance = {
      _id: obj._id,
      userId: obj.userId,
      date: obj.date,
      checkInTime: obj.checkInTime,
      checkOutTime: obj.checkOutTime,
      totalWorkedTime: formatWorkedTime(obj.totalWorkedMinutes || 0),
      isActiveSession: obj.isActiveSession,
      isOnBreak: Boolean(obj.isOnBreak),
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
      __v: obj.__v,
    };
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Attendance data fetched",
    data: {
      todayAttendance: formattedTodayAttendance,
      summary: {
        daysPresent,
        averageDailyHours: Number(avgHours),
      },
      // The employee's planned shift, as set by the owner (Team > Schedule).
      shift: await Employee.findOne({ userId }).select("workingHours daysOff").lean().then((e) => e ? { start: e.workingHours?.start || null, end: e.workingHours?.end || null, daysOff: e.daysOff || [] } : null),
    },
  });
});

// export const getAllAttendanceRecords = catchAsync(async (req, res) => {
//   const userId = req.user?._id;

//   if (!userId) {
//     throw new AppError(httpStatus.UNAUTHORIZED, "User not authenticated");
//   }

//   const records = await Attendance.find({ userId }).sort({ date: -1 });

//   const formatWorkedTime = (minutes) => {
//     const hours = Math.floor(minutes / 60);
//     const remainingMinutes = minutes % 60;

//     if (hours > 0 && remainingMinutes > 0) {
//       return `${hours} hour ${remainingMinutes} min`;
//     }

//     if (hours > 0) {
//       return `${hours} hour`;
//     }

//     return `${remainingMinutes} min`;
//   };

//   const formattedRecords = records.map((record) => {
//     const obj = record.toObject();

//     return {
//       _id: obj._id,
//       userId: obj.userId,
//       date: obj.date,
//       checkInTime: obj.checkInTime,
//       checkOutTime: obj.checkOutTime,
//       totalWorkedTime: formatWorkedTime(obj.totalWorkedMinutes || 0),
//       isActiveSession: obj.isActiveSession,
//       createdAt: obj.createdAt,
//       updatedAt: obj.updatedAt,
//       __v: obj.__v,
//     };
//   });

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "All attendance records fetched",
//     data: formattedRecords,
//   });
// });


// export const getAllAttendanceRecords = catchAsync(async (req, res) => {
//   const userId = req.user?._id;
//   const { month, year } = req.query;

//   if (!userId) {
//     throw new AppError(httpStatus.UNAUTHORIZED, "User not authenticated");
//   }

//   if (!month || !year) {
//     throw new AppError(httpStatus.BAD_REQUEST, "month and year are required");
//   }

//   const monthNum = Number(month);
//   const yearNum = Number(year);

//   if (
//     Number.isNaN(monthNum) ||
//     Number.isNaN(yearNum) ||
//     monthNum < 1 ||
//     monthNum > 12
//   ) {
//     throw new AppError(httpStatus.BAD_REQUEST, "Invalid month or year");
//   }

//   const pad = (value) => String(value).padStart(2, "0");

//   const formatWorkedTime = (minutes) => {
//     const hours = Math.floor(minutes / 60);
//     const remainingMinutes = minutes % 60;

//     if (hours > 0 && remainingMinutes > 0) {
//       return `${hours} hour ${remainingMinutes} min`;
//     }

//     if (hours > 0) return `${hours} hour`;

//     return `${remainingMinutes} min`;
//   };

//   const formatTime = (dateValue) => {
//     if (!dateValue) return null;

//     return new Date(dateValue).toLocaleTimeString("en-US", {
//       hour: "numeric",
//       minute: "2-digit",
//       hour12: true,
//     });
//   };

//   const totalDays = new Date(yearNum, monthNum, 0).getDate();

//   const records = await Attendance.find({
//     userId,
//     date: {
//       $gte: `${yearNum}-${pad(monthNum)}-01`,
//       $lte: `${yearNum}-${pad(monthNum)}-${pad(totalDays)}`,
//     },
//   }).sort({ date: -1 });

//   const attendanceMap = {};

//   records.forEach((record) => {
//     attendanceMap[record.date] = record;
//   });

//   const summary = {
//     present: 0,
//     absent: 0,
//     late: 0,
//     holiday: 0,
//   };

//   const days = [];

//   for (let day = 1; day <= totalDays; day++) {
//     const dateKey = `${yearNum}-${pad(monthNum)}-${pad(day)}`;
//     const currentDate = new Date(yearNum, monthNum - 1, day);
//     const dayOfWeek = currentDate.getDay();

//     const isHoliday = dayOfWeek === 5 || dayOfWeek === 6; // Friday/Saturday
//     const record = attendanceMap[dateKey];

//     let status = "absent";

//     if (isHoliday && !record) {
//       status = "holiday";
//     } else if (record?.checkInTime) {
//       const checkIn = new Date(record.checkInTime);
//       const officeStart = new Date(checkIn);
//       officeStart.setHours(8, 0, 0, 0);

//       status = checkIn > officeStart ? "late" : "present";
//     }

//     summary[status] += 1;

//     days.push({
//       date: dateKey,
//       day,
//       status,
//       checkInTime: record?.checkInTime || null,
//       checkOutTime: record?.checkOutTime || null,
//       totalWorkedTime: formatWorkedTime(record?.totalWorkedMinutes || 0),
//       totalBreakTime: formatWorkedTime(record?.totalBreakMinutes || 0),
//       isActiveSession: record?.isActiveSession || false,
//       isOnBreak: record?.isOnBreak || false,
//     });
//   }

//   const activitySummary = records.map((record) => ({
//     _id: record._id,
//     date: record.date,
//     day: new Date(record.date).toLocaleDateString("en-US", {
//       month: "short",
//       day: "numeric",
//       year: "numeric",
//     }),
//     checkIn: {
//       label: "Check in",
//       time: formatTime(record.checkInTime),
//       rawTime: record.checkInTime,
//     },
//     checkOut: {
//       label: "Check Out",
//       time: formatTime(record.checkOutTime),
//       rawTime: record.checkOutTime,
//     },
//     totalWorkedTime: formatWorkedTime(record.totalWorkedMinutes || 0),
//     totalBreakTime: formatWorkedTime(record.totalBreakMinutes || 0),
//     isActiveSession: record.isActiveSession,
//     isOnBreak: record.isOnBreak,
//   }));

//   sendResponse(res, {
//     statusCode: httpStatus.OK,
//     success: true,
//     message: "Attendance records fetched successfully",
//     data: {
//       month: monthNum,
//       year: yearNum,
//       summary,
//       days,
//       activitySummary,
//     },
//   });
// });


export const getAllAttendanceRecords = catchAsync(async (req, res) => {
  const userId = req.user?._id;
  const { month, year } = req.query;

  if (!userId) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not authenticated");
  }

  const now = new Date();

  const monthNum = Number(month || now.getMonth() + 1);
  const yearNum = Number(year || now.getFullYear());

  if (
    Number.isNaN(monthNum) ||
    Number.isNaN(yearNum) ||
    monthNum < 1 ||
    monthNum > 12
  ) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid month or year");
  }

  const pad = (value) => String(value).padStart(2, "0");

  const formatWorkedTime = (minutes) => {
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;

    if (hours > 0 && remainingMinutes > 0) {
      return `${hours} hour ${remainingMinutes} min`;
    }

    if (hours > 0) return `${hours} hour`;

    return `${remainingMinutes} min`;
  };

  // Days, lateness and clock times follow the employee's shift in the business time zone.
  const employee = await Employee.findOne({ userId }).select("owner_id workingHours daysOff createdAt").lean();
  const timezone = employee ? await deskTimezone(employee.owner_id) : "UTC";
  const today = wallClock(now, timezone).day;
  const joined = employee?.createdAt ? wallClock(employee.createdAt, timezone).day : null;
  const daysOff = employee?.daysOff?.length ? employee.daysOff.map((d) => String(d).toLowerCase()) : ["friday", "saturday"];
  const shiftStart = /^([01]?\d|2[0-3]):[0-5]\d$/.test(employee?.workingHours?.start || "") ? employee.workingHours.start.padStart(5, "0") : "09:00";
  const weekdays = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

  const formatTime = (dateValue) => {
    if (!dateValue) return null;

    return new Date(dateValue).toLocaleTimeString("en-US", {
      timeZone: timezone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
  };

  const totalDays = new Date(yearNum, monthNum, 0).getDate();

  const records = await Attendance.find({
    userId,
    date: {
      $gte: `${yearNum}-${pad(monthNum)}-01`,
      $lte: `${yearNum}-${pad(monthNum)}-${pad(totalDays)}`,
    },
  }).sort({ date: -1 });

  const attendanceMap = {};

  records.forEach((record) => {
    attendanceMap[record.date] = record;
  });

  const summary = {
    present: 0,
    absent: 0,
    late: 0,
    holiday: 0,
  };

  const days = [];

  for (let day = 1; day <= totalDays; day++) {
    const dateKey = `${yearNum}-${pad(monthNum)}-${pad(day)}`;
    const currentDate = new Date(yearNum, monthNum - 1, day);
    const dayOfWeek = currentDate.getDay();

    const isHoliday = daysOff.includes(weekdays[dayOfWeek]);
    const record = attendanceMap[dateKey];

    let status = "absent";

    // Nobody is absent on a day that has not finished yet, or before they joined.
    if (!record && !isHoliday && (dateKey >= today || (joined && dateKey < joined))) {
      status = "upcoming";
    } else if (isHoliday && !record) {
      status = "holiday";
    } else if (record?.checkInTime) {
      const checkIn = new Date(record.checkInTime);
      status = wallClock(checkIn, timezone).time > shiftStart ? "late" : "present";
    }

    if (status === "late") {
      summary.present += 1;
      summary.late += 1;
    } else if (status !== "upcoming") {
      summary[status] += 1;
    }

    days.push({
      date: dateKey,
      day,
      status,
      checkInTime: record?.checkInTime || null,
      checkOutTime: record?.checkOutTime || null,
      totalWorkedTime: formatWorkedTime(record?.totalWorkedMinutes || 0),
      totalBreakTime: formatWorkedTime(record?.totalBreakMinutes || 0),
      isActiveSession: record?.isActiveSession || false,
      isOnBreak: record?.isOnBreak || false,
    });
  }

  const activitySummary = records.map((record) => ({
    _id: record._id,
    date: record.date,
    day: new Date(record.date).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    }),
    checkIn: {
      label: "Check in",
      time: formatTime(record.checkInTime),
      rawTime: record.checkInTime,
    },
    checkOut: {
      label: "Check Out",
      time: formatTime(record.checkOutTime),
      rawTime: record.checkOutTime,
    },
    totalWorkedTime: formatWorkedTime(record.totalWorkedMinutes || 0),
    totalBreakTime: formatWorkedTime(record.totalBreakMinutes || 0),
    isActiveSession: record.isActiveSession,
    isOnBreak: record.isOnBreak,
  }));

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Attendance records fetched successfully",
    data: {
      month: monthNum,
      year: yearNum,
      summary,
      days,
      activitySummary,
    },
  });
});


// ================= LEAVE =================

export const createLeave = catchAsync(async (req, res) => {
  const { startDate, endDate, leaveType, reason } = req.body;

  if (!startDate || !endDate || !leaveType || !reason?.trim()) {
    throw new AppError(httpStatus.BAD_REQUEST, "All fields required");
  }

  const parsedStartDate = new Date(startDate);
  const parsedEndDate = new Date(endDate);

  if (
    Number.isNaN(parsedStartDate.getTime()) ||
    Number.isNaN(parsedEndDate.getTime())
  ) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid date format");
  }

  // Leave is whole calendar days: keep the chosen date whatever timezone the server runs in.
  parsedStartDate.setUTCHours(0, 0, 0, 0);
  parsedEndDate.setUTCHours(0, 0, 0, 0);

  if (parsedEndDate < parsedStartDate) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid date range");
  }

  const validLeaveTypes = [
    "Casual Leave",
    "Sick Leave",
    "Leave Without Pay",
  ];

  if (!validLeaveTypes.includes(leaveType)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid leave type");
  }

  const existingLeave = await Leave.findOne({
    user: req.user._id,
    status: { $in: ["Pending", "Approved"] },
    startDate: { $lte: parsedEndDate },
    endDate: { $gte: parsedStartDate },
  });

  if (existingLeave) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "You already have a leave request in this date range"
    );
  }

  const totalDays = calculateLeaveDays(parsedStartDate, parsedEndDate);

  let attachments = [];

  if (req.files && req.files.length > 0) {
    const uploadedFiles = await Promise.all(
      req.files.map(async (file) => {
        const upload = await uploadOnCloudinary(file.buffer);

        return {
          public_id: upload.public_id,
          url: upload.secure_url,
        };
      })
    );

    attachments = uploadedFiles;
  }

  const leave = await Leave.create({
    user: req.user._id,
    startDate: parsedStartDate,
    endDate: parsedEndDate,
    leaveType,
    reason: reason.trim(),
    totalDays,
    attachments,
  });

  // Notify the employee's business owner (falls back to admins if not linked)
  let reviewerIds = [];
  if (req.user.businessOwnerId) {
    reviewerIds = [req.user.businessOwnerId.toString()];
  } else {
    const admins = await User.find({ role: "admin" }).select("_id");
    reviewerIds = admins.map((reviewer) => reviewer._id.toString());
  }

  await createNotifications({
    recipients: reviewerIds,
    sender: req.user._id,
    type: "leave",
    title: "New leave request",
    body: `${req.user.name} requested ${leave.leaveType} from ${formatDateOnly(leave.startDate)} to ${formatDateOnly(leave.endDate)}`,
    link: `/requests`,
    reference: leave._id,
    referenceModel: "Leave",
    metadata: {
      leaveType: leave.leaveType,
      status: leave.status,
    },
  });

  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Leave request created",
    data: leave,
  });
});

export const getMyLeaves = catchAsync(async (req, res) => {
  const leaves = await Leave.find({ user: req.user._id }).sort({
    createdAt: -1,
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Leaves fetched",
    data: leaves,
  });
});

// Business owner: all leave requests submitted by their employees
export const getTeamLeaves = catchAsync(async (req, res) => {
  const employees = await Employee.find({ owner_id: req.user._id }).select(
    "userId position"
  );

  const userIds = employees.map((employee) => employee.userId).filter(Boolean);

  const positionByUser = {};
  employees.forEach((employee) => {
    positionByUser[String(employee.userId)] = employee.position;
  });

  const leaves = await Leave.find({ user: { $in: userIds } })
    .populate("user", "name email phoneNumber profileImage")
    .sort({ createdAt: -1 });

  const data = leaves.map((leave) => {
    const obj = leave.toObject();
    return {
      ...obj,
      position: positionByUser[String(leave.user?._id)] || "Employee",
    };
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Team leaves fetched",
    data,
    meta: {
      total: data.length,
      pending: data.filter((item) => item.status === "Pending").length,
    },
  });
});

export const getLeaveById = catchAsync(async (req, res) => {
  const leave = await Leave.findById(req.params.id);

  if (!leave) {
    throw new AppError(httpStatus.NOT_FOUND, "Leave not found");
  }

  if (leave.user.toString() !== req.user._id.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "You are not authorized");
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Leave fetched",
    data: leave,
  });
});

export const updateLeaveAction = catchAsync(async (req, res) => {
  const { status, reviewNote } = req.body;
  const leave = await Leave.findById(req.params.id);

  if (!leave) {
    throw new AppError(httpStatus.NOT_FOUND, "Leave not found");
  }

  // A business owner may only act on leaves submitted by their own employees
  if (req.user.role === "business_owner") {
    const ownEmployee = await Employee.findOne({
      owner_id: req.user._id,
      userId: leave.user,
    });

    if (!ownEmployee) {
      throw new AppError(httpStatus.FORBIDDEN, "This leave does not belong to your team");
    }
  }

  if (!["Approved", "Rejected"].includes(status)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid status");
  }

  if (leave.status !== "Pending") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "This leave request has already been processed"
    );
  }

  leave.status = status;
  leave.reviewedBy = req.user._id;
  leave.reviewNote = reviewNote || "";

  if (status === "Approved") {
    let balance = await LeaveBalance.findOne({ user: leave.user });

    if (!balance) {
      balance = await LeaveBalance.create({ user: leave.user });
    }

    const key = getLeaveBalanceKey(leave.leaveType);

    if (key) {
      const available = balance[key].total - balance[key].used;

      if (leave.totalDays > available) {
        throw new AppError(
          httpStatus.BAD_REQUEST,
          `Not enough ${leave.leaveType} balance`
        );
      }

      balance[key].used += leave.totalDays;
      await balance.save();
    }
  }

  await leave.save();

  await createNotifications({
    recipient: leave.user,
    sender: req.user._id,
    type: "leave",
    title: `Leave ${status.toLowerCase()}`,
    body: `${req.user.name} ${status.toLowerCase()} your leave request for ${leave.leaveType}`,
    link: `/work/leave/${leave._id}`,
    reference: leave._id,
    referenceModel: "Leave",
    metadata: {
      status: leave.status,
      reviewNote: leave.reviewNote,
    },
  });

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: `Leave ${status.toLowerCase()} successfully`,
    data: leave,
  });
});

// ================= LEAVE BALANCE =================

export const getMyLeaveBalance = catchAsync(async (req, res) => {
  let balance = await LeaveBalance.findOne({ user: req.user._id });

  if (!balance) {
    balance = await LeaveBalance.create({ user: req.user._id });
  }

  const formattedBalance = {
    "Casual Leave": {
      total: balance.casualLeave?.total || 0,
      used: balance.casualLeave?.used || 0,
      remaining:
        (balance.casualLeave?.total || 0) -
        (balance.casualLeave?.used || 0),
    },

    "Sick Leave": {
      total: balance.sickLeave?.total || 0,
      used: balance.sickLeave?.used || 0,
      remaining:
        (balance.sickLeave?.total || 0) -
        (balance.sickLeave?.used || 0),
    },

    "Leave Without Pay": {
      total: balance.leaveWithoutPay?.total || 0,
      used: balance.leaveWithoutPay?.used || 0,
      remaining:
        (balance.leaveWithoutPay?.total || 0) -
        (balance.leaveWithoutPay?.used || 0),
    },
  };

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Leave balance fetched",
    data: {
      _id: balance._id,
      user: balance.user,
      createdAt: balance.createdAt,
      updatedAt: balance.updatedAt,
      __v: balance.__v,

      balances: formattedBalance, // main structured part
    },
  });
});



/*export const updateMyLeave = catchAsync(async (req, res) => {
  const { startDate, endDate, leaveType, reason } = req.body;

  const leave = await Leave.findById(req.params.id);

  if (!leave) {
    throw new AppError(httpStatus.NOT_FOUND, "Leave not found");
  }

  if (leave.user.toString() !== req.user._id.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "You are not authorized");
  }

  if (leave.status !== "Pending") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Only pending leave requests can be updated"
    );
  }

  const parsedStartDate = startDate ? new Date(startDate) : new Date(leave.startDate);
  const parsedEndDate = endDate ? new Date(endDate) : new Date(leave.endDate);
  const finalLeaveType = leaveType || leave.leaveType;
  const finalReason = reason?.trim() || leave.reason;

  if (
    Number.isNaN(parsedStartDate.getTime()) ||
    Number.isNaN(parsedEndDate.getTime())
  ) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid date format");
  }

  parsedStartDate.setUTCHours(0, 0, 0, 0);
  parsedEndDate.setUTCHours(0, 0, 0, 0);

  if (parsedEndDate < parsedStartDate) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid date range");
  }

  const validLeaveTypes = [
    "Casual Leave",
    "Sick Leave",
    "Leave Without Pay",
  ];

  if (!validLeaveTypes.includes(finalLeaveType)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid leave type");
  }

  if (!finalReason?.trim()) {
    throw new AppError(httpStatus.BAD_REQUEST, "Reason is required");
  }

  const existingLeave = await Leave.findOne({
    _id: { $ne: leave._id },
    user: req.user._id,
    status: { $in: ["Pending", "Approved"] },
    startDate: { $lte: parsedEndDate },
    endDate: { $gte: parsedStartDate },
  });

  if (existingLeave) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "You already have a leave request in this date range"
    );
  }

  const totalDays = calculateLeaveDays(parsedStartDate, parsedEndDate);

  let attachments = leave.attachments || [];

  if (req.files && req.files.length > 0) {
    const uploadedFiles = await Promise.all(
      req.files.map(async (file) => {
        const upload = await uploadOnCloudinary(file.buffer);

        return {
          public_id: upload.public_id,
          url: upload.secure_url,
        };
      })
    );

    attachments = uploadedFiles;
  }

  leave.startDate = parsedStartDate;
  leave.endDate = parsedEndDate;
  leave.leaveType = finalLeaveType;
  leave.reason = finalReason;
  leave.totalDays = totalDays;
  leave.attachments = attachments;

  await leave.save();

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Leave updated successfully",
    data: leave,
  });
});

export const deleteMyLeave = catchAsync(async (req, res) => {
  const leave = await Leave.findById(req.params.id);

  if (!leave) {
    throw new AppError(httpStatus.NOT_FOUND, "Leave not found");
  }

  if (leave.user.toString() !== req.user._id.toString()) {
    throw new AppError(httpStatus.FORBIDDEN, "You are not authorized");
  }

  if (leave.status !== "Pending") {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Only pending leave requests can be deleted"
    );
  }

  await Leave.findByIdAndDelete(req.params.id);

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Leave deleted successfully",
    data: null,
  });
});*/




export const getMonthlyAttendanceSummary = catchAsync(async (req, res) => {
  const userId = req.user?._id;
  const { month, year } = req.query;

  if (!userId) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not authenticated");
  }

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

  const formatWorkedTime = (minutes) => {
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;

    if (hours > 0 && remainingMinutes > 0) {
      return `${hours} hour ${remainingMinutes} min`;
    }

    if (hours > 0) return `${hours} hour`;

    return `${remainingMinutes} min`;
  };

  const pad = (value) => String(value).padStart(2, "0");

  const startDate = new Date(yearNum, monthNum - 1, 1);
  const endDate = new Date(yearNum, monthNum, 0);

  const records = await Attendance.find({
    userId,
    date: {
      $gte: `${yearNum}-${pad(monthNum)}-01`,
      $lte: `${yearNum}-${pad(monthNum)}-${pad(endDate.getDate())}`,
    },
  });

  const attendanceMap = {};
  records.forEach((record) => {
    attendanceMap[record.date] = record;
  });

  const summary = {
    present: 0,
    absent: 0,
    late: 0,
    holiday: 0,
  };

  const days = [];

  for (let day = 1; day <= endDate.getDate(); day++) {
    const currentDate = new Date(yearNum, monthNum - 1, day);
    const dateKey = `${yearNum}-${pad(monthNum)}-${pad(day)}`;

    const dayOfWeek = currentDate.getDay();
    const isHoliday = dayOfWeek === 5 || dayOfWeek === 6; // Friday/Saturday

    const record = attendanceMap[dateKey];

    let status = "absent";

    if (isHoliday && !record) {
      status = "holiday";
    } else if (record?.checkInTime) {
      const checkIn = new Date(record.checkInTime);
      const officeStart = new Date(checkIn);
      officeStart.setHours(8, 0, 0, 0);

      status = checkIn > officeStart ? "late" : "present";
    }

    summary[status] += 1;

    days.push({
      date: dateKey,
      day,
      status,
      checkInTime: record?.checkInTime || null,
      checkOutTime: record?.checkOutTime || null,
      totalWorkedTime: formatWorkedTime(record?.totalWorkedMinutes || 0),
      totalBreakTime: formatWorkedTime(record?.totalBreakMinutes || 0),
      isActiveSession: record?.isActiveSession || false,
      isOnBreak: record?.isOnBreak || false,
    });
  }

  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Monthly attendance summary fetched",
    data: {
      month: monthNum,
      year: yearNum,
      summary,
      days,
    },
  });
});