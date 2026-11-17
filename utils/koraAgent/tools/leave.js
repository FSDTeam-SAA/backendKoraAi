// Port of KoraAI/tools/leave.py — leave application tools (employee only on the backend).
import { defineTool, fmtDate, asList, asObj, upper } from "../toolkit.js";

const LEAVE_TYPES = ["Sick Leave", "Casual Leave", "Leave Without Pay"];

export const makeLeaveTools = ({ api }) => [
  defineTool(
    "apply_for_leave",
    `Submit a leave application for the logged-in employee.
Inputs:
  start_date  — YYYY-MM-DD e.g. '2026-05-01'
  end_date    — YYYY-MM-DD e.g. '2026-05-03'
  leave_type  — 'Sick Leave', 'Casual Leave', or 'Leave Without Pay'
  reason      — optional short description`,
    {
      start_date: { description: "YYYY-MM-DD", required: true },
      end_date: { description: "YYYY-MM-DD", required: true },
      leave_type: { enum: LEAVE_TYPES, required: true },
      reason: { default: "No reason provided" },
    },
    async ({ start_date, end_date, leave_type, reason }) => {
      const why = String(reason || "").trim() || "No reason provided"; // backend rejects an empty reason
      // Python posted form data; the route's multer.array() passes JSON bodies through untouched.
      const res = await api.post("/work/leave", {
        startDate: start_date,
        endDate: end_date,
        leaveType: leave_type,
        reason: why,
      });
      if (res.error) return `Failed to submit leave: ${res.error}`;
      const data = asObj(res);
      return (
        `Leave application submitted!\nDates  : ${start_date} to ${end_date}\nType   : ${leave_type}\n` +
        `Reason : ${why}\nStatus : PENDING\nID     : ${data._id || "N/A"}`
      );
    }
  ),

  defineTool(
    "check_leave_status",
    `Check leave application status.
Input: leave_id — optional MongoDB _id.
If blank, returns all leave applications.`,
    { leave_id: { default: "" } },
    async ({ leave_id }) => {
      if (leave_id) {
        const res = await api.get(`/work/leave/${leave_id}`);
        if (res.error) return `Could not fetch leave: ${res.error}`;
        const l = asObj(res);
        return (
          `Leave ID ${leave_id}:\nDates  : ${fmtDate(l.startDate)} to ${fmtDate(l.endDate)}\n` +
          `Type   : ${l.leaveType || "N/A"}\nStatus : ${upper(l.status)}`
        );
      }
      const res = await api.get("/work/leave");
      if (res.error) return `Could not fetch leave list: ${res.error}`;
      const leaves = asList(res, "leaves");
      if (!leaves.length) return "No leave applications found.";
      const lines = leaves.map(
        (l) =>
          `- ${fmtDate(l.startDate)} to ${fmtDate(l.endDate)} | ${l.leaveType || "N/A"} | ${upper(l.status)} | ID: ${l._id || "N/A"}`
      );
      return "Your leave applications:\n" + lines.join("\n");
    }
  ),
];
