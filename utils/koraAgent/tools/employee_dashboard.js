// Port of KoraAI/tools/employee_dashboard.py — employee view-only tools.
import { defineTool, fmtDate, asList, asObj, upper } from "../toolkit.js";

/** Local YYYY-MM-DD (Python date.today()). */
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const apptDate = (a) => fmtDate(a.appointmentDate || a.date);

export const makeEmployeeTools = ({ api }) => [
  defineTool(
    "get_my_appointments_today",
    "View today's appointments for the logged-in employee. No input needed.",
    {},
    async () => {
      const today = todayStr();
      const res = await api.get("/appointments", { status: "all" });
      if (res.error) return `Could not fetch appointments: ${res.error}`;
      const todays = asList(res, "appointments").filter((a) => apptDate(a) === today);
      if (!todays.length) return `You have no appointments today (${today}).`;
      const lines = todays.map(
        (a) =>
          `  - ${a.startTime || "N/A"} to ${a.endTime || "N/A"} | Status: ${upper(a.status)}` +
          ` | Notes: ${a.bookingNotes ?? a.notes ?? "None"} | ID: ${a._id || "N/A"}`
      );
      return `Your appointments today (${today}) — ${lines.length} found:\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_my_appointment_calendar",
    `View appointment calendar for a given month and year.
Inputs: month (number e.g. '4'), year (e.g. '2026')`,
    { month: { description: "Month number 1-12", required: true }, year: { description: "e.g. 2026", required: true } },
    async ({ month, year }) => {
      const res = await api.get("/appointments/employee/calendar", { month, year });
      if (res.error) return `Could not fetch calendar: ${res.error}`;
      const data = asList(res);
      if (!data.length) return `No appointments found in your calendar for ${month}/${year}.`;
      const grouped = new Map();
      for (const item of data) {
        const key = item.fullDate || "N/A";
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key).push(item.status || "unknown");
      }
      const lines = [...grouped.keys()]
        .sort()
        .map((d) => `  ${d} — ${grouped.get(d).length} appointment(s) — ${grouped.get(d).join(", ")}`);
      return `Your calendar for ${month}/${year} (${grouped.size} day(s)):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_my_leave_status",
    "View all leave applications for the logged-in employee.",
    {},
    async () => {
      const res = await api.get("/work/leave");
      if (res.error) return `Could not fetch leave: ${res.error}`;
      const leaves = asList(res, "leaves");
      if (!leaves.length) return "You have no leave applications on record.";
      const lines = leaves.map(
        (l) =>
          `- ${fmtDate(l.startDate)} to ${fmtDate(l.endDate)} | Type: ${l.leaveType || "N/A"}` +
          ` | Status: ${upper(l.status)} | ID: ${l._id || "N/A"}`
      );
      return "Your leave applications:\n" + lines.join("\n");
    }
  ),

  defineTool(
    "get_my_leave_balance",
    "View remaining leave balance for the logged-in employee.",
    {},
    async () => {
      const res = await api.get("/work/leave-balance");
      if (res.error) return `Could not fetch leave balance: ${res.error}`;
      const balances = asObj(res).balances || {};
      const entries = Object.entries(balances);
      if (!entries.length) return "No leave balance data found.";
      const lines = entries.map(
        ([type, v]) =>
          `  ${type.padEnd(22)} Total: ${v?.total ?? 0}  |  Used: ${v?.used ?? 0}  |  Remaining: ${v?.remaining ?? 0}`
      );
      return "Your leave balance:\n" + lines.join("\n");
    }
  ),

  defineTool(
    "get_single_leave_status",
    `View status of one specific leave application.
Input: leave_id — MongoDB _id`,
    { leave_id: { required: true } },
    async ({ leave_id }) => {
      const res = await api.get(`/work/leave/${leave_id}`);
      if (res.error) return `Could not fetch leave: ${res.error}`;
      const l = asObj(res);
      return (
        `Leave Request:\nID      : ${l._id || "N/A"}\n` +
        `Dates   : ${fmtDate(l.startDate)} to ${fmtDate(l.endDate)}\n` +
        `Type    : ${l.leaveType || "N/A"}\nReason  : ${l.reason || "N/A"}\nStatus  : ${upper(l.status)}`
      );
    }
  ),
];
