// Port of KoraAI/tools/employees.py (make_employee_management_tools)
import { defineTool, fmtDate, asList, asObj, show, upper } from "../toolkit.js";

const titleCase = (key) =>
  String(key)
    .replace(/[_-]/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());

const EMPLOYEE_STATUSES = ["working", "on_break", "on_leave", "off"];
const DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];

/** Try several field names on the employee and its populated userId (python _emp_field). */
const empField = (e, ...keys) => {
  const user = e?.userId && typeof e.userId === "object" ? e.userId : {};
  for (const k of keys) {
    const v = e?.[k] || user[k];
    if (v) return v;
  }
  return "N/A";
};

// fixed: python read isActive; Employee model uses status (working|on_break|on_leave|off)
const empStatus = (e) => (e.status ? upper(e.status) : e.isActive === false ? "INACTIVE" : "ACTIVE");

export const makeEmployeeManagementTools = ({ api }) => [
  defineTool(
    "get_all_employees",
    `List all employees in the business.
Optional inputs: page (default 1), limit (default 20).
Use for 'show me all employees', 'list my team', 'how many staff do I have'.`,
    { page: { default: "1" }, limit: { default: "20" } },
    async ({ page, limit }) => {
      const res = await api.get("/employees", { page, limit });
      if (res.error) return `Failed to fetch employees: ${res.error}`;
      const employees = asList(res, "employees");
      if (!employees.length) return "No employees found.";
      const lines = employees.map(
        (e, i) =>
          `${i + 1}. ${empField(e, "name", "fullName")} | Position: ${empField(e, "position", "jobTitle")}` +
          ` | Email: ${empField(e, "email")} | Phone: ${empField(e, "phoneNumber", "phone")}` +
          ` | Status: ${empStatus(e)} | ID: ${e._id || "N/A"}`
      );
      return `Employees (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_employee_by_id",
    "Get full profile of one employee.\nInput: employee_id — the MongoDB _id string.",
    { employee_id: { required: true } },
    async ({ employee_id }) => {
      const res = await api.get(`/employees/${employee_id}`);
      if (res.error) return `Failed to fetch employee: ${res.error}`;
      const e = asObj(res);
      const hours = e.workingHours || {};
      return (
        `Employee Details:\n` +
        `Name          : ${empField(e, "name", "fullName")}\n` +
        `Email         : ${empField(e, "email")}\n` +
        `Phone         : ${empField(e, "phoneNumber", "phone")}\n` +
        `Position      : ${empField(e, "position", "jobTitle")}\n` +
        `Status        : ${empStatus(e)}\n` +
        `Working Hours : ${hours.start || "N/A"} - ${hours.end || "N/A"}\n` +
        `Days Off      : ${Array.isArray(e.daysOff) && e.daysOff.length ? e.daysOff.join(", ") : "None"}\n` +
        `Upcoming Appts: ${e.upcomingAppointments ?? "N/A"}\n` +
        `Joined        : ${fmtDate(e.createdAt)}\n` +
        `ID            : ${e._id || "N/A"}`
      );
    }
  ),

  defineTool(
    "create_employee",
    `Create and invite a new employee to the business.
Inputs:
  name                — full name
  email               — work email
  password            — initial password
  phone               — phone number e.g. '+8801700000000'
  position            — job title e.g. 'Stylist', 'Receptionist', 'Manager'
  working_hours_start — shift start time e.g. '09:00' (default 09:00)
  working_hours_end   — shift end time e.g. '18:00' (default 18:00)`,
    {
      name: { required: true },
      email: { required: true },
      password: { required: true },
      phone: { required: true },
      position: { required: true },
      working_hours_start: { default: "09:00" },
      working_hours_end: { default: "18:00" },
    },
    async ({ name, email, password, phone, position, working_hours_start, working_hours_end }) => {
      const res = await api.post("/employees", {
        name,
        email,
        password,
        phoneNumber: phone,
        position,
        workingHours: { start: working_hours_start, end: working_hours_end },
      });
      if (res.error) return `Failed to create employee: ${res.error}`;
      const data = asObj(res);
      return (
        `Employee created successfully!\n` +
        `Name     : ${name}\n` +
        `Email    : ${email}\n` +
        `Position : ${position}\n` +
        `Hours    : ${working_hours_start} - ${working_hours_end}\n` +
        `ID       : ${data._id || "N/A"}\n` +
        `Login credentials have been sent to ${email}.`
      );
    }
  ),

  defineTool(
    "update_employee",
    `Update an employee's details.
Input: employee_id (required). Then any fields to change:
  position, phone, working_hours_start, working_hours_end.
Only provide the fields you want to update.`,
    {
      employee_id: { required: true },
      position: { default: "" },
      phone: { default: "" },
      working_hours_start: { default: "" },
      working_hours_end: { default: "" },
    },
    async ({ employee_id, position, phone, working_hours_start, working_hours_end }) => {
      const body = {};
      if (position) body.position = position;
      if (phone) body.phoneNumber = phone;
      if (working_hours_start || working_hours_end) {
        // backend requires BOTH start and end — fill the missing one from the current record
        let current = {};
        if (!working_hours_start || !working_hours_end) {
          const cur = await api.get(`/employees/${employee_id}`);
          if (!cur.error) current = asObj(cur).workingHours || {};
        }
        body.workingHours = {
          start: working_hours_start || current.start || "09:00",
          end: working_hours_end || current.end || "18:00",
        };
      }
      if (!Object.keys(body).length) return "Please provide at least one field to update.";
      const res = await api.put(`/employees/${employee_id}`, body);
      if (res.error) return `Failed to update employee: ${res.error}`;
      return `Employee ${employee_id} updated.\nFields changed: ${Object.keys(body).join(", ")}`;
    }
  ),

  defineTool(
    "delete_employee",
    "Permanently delete an employee from the business.\nInput: employee_id. ALWAYS confirm with the owner before calling this.",
    { employee_id: { required: true } },
    async ({ employee_id }) => {
      const res = await api.del(`/employees/${employee_id}`);
      if (res.error) return `Failed to delete employee: ${res.error}`;
      return `Employee ${employee_id} has been permanently deleted.\nThis action cannot be undone.`;
    }
  ),

  defineTool(
    "toggle_employee_status",
    `Toggle an employee's active / inactive status.
Use to deactivate without deleting. Input: employee_id.
Optional: status — set explicitly to one of 'working', 'on_break', 'on_leave', 'off'.`,
    { employee_id: { required: true }, status: { default: "" } },
    async ({ employee_id, status }) => {
      // fixed: python sent {} but the controller requires body.status (working|on_break|on_leave|off).
      // Toggle = read current status, flip active (working/on_break) ↔ off.
      let next = String(status || "").toLowerCase();
      if (next && !EMPLOYEE_STATUSES.includes(next))
        return `Invalid status '${status}'. Valid options: ${EMPLOYEE_STATUSES.join(", ")}`;
      if (!next) {
        const cur = await api.get(`/employees/${employee_id}`);
        if (cur.error) return `Failed to toggle status: ${cur.error}`;
        const s = asObj(cur).status;
        next = ["working", "on_break"].includes(s) ? "off" : "working";
      }
      const res = await api.patch(`/employees/${employee_id}/status`, { status: next });
      if (res.error) return `Failed to toggle status: ${res.error}`;
      const newStatus = asObj(res).status || next;
      const warn = res.warning ? `\nWarning: ${res.message}` : "";
      return `Employee ${employee_id} status changed to: ${upper(newStatus)}${warn}`;
    }
  ),

  defineTool(
    "get_employee_schedule",
    "Get the working schedule for a specific employee.\nInput: employee_id.",
    { employee_id: { required: true } },
    async ({ employee_id }) => {
      const [res, prof] = await Promise.all([
        api.get(`/employees/${employee_id}/schedule`),
        api.get(`/employees/${employee_id}`),
      ]);
      if (res.error) return `Could not fetch schedule: ${res.error}`;
      const data = res?.data ?? res;
      if (!data) return `No schedule found for employee ${employee_id}.`;
      if (Array.isArray(data)) {
        const lines = data.map((s) => `  ${s.day || "N/A"}: ${s.startTime || "N/A"} - ${s.endTime || "N/A"}`);
        return `Schedule for ${employee_id}:\n` + lines.join("\n");
      }
      // controller returns { employee, schedule:[appointments next 7 days], totalAppointments, dateRange }
      const out = [];
      const p = prof.error ? {} : asObj(prof);
      const name = data.employee?.name || empField(p, "name");
      if (p.workingHours)
        out.push(`  Working hours : ${p.workingHours.start || "N/A"} - ${p.workingHours.end || "N/A"}`);
      if (Array.isArray(p.daysOff)) out.push(`  Days off      : ${p.daysOff.length ? p.daysOff.join(", ") : "None"}`);
      const appts = Array.isArray(data.schedule) ? data.schedule : [];
      out.push(`  Appointments (${fmtDate(data.dateRange?.start)} to ${fmtDate(data.dateRange?.end)}): ${appts.length}`);
      for (const a of appts)
        out.push(
          `    - ${fmtDate(a.date)} ${a.startTime || "N/A"}-${a.endTime || "N/A"} | ${upper(a.status)}` +
            ` | Customer: ${show(a.customer)} | ID: ${a.id || a._id || "N/A"}`
        );
      return `Schedule for ${name !== "N/A" ? `${name} (${employee_id})` : employee_id}:\n` + out.join("\n");
    }
  ),

  defineTool(
    "update_employee_schedule",
    `Update working schedule for an employee for a specific day.
Inputs:
  employee_id — MongoDB _id
  day         — e.g. 'Monday', 'Tuesday'
  start_time  — e.g. '09:00'
  end_time    — e.g. '17:00'
Note: the backend stores ONE set of working hours for all working days, plus a days-off list.
Setting hours for a day marks that day as a working day and applies the hours to every working day.`,
    {
      employee_id: { required: true },
      day: { required: true },
      start_time: { required: true },
      end_time: { required: true },
    },
    async ({ employee_id, day, start_time, end_time }) => {
      // fixed: python sent { schedule:[{day,startTime,endTime}] }; controller reads { workingHours:{start,end}, daysOff:[...] }
      const d = String(day).trim().toLowerCase();
      if (!DAYS.includes(d)) return `Invalid day '${day}'. Use a weekday name like 'Monday'.`;
      const body = { workingHours: { start: start_time, end: end_time } };
      const cur = await api.get(`/employees/${employee_id}`);
      if (!cur.error) {
        const daysOff = asObj(cur).daysOff;
        if (Array.isArray(daysOff) && daysOff.includes(d)) body.daysOff = daysOff.filter((x) => x !== d);
      }
      const res = await api.patch(`/employees/${employee_id}/schedule`, body);
      if (res.error) return `Failed to update schedule: ${res.error}`;
      const saved = asObj(res);
      return (
        `Schedule updated for employee ${employee_id}:\n  ${day}: ${start_time} - ${end_time}` +
        `\n  (Working hours apply to all working days; days off: ${(saved.daysOff || body.daysOff || []).join(", ") || "None"})`
      );
    }
  ),

  defineTool(
    "get_employee_performance",
    `Get performance stats for a specific employee — completed appointments, revenue generated, ratings, etc.
Input: employee_id.`,
    { employee_id: { required: true } },
    async ({ employee_id }) => {
      const res = await api.get(`/employees/${employee_id}/performance`);
      if (res.error) return `Could not fetch performance data: ${res.error}`;
      const data = res?.data ?? res;
      if (!data || (typeof data === "object" && !Object.keys(data).length))
        return `No performance data found for employee ${employee_id}.`;
      const lines = [];
      if (typeof data === "object" && !Array.isArray(data)) {
        for (const [key, val] of Object.entries(data)) {
          const label = titleCase(key);
          if (["number", "string", "boolean"].includes(typeof val)) lines.push(`  • ${label}: ${val}`);
          else if (Array.isArray(val)) {
            if (val.length) lines.push(`  ${label}: ${val.map((v) => `${show(v._id)}=${v.count ?? show(v)}`).join(", ")}`);
          } else if (val && typeof val === "object") {
            lines.push(`  ${label}:`);
            for (const [k2, v2] of Object.entries(val)) lines.push(`    - ${k2}: ${show(v2)}`);
          }
        }
      }
      return `Performance — Employee ${employee_id}:\n` + (lines.length ? lines.join("\n") : JSON.stringify(data).slice(0, 400));
    }
  ),

  defineTool(
    "get_team_attendance",
    "Get today's attendance records for the entire team.\nNo input needed. Use for 'who checked in today', 'team attendance'.",
    {},
    async () => {
      const res = await api.get("/employees/attendance");
      if (res.error) return `Could not fetch team attendance: ${res.error}`;
      const records = asList(res, "records", "attendance");
      if (!records.length) return "No attendance records found for today.";
      // controller returns [{ name, position, status, attendance:{checkInTime,checkOutTime,totalWorkedTime,isActiveSession}|null }]
      const lines = records.map((r) => {
        const emp = r.employee && typeof r.employee === "object" ? r.employee : {};
        const uid = (emp.userId && typeof emp.userId === "object" ? emp.userId : null) ||
          (r.userId && typeof r.userId === "object" ? r.userId : {});
        const name = emp.name || uid.name || r.name || "N/A";
        const att = r.attendance || {};
        const inT = att.checkInTime || r.checkIn || r.startTime;
        const outT = att.checkOutTime || r.checkOut || r.endTime;
        const tm = (v) => (v && /^\d{4}-\d\d-\d\dT/.test(String(v)) ? new Date(v).toTimeString().slice(0, 5) : v);
        return (
          `  • ${name} | Status: ${upper(r.status || r.action)} | In: ${tm(inT) || "N/A"}` +
          ` | Out: ${tm(outT) || (att.isActiveSession ? "Still working" : "Not yet")}` +
          (att.totalWorkedTime ? ` | Worked: ${att.totalWorkedTime}` : "")
        );
      });
      return `Team Attendance Today (${lines.length} records):\n` + lines.join("\n");
    }
  ),
];
