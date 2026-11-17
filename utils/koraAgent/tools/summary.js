// Port of KoraAI/tools/summary.py — summary / quick-action dashboard tools.
import { defineTool, fmtDate, asList, asObj, upper } from "../toolkit.js";

/** Local YYYY-MM-DD (Python date.today()). */
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const apptDate = (a) => fmtDate(a.appointmentDate || a.date);
const fmtTime = (raw) => {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? String(raw) : d.toTimeString().slice(0, 5);
};

/**
 * GET /work/attendance → { todayAttendance: {checkInTime, checkOutTime, isActiveSession, ...} | null, summary }
 * fixed: python read data.status / data.checkIn / data.checkOut, which the controller doesn't return.
 */
const readAttendance = (res) => {
  const t = asObj(res).todayAttendance;
  if (!t) return { status: "Not recorded", checkIn: "N/A", checkOut: "Not yet" };
  const status = t.checkOutTime && !t.isActiveSession ? "Checked out" : t.checkInTime ? "Checked in" : "Not recorded";
  return {
    status,
    checkIn: fmtTime(t.checkInTime) || "N/A",
    checkOut: fmtTime(t.checkOutTime) || "Not yet",
    worked: t.totalWorkedTime,
  };
};

export const makeSummaryTools = ({ api }) => {
  const getTodaysAppointments = async () => {
    const today = todayStr();
    const res = await api.get("/appointments", { status: "all" });
    if (res.error) return [];
    return asList(res, "appointments").filter((a) => apptDate(a) === today);
  };

  const getUpcomingAppointments = async () => {
    const res = await api.get("/appointments", { status: "upcoming" });
    if (res.error) return [];
    return asList(res, "appointments");
  };

  const attendanceAction = async (action, label) => {
    const res = await api.post("/work/attendance", { action });
    if (res.error) return `${label} failed: ${res.error}`;
    return action === "check-in"
      ? "You have successfully checked in for today."
      : "You have successfully checked out for today.";
  };

  return [
    defineTool(
      "get_daily_summary",
      `Get a complete daily summary — appointments today, attendance,
and leave balance. Use for the Daily Summary quick action.
No input needed.`,
      {},
      async () => {
        const today = todayStr();
        const summary = [];

        const todays = await getTodaysAppointments();
        if (todays.length) {
          const upcoming = todays.filter((a) => String(a.status || "").toLowerCase() === "upcoming").length;
          summary.push(`Appointments today: ${todays.length} total, ${upcoming} upcoming`);
        } else {
          summary.push("Appointments today: None");
        }

        const attend = await api.get("/work/attendance");
        if (!attend.error) {
          const a = readAttendance(attend);
          summary.push(`Attendance: ${a.status} | Check-in: ${a.checkIn}`);
        } else {
          summary.push("Attendance: could not load");
        }

        const leave = await api.get("/work/leave-balance");
        if (!leave.error) {
          const balances = asObj(leave).balances || {};
          const parts = Object.entries(balances).map(([lt, v]) => `${lt}: ${v?.remaining ?? 0} days left`);
          if (parts.length) summary.push("Leave: " + parts.join(" | "));
        }

        return `Daily Summary — ${today}:\n` + summary.map((s) => `• ${s}`).join("\n");
      }
    ),

    defineTool(
      "get_upcoming_schedule",
      `Get upcoming appointments.
Use for the Upcoming Schedule quick action.
No input needed.`,
      {},
      async () => {
        const appts = await getUpcomingAppointments();
        if (!appts.length) return "No upcoming appointments scheduled.";
        const lines = appts
          .slice(0, 10)
          .map(
            (a) =>
              `  • ${apptDate(a)} | ${a.startTime || "N/A"} - ${a.endTime || "N/A"} | ` +
              `${a.bookingNotes ?? a.notes ?? "No notes"} | ID: ${a._id || "N/A"}`
          );
        return `Upcoming Schedule (${lines.length} appointment(s)):\n` + lines.join("\n");
      }
    ),

    defineTool(
      "get_todays_agenda",
      `Get full agenda for today — appointments and attendance.
Use for the Today's Agenda quick action.
No input needed.`,
      {},
      async () => {
        const output = [`Today's Agenda — ${todayStr()}`];

        const todays = await getTodaysAppointments();
        if (todays.length) {
          output.push(`\nAppointments (${todays.length}):`);
          for (const a of todays) {
            output.push(
              `  • ${a.startTime || "N/A"} - ${a.endTime || "N/A"} | ${upper(a.status)} | ${a.bookingNotes ?? a.notes ?? "No notes"}`
            );
          }
        } else {
          output.push("\nNo appointments today.");
        }

        const attend = await api.get("/work/attendance");
        if (!attend.error) {
          const a = readAttendance(attend);
          output.push(`\nAttendance: ${a.status} | In: ${a.checkIn} | Out: ${a.checkOut}`);
        }

        return output.join("\n");
      }
    ),

    defineTool(
      "get_team_performance",
      `Get team performance and earnings overview.
Use for the Team Performance quick action.
No input needed.`,
      {},
      async () => {
        const res = await api.get("/earnings/dashboard");
        if (res.error) return `Could not fetch team performance: ${res.error}`;
        const data = res.data ?? res;
        if (!data || (typeof data === "object" && !Object.keys(data).length)) return "No performance data available.";

        const lines = [];
        if (typeof data === "object" && !Array.isArray(data)) {
          for (const [key, value] of Object.entries(data)) {
            const label = key
              .replace(/[_-]/g, " ")
              .replace(/([a-z])([A-Z])/g, "$1 $2")
              .replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
            if (["number", "string", "boolean"].includes(typeof value)) lines.push(`  • ${label}: ${value}`);
            else if (value && typeof value === "object" && !Array.isArray(value)) {
              lines.push(`  ${label}:`);
              for (const [k2, v2] of Object.entries(value)) lines.push(`    - ${k2}: ${typeof v2 === "object" ? JSON.stringify(v2) : v2}`);
            }
          }
        }
        if (!lines.length) return `Performance data received but could not be formatted.\nRaw: ${JSON.stringify(data).slice(0, 300)}`;
        return "Team Performance:\n" + lines.join("\n");
      }
    ),

    defineTool("check_in_attendance", "Check in for today. No input needed.", {}, () =>
      attendanceAction("check-in", "Check-in")
    ),

    defineTool("check_out_attendance", "Check out for today. No input needed.", {}, () =>
      attendanceAction("check-out", "Check-out")
    ),
  ];
};
