import mongoose from "mongoose";
import httpStatus from "http-status";
import FreeSlot from "../model/freeSlot.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import Employee from "../model/employee.model.js";

export const getFreeSlots = catchAsync(async (req, res) => {
  const { employees_id, startDate, endDate } = req.query;

  // Build filter object
  const filter = { isBooked: false };
  // Slots are visible to the business that owns them (and to platform administrators).
  if (req.user.role === "business_owner") filter.owner_id = req.user._id;
  else if (req.user.role === "employee") {
    const employee = await Employee.findOne({ userId: req.user._id }).select("owner_id").lean();
    if (!employee) throw new AppError(403, "You do not have access to these slots");
    filter.owner_id = employee.owner_id;
  } else if (req.user.role !== "admin") throw new AppError(403, "You do not have access to these slots");
  
  // Add employee filter if provided
  if (employees_id) {
    if (!mongoose.Types.ObjectId.isValid(employees_id)) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
    }
    filter.employees_id = employees_id;
  }
  
  // Add date range filter if provided
  if (startDate && endDate) {
    const start = new Date(startDate);
    const end = new Date(endDate);
    
    if (isNaN(start.getTime()) || isNaN(end.getTime())) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid date format");
    }
    
    if (start > end) {
      throw new AppError(httpStatus.BAD_REQUEST, "Start date must be before end date");
    }
    
    filter.slot_date = {
      $gte: start,
      $lte: end
    };
  } else {
    // Default to next 7 days if no date range provided
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    
    const nextWeek = new Date(today);
    nextWeek.setDate(nextWeek.getDate() + 7);
    
    filter.slot_date = {
      $gte: today,
      $lte: nextWeek
    };
  }

  // Fetch free slots
  const slots = await FreeSlot.find(filter)
    .populate("employees_id", "name profileImage position")
    .sort({ slot_date: 1, start_time: 1 });

  // Group slots by date for better response structure
  const slotsByDate = slots.reduce((acc, slot) => {
    const dateKey = slot.slot_date.toISOString().split('T')[0];
    if (!acc[dateKey]) {
      acc[dateKey] = [];
    }
    acc[dateKey].push(slot);
    return acc;
  }, {});

  // Calculate summary statistics
  const summary = {
    totalSlots: slots.length,
    uniqueEmployees: new Set(slots.map(s => s.employees_id?._id?.toString())).size,
    dateRange: {
      start: startDate || filter.slot_date.$gte.toISOString(),
      end: endDate || filter.slot_date.$lte.toISOString()
    }
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Free slots fetched successfully",
    data: slots,
    meta: {
      slotsByDate,
      summary,
      totalSlots: slots.length
    }
  });
});

export const createFreeSlot = catchAsync(async (req, res) => {
  const { employees_id, slot_date, start_time, end_time } = req.body;
  const userId = req.user._id;

  // Validate required fields
  if (!employees_id || !slot_date || !start_time || !end_time) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: employees_id, slot_date, start_time, and end_time must be provided"
    );
  }

  // Validate employee ID
  if (!mongoose.Types.ObjectId.isValid(employees_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Validate date
  if (!await Employee.exists({ userId: employees_id, owner_id: userId })) {
    throw new AppError(httpStatus.NOT_FOUND, "Employee not found");
  }

  const slotDate = new Date(slot_date);
  if (isNaN(slotDate.getTime())) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid slot date format");
  }

  // Validate time format (HH:MM)
  const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
  if (!timeRegex.test(start_time) || !timeRegex.test(end_time)) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Time must be in HH:MM format (e.g., 09:00, 17:30)"
    );
  }

  // Validate that end time is after start time
  if (start_time >= end_time) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "End time must be after start time"
    );
  }

  // Check for overlapping slots
  const overlappingSlot = await FreeSlot.findOne({
    employees_id,
    slot_date: slotDate,
    isBooked: false,
    $or: [
      {
        start_time: { $lt: end_time },
        end_time: { $gt: start_time }
      }
    ]
  });

  if (overlappingSlot) {
    throw new AppError(
      httpStatus.CONFLICT,
      "This time slot overlaps with an existing free slot"
    );
  }

  // Create free slot
  const slot = await FreeSlot.create({
    employees_id,
    owner_id: userId,
    slot_date: slotDate,
    start_time,
    end_time,
    isBooked: false
  });

  // Populate employee data
  const populatedSlot = await FreeSlot.findById(slot._id)
    .populate("employees_id", "name profileImage position");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Free slot created successfully",
    data: populatedSlot
  });
});

export const updateFreeSlot = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = Object.fromEntries(["slot_date", "start_time", "end_time"].filter((key) => req.body?.[key] !== undefined).map((key) => [key, req.body[key]]));

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid slot ID");
  }

  // Check if slot exists and is not booked
  const existingSlot = await FreeSlot.findOne({ _id: id, owner_id: req.user._id });
  if (!existingSlot) {
    throw new AppError(httpStatus.NOT_FOUND, "Free slot not found");
  }

  if (existingSlot.isBooked) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot update a booked slot"
    );
  }

  // Validate and sanitize update data
  if (updateData.slot_date) {
    const slotDate = new Date(updateData.slot_date);
    if (isNaN(slotDate.getTime())) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid slot date format");
    }
    updateData.slot_date = slotDate;
  }

  if (updateData.start_time || updateData.end_time) {
    const startTime = updateData.start_time || existingSlot.start_time;
    const endTime = updateData.end_time || existingSlot.end_time;
    
    const timeRegex = /^([0-1]?[0-9]|2[0-3]):[0-5][0-9]$/;
    if (!timeRegex.test(startTime) || !timeRegex.test(endTime)) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "Time must be in HH:MM format (e.g., 09:00, 17:30)"
      );
    }
    
    if (startTime >= endTime) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "End time must be after start time"
      );
    }
  }

  // Check for overlapping slots if time or date changed
  if (updateData.start_time || updateData.end_time || updateData.slot_date) {
    const checkDate = updateData.slot_date || existingSlot.slot_date;
    const checkStart = updateData.start_time || existingSlot.start_time;
    const checkEnd = updateData.end_time || existingSlot.end_time;

    const overlappingSlot = await FreeSlot.findOne({
      _id: { $ne: id },
      employees_id: existingSlot.employees_id,
      slot_date: checkDate,
      isBooked: false,
      $or: [
        {
          start_time: { $lt: checkEnd },
          end_time: { $gt: checkStart }
        }
      ]
    });

    if (overlappingSlot) {
      throw new AppError(
        httpStatus.CONFLICT,
        "This time slot overlaps with an existing free slot"
      );
    }
  }

  // Update slot
  const slot = await FreeSlot.findByIdAndUpdate(
    id,
    updateData,
    { returnDocument: 'after', runValidators: true }
  ).populate("employees_id", "name profileImage position");

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Free slot updated successfully",
    data: slot
  });
});

export const deleteFreeSlot = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid slot ID");
  }

  // Check if slot exists
  const slot = await FreeSlot.findOne({ _id: id, owner_id: req.user._id });
  if (!slot) {
    throw new AppError(httpStatus.NOT_FOUND, "Free slot not found");
  }

  // Check if slot is booked
  if (slot.isBooked) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot delete a booked slot. The slot has been reserved."
    );
  }

  // Check if slot date is in the past
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  if (slot.slot_date < today) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Cannot delete slots from past dates"
    );
  }

  // Delete slot
  await FreeSlot.findByIdAndDelete(id);

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Free slot deleted successfully",
    data: null
  });
});


// Get available slots for a specific employee on a specific date
export const getEmployeeFreeSlotsByDate = catchAsync(async (req, res) => {
  const { employeeId } = req.params;
  const { date } = req.query;

  // Validate employee ID
  if (!mongoose.Types.ObjectId.isValid(employeeId)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Validate date
  if (!date) {
    throw new AppError(httpStatus.BAD_REQUEST, "Date is required");
  }

  const slotDate = new Date(date);
  if (isNaN(slotDate.getTime())) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid date format");
  }

  // Find slots for the employee on the given date
  const slots = await FreeSlot.find({
    employees_id: employeeId,
    slot_date: {
      $gte: new Date(slotDate.setHours(0, 0, 0, 0)),
      $lt: new Date(slotDate.setHours(23, 59, 59, 999))
    },
    isBooked: false
  }).sort({ start_time: 1 });

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Employee free slots fetched successfully",
    data: slots,
    meta: {
      employeeId,
      date: slotDate.toISOString().split('T')[0],
      totalAvailable: slots.length
    }
  });
});



//OPTIONAL
// Bulk create free slots for a week
export const bulkCreateFreeSlots = catchAsync(async (req, res) => {
  const { employees_id, start_date, end_date, start_time, end_time, repeat_days } = req.body;
  const userId = req.user._id;

  // Validate input
  if (!employees_id || !start_date || !end_date || !start_time || !end_time) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: employees_id, start_date, end_date, start_time, end_time"
    );
  }

  // Validate employee ID
  if (!mongoose.Types.ObjectId.isValid(employees_id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
  }

  // Parse dates
  const startDate = new Date(start_date);
  const endDate = new Date(end_date);
  
  if (isNaN(startDate.getTime()) || isNaN(endDate.getTime())) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid date format");
  }

  if (startDate > endDate) {
    throw new AppError(httpStatus.BAD_REQUEST, "Start date must be before end date");
  }

  // Generate slots for each day in range
  const slots = [];
  const currentDate = new Date(startDate);
  
  while (currentDate <= endDate) {
    const dayOfWeek = currentDate.toLocaleDateString('en-US', { weekday: 'lowercase' });
    
    // Check if we should create slot for this day
    if (!repeat_days || repeat_days.includes(dayOfWeek)) {
      slots.push({
        employees_id,
        owner_id: userId,
        slot_date: new Date(currentDate),
        start_time,
        end_time,
        isBooked: false
      });
    }
    
    currentDate.setDate(currentDate.getDate() + 1);
  }

  // Bulk create slots
  const createdSlots = await FreeSlot.insertMany(slots, { ordered: false });

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: `${createdSlots.length} free slots created successfully`,
    data: {
      totalCreated: createdSlots.length,
      dateRange: {
        start: start_date,
        end: end_date
      }
    }
  });
});
