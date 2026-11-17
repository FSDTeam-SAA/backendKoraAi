// Port of KoraAI/tools/booking.py
import { defineTool, fmtDate, asList, asObj, show, upper } from "../toolkit.js";

const hourSlots = (start, end) => {
  const toMin = (t) => {
    const [h, m] = String(t).split(":").map(Number);
    return Number.isFinite(h) ? h * 60 + (m || 0) : NaN;
  };
  const fmt = (n) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
  const s = toMin(start), e = toMin(end);
  if (!Number.isFinite(s) || !Number.isFinite(e)) return [];
  const slots = [];
  for (let cur = s; cur < e; ) {
    const next = Math.min((Math.floor(cur / 60) + 1) * 60, e);
    slots.push({ startTime: fmt(cur), endTime: fmt(next) });
    cur = next;
  }
  return slots;
};

const apptDate = (a) => fmtDate(a.appointmentDate || a.date);
const apptNotes = (a) => a.bookingNotes ?? a.notes ?? "None";

export const makeBookingTools = ({ api, role }) => [
  defineTool(
    "get_available_slots",
    "Check available time slots for a specific employee on a specific date. Always call this FIRST before booking.",
    {
      employee_id: { description: "Employee _id", required: true },
      date: { description: "YYYY-MM-DD", required: true },
    },
    async ({ employee_id, date }) => {
      const res = await api.get("/appointments/available-slots", { employee: employee_id, date });
      if (res.error) return `Could not fetch slots: ${res.error}`;
      const data = asObj(res);
      const booked = new Set((data.bookedAppointments || []).map((b) => b.startTime || ""));
      let all = [];
      if (data.availableRanges?.length) {
        for (const r of data.availableRanges) all.push(...hourSlots(r.startTime || "09:00", r.endTime || "18:00"));
      } else if (data.workingHours) {
        all = hourSlots(data.workingHours.startTime || "09:00", data.workingHours.endTime || "18:00");
      }
      const free = all.filter((s) => !booked.has(s.startTime));
      if (!free.length) return `No available slots for employee ${employee_id} on ${date}.`;
      return (
        `Available slots for employee ${employee_id} on ${date} (${free.length} free):\n` +
        free.map((s) => `  - ${s.startTime} to ${s.endTime}`).join("\n") +
        `\n\nTo book: 'Book appointment on ${date} from [time] to [time]'`
      );
    }
  ),

  defineTool(
    "create_appointment",
    "Book a new appointment. Inputs: employee_id, appointment_date (YYYY-MM-DD), start_time, end_time (HH:MM), booking_notes (optional).",
    {
      employee_id: { required: true },
      appointment_date: { description: "YYYY-MM-DD", required: true },
      start_time: { description: "HH:MM", required: true },
      end_time: { description: "HH:MM", required: true },
      booking_notes: { default: "" },
    },
    async ({ employee_id, appointment_date, start_time, end_time, booking_notes }) => {
      if (role === "employee") return "As an employee you can only view appointments. You cannot book appointments.";
      const res = await api.post("/appointments/", {
        employee: employee_id,
        appointmentDate: appointment_date,
        startTime: start_time,
        endTime: end_time,
        bookingNotes: booking_notes,
      });
      if (res.error) return `Booking failed: ${res.error}`;
      const data = asObj(res);
      return (
        `Appointment booked!\nDate          : ${appointment_date}\nTime          : ${start_time} - ${end_time}\n` +
        `Notes         : ${booking_notes || "None"}\nAppointment ID: ${data._id || "N/A"}\n` +
        `Save this ID to reschedule or cancel later.`
      );
    }
  ),

  defineTool(
    "get_my_appointments",
    "Get appointments for the logged-in user. Input: status — all, upcoming, completed, cancelled.",
    { status: { enum: ["all", "upcoming", "completed", "cancelled"], default: "all" } },
    async ({ status }) => {
      const res = await api.get("/appointments", { status });
      if (res.error) return `Could not fetch appointments: ${res.error}`;
      const list = asList(res, "appointments");
      if (!list.length) return `No appointments found with status '${status}'.`;
      const lines = list.map(
        (a, i) =>
          `${i + 1}. ID     : ${a._id || "N/A"}\n   Date   : ${apptDate(a)}\n   Time   : ${a.startTime || "N/A"} - ${a.endTime || "N/A"}\n` +
          `   Status : ${upper(a.status)}\n   Notes  : ${apptNotes(a)}`
      );
      return `Your appointments (${lines.length} found):\n\n` + lines.join("\n\n");
    }
  ),

  defineTool(
    "get_my_appointments_by_date",
    "Get appointments for a specific date. Input: date — YYYY-MM-DD.",
    { date: { description: "YYYY-MM-DD", required: true } },
    async ({ date }) => {
      const res = await api.get("/appointments", { status: "all" });
      if (res.error) return `Could not fetch appointments: ${res.error}`;
      const list = asList(res, "appointments").filter((a) => apptDate(a) === date);
      if (!list.length) return `No appointments found on ${date}.`;
      const lines = list.map(
        (a) =>
          `  - ${a.startTime || "N/A"} to ${a.endTime || "N/A"} | Status: ${upper(a.status)} | Notes: ${apptNotes(a)} | ID: ${a._id || "N/A"}`
      );
      return `Appointments on ${date} (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_single_appointment",
    "Get full details of one appointment. Input: appointment_id — MongoDB _id.",
    { appointment_id: { required: true } },
    async ({ appointment_id }) => {
      const res = await api.get(`/appointments/${appointment_id}`);
      if (res.error) return `Could not fetch appointment: ${res.error}`;
      const a = asObj(res);
      return (
        `Appointment Details:\nID       : ${a._id || "N/A"}\nDate     : ${apptDate(a)}\n` +
        `Time     : ${a.startTime || "N/A"} - ${a.endTime || "N/A"}\nStatus   : ${upper(a.status)}\n` +
        `Employee : ${show(a.employee)}\nClient   : ${show(a.client || a.user)}\nNotes    : ${apptNotes(a)}`
      );
    }
  ),

  defineTool(
    "reschedule_appointment",
    "Reschedule an appointment. Inputs: appointment_id, new_date (YYYY-MM-DD), new_start_time, new_end_time.",
    {
      appointment_id: { required: true },
      new_date: { description: "YYYY-MM-DD", required: true },
      new_start_time: { description: "HH:MM", required: true },
      new_end_time: { description: "HH:MM", required: true },
    },
    async ({ appointment_id, new_date, new_start_time, new_end_time }) => {
      if (role === "employee")
        return "As an employee you can only view appointments. You cannot reschedule. Please ask the client to update their booking.";
      const check = await api.get(`/appointments/${appointment_id}`);
      if (!check.error) {
        const status = String(asObj(check).status || "").toLowerCase();
        if (["cancelled", "completed"].includes(status)) return `Cannot reschedule — appointment is already ${status.toUpperCase()}.`;
      }
      const res = await api.put(`/appointments/${appointment_id}`, {
        appointmentDate: new_date,
        startTime: new_start_time,
        endTime: new_end_time,
      });
      if (res.error) return `Reschedule failed: ${res.error}`;
      return `Appointment rescheduled!\nID       : ${appointment_id}\nNew Date : ${new_date}\nNew Time : ${new_start_time} - ${new_end_time}`;
    }
  ),

  defineTool(
    "cancel_appointment",
    "Cancel an appointment. Input: appointment_id — MongoDB _id. Always confirm with the user before calling.",
    { appointment_id: { required: true } },
    async ({ appointment_id }) => {
      if (role === "employee")
        return "As an employee you can only view appointments. You cannot cancel. Please ask the client to cancel their booking.";
      const check = await api.get(`/appointments/${appointment_id}`);
      if (!check.error) {
        const status = String(asObj(check).status || "").toLowerCase();
        if (status === "cancelled") return "This appointment is already cancelled.";
        if (["completed", "started", "in_progress"].includes(status)) return `Cannot cancel — appointment is ${status.toUpperCase()}.`;
      }
      const res = await api.put(`/appointments/${appointment_id}`, { status: "cancelled" });
      if (res.error) return `Cancellation failed: ${res.error}`;
      return `Appointment cancelled.\nID: ${appointment_id}\nStatus: CANCELLED`;
    }
  ),
];

// Port of KoraAI/tools/notifications.py (placeholder — logs only, same as Python)
export const notifyStaff = defineTool(
  "notify_staff",
  "Send a notification to a staff member. Inputs: employee_id, message text.",
  { employee_id: { required: true }, message: { required: true } },
  ({ employee_id, message }) => {
    console.log(`[NOTIFY] → Employee ${employee_id}: ${message}`);
    return `Notification sent to employee ${employee_id}: '${message}'`;
  }
);
