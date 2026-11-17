// Port of KoraAI/tools/team.py
// Team management tools for the business owner — leave approvals, all-team
// attendance, employee requests, and approvals.
import { defineTool, fmtDate, asList, asObj, show, upper } from "../toolkit.js";

const leaveName = (l) => {
  // fixed: python read l.employee / l.employeeId — getTeamLeaves populates `user`
  const emp = l.user || l.employee || l.employeeId;
  if (emp && typeof emp === "object") {
    const uid = emp.userId && typeof emp.userId === "object" ? emp.userId : {};
    return emp.name || uid.name || emp.fullName || "N/A";
  }
  return emp ? String(emp) : "N/A";
};

const pad = (n) => String(n).padStart(2, "0");

const titleCase = (key) =>
  String(key)
    .replace(/[_-]/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());

export const makeTeamTools = ({ api, role }) => [
  // ── Leave Management (Owner View) ──────────────────────
  defineTool(
    "get_all_team_leaves",
    `Get all leave applications from the entire team (owner view).
Input: status — optional filter: 'pending', 'approved', 'rejected'. Leave blank to see all.
Use for 'who is on leave', 'pending leave requests', 'team leave overview', 'show all leave applications'.`,
    { status: { description: "Optional: pending, approved, rejected", default: "" } },
    async ({ status }) => {
      const res = await api.get("/work/leave/all");
      if (res.error) return `Could not fetch team leaves: ${res.error}`;
      let leaves = asList(res, "leaves");
      // fixed: backend ignores ?status and stores 'Pending'/'Approved'/'Rejected' — filter client-side
      if (status) leaves = leaves.filter((l) => String(l.status || "").toLowerCase() === status.toLowerCase());
      if (!leaves.length) return `No leave applications found${status ? " with status: " + status : ""}.`;
      const lines = leaves.map(
        (l, i) =>
          `${i + 1}. ${leaveName(l)}` +
          ` | Type: ${l.leaveType || "N/A"}` +
          ` | Dates: ${fmtDate(l.startDate)} to ${fmtDate(l.endDate)}` +
          ` | Status: ${upper(l.status)}` +
          ` | Reason: ${l.reason || "No reason given"}` +
          ` | ID: ${l._id || "N/A"}`
      );
      const label = status ? ` (${status.toUpperCase()})` : "";
      return `Team Leave Applications${label} — ${lines.length} found:\n` + lines.join("\n");
    }
  ),

  defineTool(
    "approve_leave",
    `Approve an employee's leave request.
Inputs: leave_id — MongoDB _id of the leave application; remarks — optional approval note (default: 'Approved').
Use for 'approve leave', 'approve this leave request', 'accept leave application'.
ALWAYS confirm with the owner before calling.`,
    { leave_id: { required: true }, remarks: { default: "Approved" } },
    async ({ leave_id, remarks }) => {
      // fixed: python sent { action: "approved", remarks } — controller reads { status: "Approved", reviewNote }
      const res = await api.put(`/work/leave/${leave_id}/action`, { status: "Approved", reviewNote: remarks });
      if (res.error) return `Failed to approve leave: ${res.error}`;
      return `Leave application APPROVED!\n  Leave ID : ${leave_id}\n  Remarks  : ${remarks}\n  The employee has been notified.`;
    }
  ),

  defineTool(
    "reject_leave",
    `Reject an employee's leave request.
Inputs: leave_id — MongoDB _id of the leave application; remarks — reason for rejection (default: 'Not approved at this time').
Use for 'reject leave', 'decline leave request', 'deny leave application'.
ALWAYS confirm with the owner before calling.`,
    { leave_id: { required: true }, remarks: { default: "Not approved at this time" } },
    async ({ leave_id, remarks }) => {
      // fixed: python sent { action: "rejected", remarks } — controller reads { status: "Rejected", reviewNote }
      const res = await api.put(`/work/leave/${leave_id}/action`, { status: "Rejected", reviewNote: remarks });
      if (res.error) return `Failed to reject leave: ${res.error}`;
      return `Leave application REJECTED.\n  Leave ID : ${leave_id}\n  Remarks  : ${remarks}\n  The employee has been notified.`;
    }
  ),

  // ── Attendance (Owner View) ────────────────────────────
  defineTool(
    "get_all_attendance_records",
    `Get full attendance records for all employees (owner view).
Inputs: month — optional e.g. '6' for June; year — optional e.g. '2026'.
Leave both blank for today's records.
Use for 'team attendance', 'all attendance records', 'monthly attendance summary'.`,
    { month: { default: "" }, year: { default: "" } },
    async ({ month, year }) => {
      // fixed: python used GET /work/attendance/all (employee-only, caller's own records).
      // Owner team view is GET /employees/attendance?date=YYYY-MM-DD (one day per call).
      const now = new Date();
      let dates;
      if (month || year) {
        const m = Number(month || now.getMonth() + 1);
        const y = Number(year || now.getFullYear());
        if (!Number.isInteger(m) || !Number.isInteger(y) || m < 1 || m > 12) return "Invalid month or year.";
        const last = new Date(y, m, 0).getDate();
        const isCurrent = y === now.getFullYear() && m === now.getMonth() + 1;
        const upto = isCurrent ? now.getDate() : last;
        if (new Date(y, m - 1, 1) > now) return `No attendance records found for ${m}/${y}.`;
        dates = Array.from({ length: upto }, (_, i) => `${y}-${pad(m)}-${pad(i + 1)}`).reverse();
      } else {
        dates = [now.toISOString().slice(0, 10)];
      }

      const results = await Promise.all(dates.map((date) => api.get("/employees/attendance", { date })));
      const firstErr = results.find((r) => r.error);
      if (firstErr && results.every((r) => r.error)) return `Could not fetch attendance records: ${firstErr.error}`;

      const lines = [];
      results.forEach((res, idx) => {
        if (res.error) return;
        for (const r of asList(res)) {
          const a = r.attendance;
          if (!a && dates.length > 1) continue; // monthly view: only days with a record
          lines.push(
            `  • ${r.name || show(r.userId)}` +
              ` | Status: ${a ? (a.isActiveSession ? "ACTIVE" : a.checkOutTime ? "CHECKED OUT" : "PRESENT") : "NOT CHECKED IN"}` +
              ` | In: ${a?.checkInTime || "N/A"}` +
              ` | Out: ${a?.checkOutTime || "Not yet"}` +
              ` | Worked: ${a?.totalWorkedTime || "N/A"}` +
              ` | Date: ${fmtDate(a?.date || dates[idx])}`
          );
        }
      });

      if (!lines.length) {
        const label = month && year ? ` for ${month}/${year}` : "";
        return `No attendance records found${label}.`;
      }
      const period = month && year ? ` (${month}/${year})` : "";
      return `Attendance Records${period} — ${lines.length} found:\n` + lines.join("\n");
    }
  ),

  // ── Employee Requests (Owner View) ─────────────────────
  defineTool(
    "get_all_requests",
    `View all employee requests submitted to the owner — time off, break adjustments, schedule changes, etc.
Input: status — optional filter: 'pending', 'approved', 'rejected'. Leave blank for all.
Use for 'employee requests', 'pending requests', 'show requests', 'what are employees asking for'.`,
    { status: { description: "Optional: pending, approved, rejected", default: "" } },
    async ({ status }) => {
      const params = { limit: 100 }; // controller defaults to 10
      if (status) params.status = status.toLowerCase();
      const res = await api.get("/requests", params);
      if (res.error) return `Could not fetch requests: ${res.error}`;
      const requests = asList(res, "requests");
      if (!requests.length) return `No requests found${status ? " with status: " + status : ""}.`;
      // fixed: model has no priority/description — uses reason + dateRange; employee is `employees_id`
      const lines = requests.map((r, i) => {
        const dates = r.dateRange?.from ? ` | Dates: ${fmtDate(r.dateRange.from)} to ${fmtDate(r.dateRange.to)}` : "";
        return (
          `${i + 1}. Type: ${upper(r.type)}` +
          ` | Reason: ${r.reason || "N/A"}` +
          dates +
          ` | Status: ${upper(r.status)}` +
          ` | From: ${show(r.employees_id || r.employee)}` +
          ` | ID: ${r._id || "N/A"}`
        );
      });
      return `Employee Requests (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "approve_request",
    `Approve an employee's request (time off, schedule change, etc.).
Inputs: request_id — MongoDB _id of the request; remarks — approval note (default: 'Approved').
ALWAYS confirm before calling.`,
    { request_id: { required: true }, remarks: { default: "Approved" } },
    async ({ request_id, remarks }) => {
      // fixed: python sent { remarks } — controller reads { adminNote }
      const res = await api.patch(`/requests/${request_id}/approve`, { adminNote: remarks });
      if (res.error) return `Failed to approve request: ${res.error}`;
      return `Request APPROVED!\n  Request ID : ${request_id}\n  Remarks    : ${remarks}`;
    }
  ),

  defineTool(
    "reject_request",
    `Reject an employee's request.
Inputs: request_id — MongoDB _id of the request; remarks — reason for rejection.
ALWAYS confirm before calling.`,
    { request_id: { required: true }, remarks: { default: "Not approved at this time" } },
    async ({ request_id, remarks }) => {
      // fixed: python sent { remarks } — controller reads { adminNote }
      const res = await api.patch(`/requests/${request_id}/reject`, { adminNote: remarks });
      if (res.error) return `Failed to reject request: ${res.error}`;
      return `Request REJECTED.\n  Request ID : ${request_id}\n  Remarks    : ${remarks}`;
    }
  ),

  // ── Approvals (backend: admin-only router) ─────────────
  defineTool(
    "get_pending_approvals",
    `Get all items currently pending the owner's approval.
No input needed. Use for 'what needs my approval', 'pending approvals', 'approval queue', 'things waiting for me'.`,
    {},
    async () => {
      const res = await api.get("/approvals", { limit: 100 });
      if (res.error) return `Could not fetch pending approvals: ${res.error}`;
      const approvals = asList(res, "approvals");
      if (!approvals.length) return "No pending approvals. You are all caught up!";
      // fixed: requester is `requester_id` (python read requestedBy)
      const lines = approvals.map(
        (a, i) =>
          `${i + 1}. Type: ${a.type || "N/A"}` +
          ` | Description: ${a.description || a.title || "N/A"}` +
          ` | Requested by: ${show(a.requester_id || a.requestedBy)}` +
          ` | Date: ${fmtDate(a.createdAt)}` +
          ` | ID: ${a._id || "N/A"}`
      );
      return `Pending Approvals (${lines.length} items):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_approval_stats",
    `Get approval statistics — total approved, rejected, pending this period.
No input needed. Use for 'approval stats', 'approval summary'.`,
    {},
    async () => {
      const res = await api.get("/approvals/stats");
      if (res.error) return `Could not fetch approval stats: ${res.error}`;
      const data = asObj(res);
      const lines = [];
      for (const [key, val] of Object.entries(data)) {
        const label = titleCase(key);
        if (["number", "string"].includes(typeof val)) lines.push(`  • ${label}: ${val}`);
        // backend returns { byStatus: [{ _id, count }], ... } groupings
        else if (Array.isArray(val) && val.length)
          lines.push(`  • ${label}: ` + val.map((g) => `${g._id ?? "unknown"}=${g.count ?? 0}`).join(", "));
      }
      return "Approval Statistics:\n" + (lines.length ? lines.join("\n") : JSON.stringify(data).slice(0, 400));
    }
  ),

  defineTool(
    "approve_item",
    `Approve any pending approval item.
Inputs: approval_id — MongoDB _id from the approvals list; remarks — approval note (default: 'Approved').`,
    { approval_id: { required: true }, remarks: { default: "Approved" } },
    async ({ approval_id, remarks }) => {
      // fixed: python sent { remarks } — controller reads { adminNote }
      const res = await api.patch(`/approvals/${approval_id}/approve`, { adminNote: remarks });
      if (res.error) return `Failed to approve item: ${res.error}`;
      return `Item APPROVED!\n  Approval ID : ${approval_id}\n  Remarks     : ${remarks}`;
    }
  ),

  defineTool(
    "reject_item",
    `Reject any pending approval item.
Inputs: approval_id — MongoDB _id from the approvals list; remarks — rejection reason.`,
    { approval_id: { required: true }, remarks: { default: "Does not meet requirements" } },
    async ({ approval_id, remarks }) => {
      // fixed: python sent { remarks } — controller reads { adminNote }
      const res = await api.patch(`/approvals/${approval_id}/reject`, { adminNote: remarks });
      if (res.error) return `Failed to reject item: ${res.error}`;
      return `Item REJECTED.\n  Approval ID : ${approval_id}\n  Remarks     : ${remarks}`;
    }
  ),

  defineTool(
    "bulk_approve",
    `Approve multiple items at once.
Input: approval_ids_csv — comma-separated approval IDs e.g. 'id1,id2,id3'
Use for 'approve all these', 'bulk approve'.`,
    { approval_ids_csv: { required: true } },
    async ({ approval_ids_csv }) => {
      const ids = String(approval_ids_csv || "").split(",").map((s) => s.trim()).filter(Boolean);
      if (!ids.length) return "Please provide at least one approval ID.";
      const res = await api.post("/approvals/bulk", { approvalIds: ids, action: "approve" });
      if (res.error) return `Bulk approval failed: ${res.error}`;
      const approved = asObj(res).approved ?? ids.length;
      return `Bulk approval complete!\n  Items approved: ${approved}`;
    }
  ),
];
