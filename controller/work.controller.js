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
export const handleAttendance = catchAsync(async (req, res) => {
  const { action } = req.body;
  const userId = req.user?._id;
  const today = getTodayDateString();

  if (!userId) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not authenticated");
  }

  let attendance = await Attendance.findOne({ userId, date: today });
  const now = new Date();

  const officeStartTime = new Date();
  officeStartTime.setHours(8, 0, 0, 0);

  const officeEndTime = new Date();
  officeEndTime.setHours(17, 0, 0, 0);

  const formatWorkedTime = (minutes) => {
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;

    if (hours > 0 && remainingMinutes > 0) {
      return `${hours} hour ${remainingMinutes} min`;
    }

    if (hours > 0) {
      return `${hours} hour`;
    }

    return `${remainingMinutes} min`;
  };

  const buildResponseData = (attendanceDoc) => {
    const attendanceObj = attendanceDoc.toObject();
    const { totalWorkedMinutes, totalBreakMinutes, ...rest } = attendanceObj;

    return {
      _id: rest._id,
      userId: rest.userId,
      date: rest.date,
      checkInTime: rest.checkInTime,
      checkOutTime: rest.checkOutTime,
      totalWorkedTime: formatWorkedTime(totalWorkedMinutes || 0),
      totalBreakTime: formatWorkedTime(totalBreakMinutes || 0),
      breakStartTime: rest.breakStartTime || null,
      isOnBreak: rest.isOnBreak || false,
      isActiveSession: rest.isActiveSession,
      createdAt: rest.createdAt,
      updatedAt: rest.updatedAt,
      __v: rest.__v,
    };
  };

  if (action === "check-in") {
    if (now < officeStartTime) {
      throw new AppError(httpStatus.BAD_REQUEST, "Check-in starts at 8:00 AM");
    }

    if (now >= officeEndTime) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "Check-in is not allowed after 5:00 PM"
      );
    }

    if (attendance && attendance.isActiveSession) {
      throw new AppError(httpStatus.BAD_REQUEST, "Already checked in");
    }

    if (!attendance) {
      attendance = await Attendance.create({
        userId,
        date: today,
        checkInTime: now,
        checkOutTime: null,
        totalWorkedMinutes: 0,
        breakStartTime: null,
        totalBreakMinutes: 0,
        isOnBreak: false,
        isActiveSession: true,
      });
    } else {
      attendance.isActiveSession = true;
      attendance.checkOutTime = null;
      attendance.breakStartTime = null;
      attendance.isOnBreak = false;
      await attendance.save();
    }

    return sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "Checked in successfully",
      data: buildResponseData(attendance),
    });
  }

  if (action === "break") {
    if (!attendance || !attendance.checkInTime) {
      throw new AppError(httpStatus.BAD_REQUEST, "No check-in found");
    }

    if (!attendance.isActiveSession) {
      throw new AppError(httpStatus.BAD_REQUEST, "No active session");
    }

    if (attendance.isOnBreak) {
      const breakStartTime = new Date(attendance.breakStartTime);

      const breakMinutes = Math.floor(
        (now.getTime() - breakStartTime.getTime()) / (1000 * 60)
      );

      attendance.totalBreakMinutes =
        (attendance.totalBreakMinutes || 0) + Math.max(breakMinutes, 0);

      attendance.breakStartTime = null;
      attendance.isOnBreak = false;

      await attendance.save();

      return sendResponse(res, {
        statusCode: httpStatus.OK,
        success: true,
        message: "Break ended successfully",
        data: buildResponseData(attendance),
      });
    }

    attendance.breakStartTime = now;
    attendance.isOnBreak = true;

    await attendance.save();

    return sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "Break started successfully",
      data: buildResponseData(attendance),
    });
  }

  if (action === "check-out") {
    if (!attendance || !attendance.checkInTime) {
      throw new AppError(httpStatus.BAD_REQUEST, "No check-in found");
    }

    if (!attendance.isActiveSession) {
      throw new AppError(httpStatus.BAD_REQUEST, "No active session");
    }

    let totalBreakMinutes = attendance.totalBreakMinutes || 0;

    if (attendance.isOnBreak && attendance.breakStartTime) {
      const runningBreakMinutes = Math.floor(
        (now.getTime() - new Date(attendance.breakStartTime).getTime()) /
          (1000 * 60)
      );

      totalBreakMinutes += Math.max(runningBreakMinutes, 0);
      attendance.breakStartTime = null;
      attendance.isOnBreak = false;
    }

    let effectiveCheckInTime = new Date(attendance.checkInTime);

    if (effectiveCheckInTime < officeStartTime) {
      effectiveCheckInTime = officeStartTime;
    }

    const effectiveCheckOutTime = now > officeEndTime ? officeEndTime : now;

    let totalWorkedMinutes = Math.floor(
      (effectiveCheckOutTime.getTime() - effectiveCheckInTime.getTime()) /
        (1000 * 60)
    );

    totalWorkedMinutes = totalWorkedMinutes - totalBreakMinutes;

    if (totalWorkedMinutes < 0) {
      totalWorkedMinutes = 0;
    }

    attendance.checkOutTime = effectiveCheckOutTime;
    attendance.totalBreakMinutes = totalBreakMinutes;
    attendance.totalWorkedMinutes = totalWorkedMinutes;
    attendance.isActiveSession = false;

    await attendance.save();

    return sendResponse(res, {
      statusCode: httpStatus.OK,
      success: true,
      message: "Checked out successfully",
      data: buildResponseData(attendance),
    });
  }

  throw new AppError(httpStatus.BAD_REQUEST, "Invalid action");
});

export const getAttendanceData = catchAsync(async (req, res) => {
  const userId = req.user?._id;
  const today = getTodayDateString();

  if (!userId) {
    throw new AppError(httpStatus.UNAUTHORIZED, "User not authenticated");
  }

  const todayAttendance = await Attendance.findOne({
    userId,
    date: today,
  });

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

  const formatTime = (dateValue) => {
    if (!dateValue) return null;

    return new Date(dateValue).toLocaleTimeString("en-US", {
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

    const isHoliday = dayOfWeek === 5 || dayOfWeek === 6;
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

    if (status === "late") {
      summary.present += 1;
      summary.late += 1;
    } else {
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

  parsedStartDate.setHours(0, 0, 0, 0);
  parsedEndDate.setHours(0, 0, 0, 0);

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

  parsedStartDate.setHours(0, 0, 0, 0);
  parsedEndDate.setHours(0, 0, 0, 0);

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