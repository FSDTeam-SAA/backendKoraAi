import mongoose from "mongoose";
import httpStatus from "http-status";
import Calendar from "../model/calendar.model.js";
import Appointment from "../model/appointment.model.js";
import Employee from "../model/employee.model.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import sendResponse from "../utils/sendResponse.js";
import { askKora } from "../utils/novyaKoraAI.js";
import { isScopedStaff } from "../utils/staffIdentity.js";

const getAppointmentColor = (status) => {
  switch (status) {
    case "completed":
      return "#16a34a";
    case "cancelled":
    case "no_show":
      return "#dc2626";
    case "started":
    case "ongoing":
      return "#f59e0b";
    case "rescheduled":
      return "#7c3aed";
    default:
      return "#2563eb";
  }
};

const combineAppointmentDateTime = (dateValue, timeString) => {
  const date = new Date(dateValue);
  const [hours, minutes] = String(timeString || "00:00")
    .split(":")
    .map((value) => Number(value));

  date.setHours(hours || 0, minutes || 0, 0, 0);
  return date;
};

const buildAppointmentSyncQuery = async (user) => {
  const startWindow = new Date();
  startWindow.setMonth(startWindow.getMonth() - 1);
  startWindow.setHours(0, 0, 0, 0);

  const endWindow = new Date();
  endWindow.setMonth(endWindow.getMonth() + 3);
  endWindow.setHours(23, 59, 59, 999);

  const baseQuery = {
    appointmentDate: { $gte: startWindow, $lte: endWindow },
    status: { $ne: "cancelled" },
  };

  // Role-scoped staff (supporter, developer, ...) also carry role "admin";
  // only real platform administrators may see every appointment.
  if (user.role === "admin" && !(await isScopedStaff(user))) {
    return baseQuery;
  }

  if (user.role === "employee") {
    return {
      ...baseQuery,
      employee: user._id,
    };
  }

  if (user.role === "business_owner") {
    const ownerEmployees = await Employee.find({ owner_id: user._id }).select("userId");
    const employeeIds = ownerEmployees
      .map((employee) => employee.userId)
      .filter(Boolean);

    return {
      ...baseQuery,
      $or: [
        { createdBy: user._id },
        { employee: { $in: employeeIds } },
      ],
    };
  }

  return {
    ...baseQuery,
    createdBy: user._id,
  };
};

export const getCalendarEvents = catchAsync(async (req, res) => {
  const { startDate, endDate, related_employee_id } = req.query;
  const userId = req.user._id;

  // Build filter object
  const filter = { user_id: userId };
  
  // Add related employee filter if provided
  if (related_employee_id) {
    if (!mongoose.Types.ObjectId.isValid(related_employee_id)) {
      throw new AppError(httpStatus.BAD_REQUEST, "Invalid employee ID");
    }
    filter.related_employee_id = related_employee_id;
  }    
  
  // Add date range filter if provided
  if (startDate && endDate) {
    filter.start_time = {
      $gte: new Date(startDate),
      $lte: new Date(endDate)
    };
  }

  // Fetch calendar events
  const events = await Calendar.find(filter).sort({ start_time: 1 });

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Calendar events fetched successfully",
    data: events,
    meta: {
      total: events.length
    }
  });
});

const calendarFields = body => Object.fromEntries(['title', 'start_time', 'end_time', 'color', 'allDay', 'notes'].filter(key => body[key] !== undefined).map(key => [key, body[key]]));
export const createCalendarEvent = catchAsync(async (req, res) => {
  const eventData = calendarFields(req.body);
  const userId = req.user._id;
  const userRole = req.user.role;

  // Validate required fields
  if (!eventData.title || !eventData.start_time || !eventData.end_time) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "Required fields: title, start_time, and end_time must be provided"
    );
  }

  // Validate dates
  const startTime = new Date(eventData.start_time);
  const endTime = new Date(eventData.end_time);
  
  if (!Number.isFinite(startTime.getTime()) || !Number.isFinite(endTime.getTime()) || startTime >= endTime) {
    throw new AppError(
      httpStatus.BAD_REQUEST,
      "End time must be after start time"
    );
  }

  // Trim string fields
  if (eventData.title) {
    eventData.title = eventData.title.trim();
  }
  if (eventData.description) {
    eventData.description = eventData.description.trim();
  }
  if (eventData.location) {
    eventData.location = eventData.location.trim();
  }

  // Create calendar event
  const event = await Calendar.create({
    ...eventData,
    user_id: userId,
    user_role: userRole
  });

  // Populate related employee data if needed
  let populatedEvent = event;
  if (event.related_employee_id) {
    populatedEvent = await Calendar.findById(event._id)
      .populate("related_employee_id", "name email profileImage");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.CREATED,
    success: true,
    message: "Calendar event created successfully",
    data: populatedEvent
  });
});

export const updateCalendarEvent = catchAsync(async (req, res) => {
  const { id } = req.params;
  const updateData = calendarFields(req.body);

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid event ID");
  }

  const existing = await Calendar.findOne({ _id: id, user_id: req.user._id });
  if (!existing) throw new AppError(404, 'Calendar event not found');
  // Validate the merged interval, including updates which change only one end.
  if (updateData.start_time || updateData.end_time) {
    const startTime = new Date(updateData.start_time || existing.start_time);
    const endTime = new Date(updateData.end_time || existing.end_time);
    
    if (!Number.isFinite(startTime.getTime()) || !Number.isFinite(endTime.getTime()) || startTime >= endTime) {
      throw new AppError(
        httpStatus.BAD_REQUEST,
        "End time must be after start time"
      );
    }
  }

  // Trim string fields if present
  if (updateData.title) {
    updateData.title = updateData.title.trim();
  }
  if (updateData.description) {
    updateData.description = updateData.description.trim();
  }
  if (updateData.location) {
    updateData.location = updateData.location.trim();
  }

  // Update calendar event
  const event = await Calendar.findOneAndUpdate(
    { _id: id, user_id: req.user._id },
    updateData,
    { returnDocument: 'after', runValidators: true }
  );

  // Check if event exists
  if (!event) {
    throw new AppError(httpStatus.NOT_FOUND, "Calendar event not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Calendar event updated successfully",
    data: event
  });
});

export const deleteCalendarEvent = catchAsync(async (req, res) => {
  const { id } = req.params;

  // Validate ID
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new AppError(httpStatus.BAD_REQUEST, "Invalid event ID");
  }

  // Find and delete event
  const event = await Calendar.findOneAndDelete({ _id: id, user_id: req.user._id });

  // Check if event exists
  if (!event) {
    throw new AppError(httpStatus.NOT_FOUND, "Calendar event not found");
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Calendar event deleted successfully",
    data: null
  });
});

export const syncGoogleCalendar = catchAsync(async (req, res) => {
  const userId = req.user._id;
  const appointmentQuery = await buildAppointmentSyncQuery(req.user);

  const appointments = await Appointment.find(appointmentQuery)
    .populate("client", "name email")
    .populate("customer", "name email phone")
    .populate("employee", "name email");

  const syncedAppointmentIds = new Set();
  let eventsAdded = 0;
  let eventsUpdated = 0;

  for (const appointment of appointments) {
    syncedAppointmentIds.add(String(appointment._id));

    const startTime = combineAppointmentDateTime(
      appointment.appointmentDate,
      appointment.startTime
    );
    const endTime = combineAppointmentDateTime(
      appointment.appointmentDate,
      appointment.endTime
    );

    const clientName = appointment.customer?.name || appointment.client?.name || "Client";
    const employeeName = appointment.employee?.name || "Employee";
    const noteLines = [
      appointment.service ? `Service: ${appointment.service}` : null,
      appointment.location ? `Location: ${appointment.location}` : null,
      `Employee: ${employeeName}`,
      `Status: ${appointment.status}`,
      appointment.bookingNotes || null,
    ].filter(Boolean);

    const eventPayload = {
      user_id: userId,
      user_role: req.user.role,
      title: appointment.title?.trim() || `Appointment: ${clientName}`,
      start_time: startTime,
      end_time: endTime,
      color: appointment.color || getAppointmentColor(appointment.status),
      notes: noteLines.join("\n"),
      related_appointment_id: appointment._id,
      related_owner_id: req.user.role === "business_owner" ? userId : null,
      related_employee_id: appointment.employee?._id || null,
      googleEventId: `local-sync-${appointment._id}`,
    };

    const existingEvent = await Calendar.findOne({
      user_id: userId,
      related_appointment_id: appointment._id,
    });

    if (existingEvent) {
      existingEvent.set(eventPayload);
      await existingEvent.save();
      eventsUpdated += 1;
    } else {
      await Calendar.create(eventPayload);
      eventsAdded += 1;
    }
  }

  const staleEvents = await Calendar.find({
    user_id: userId,
    related_appointment_id: { $ne: null },
  }).select("_id related_appointment_id");

  const staleIds = staleEvents
    .filter((event) => !syncedAppointmentIds.has(String(event.related_appointment_id)))
    .map((event) => event._id);

  if (staleIds.length > 0) {
    await Calendar.deleteMany({ _id: { $in: staleIds } });
  }

  const syncResult = {
    synced: true,
    syncedAt: new Date(),
    eventsAdded,
    eventsUpdated,
    eventsRemoved: staleIds.length,
    appointmentsScanned: appointments.length,
    provider: "internal-calendar-sync",
    message: "Calendar sync completed successfully"
  };

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Local appointment calendar refreshed successfully",
    data: syncResult
  });
});

export const getCalendarInsights = catchAsync(async (req, res) => {
  const userId = req.user._id;
  const userRole = req.user.role;

  // Default insights in case AI fails
  let insights = [
    {
      title: "Stay organized",
      message: "Keep your calendar updated for best results.",
      type: "info"
    }
  ];

  // Try to get AI-powered insights
  try {
    const prompt = `Give 3 short barbershop calendar insights as JSON array. 
    Each insight should have:
    - title (string, short and catchy)
    - message (string, helpful tip)
    - type (one of: "info", "warning", "success")
    
    Example format: 
    [
      {"title": "Busy Week Ahead", "message": "You have 5 appointments this week", "type": "info"},
      {"title": "Time Management", "message": "Consider blocking break times", "type": "warning"}
    ]
    
    Return ONLY the JSON array, no markdown, no other text.`;

    const aiRes = await askKora({ system: "You are Kora, a calendar assistant. Reply with JSON only.", prompt });
    if (!aiRes.ok) throw new Error(aiRes.text);

    // Parse AI response
    const cleanedResponse = aiRes.text
      .trim()
      .replace(/```json|```/g, "")
      .trim();
    
    insights = JSON.parse(cleanedResponse);
    
    // Ensure we have an array
    if (!Array.isArray(insights)) {
      insights = [insights];
    }
  } catch (error) {
    // Use default insights if AI fails
    console.error("Failed to generate AI insights:", error.message);
    
    // Add fallback insights based on user role
    const fallbackInsights = [
      {
        title: "Calendar Tip",
        message: "Regularly updating your calendar helps manage appointments better.",
        type: "info"
      }
    ];
    
    insights = [...insights, ...fallbackInsights];
  }

  // Get calendar statistics for additional insights
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  
  const todayEventsCount = await Calendar.countDocuments({
    user_id: userId,
    start_time: { $gte: today, $lt: tomorrow }
  });

  // Add dynamic insight based on today's events
  if (todayEventsCount > 0) {
    insights.unshift({
      title: "Today's Schedule",
      message: `You have ${todayEventsCount} event${todayEventsCount > 1 ? 's' : ''} scheduled for today`,
      type: "success"
    });
  }

  // Send response
  sendResponse(res, {
    statusCode: httpStatus.OK,
    success: true,
    message: "Calendar insights fetched successfully",
    data: insights,
    meta: {
      total: insights.length,
      todayEvents: todayEventsCount
    }
  });
});
