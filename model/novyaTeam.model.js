import { Schema } from "mongoose";
import { model, oid, Mixed } from "../utils/novyaModel.js";

export const NvRole = model("NvRole", {
  name: { type: String, required: true, unique: true },
  slug: { type: String, unique: true },
  description: String,
  permissions: [String], // e.g. "finance.read", "finance.payouts.release", "settings.write"
  isSystem: { type: Boolean, default: false },
  level: { type: Number, default: 1 },
});

export const NvDepartment = model("NvDepartment", {
  name: { type: String, required: true, unique: true },
  description: String,
  lead_id: oid("NvTeamMember"),
  parent_id: oid("NvDepartment"),
  budget: { type: Number, default: 0 },
});

/** Internal NOVYA staff member (HR record). user_id links to the login account in User. */
export const NvTeamMember = model(
  "NvTeamMember",
  {
    member_code: { type: String, unique: true },
    user_id: oid("User", { index: true }),
    name: { type: String, required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: String,
    avatar: { url: String },
    title: { type: String, default: "" },
    department_id: oid("NvDepartment"),
    role_id: oid("NvRole"),
    manager_id: oid("NvTeamMember"),
    status: { type: String, enum: ["invited", "active", "on_leave", "offboarding", "offboarded"], default: "active", index: true },

    employment: {
      startDate: Date,
      endDate: Date,
      contractType: { type: String, enum: ["permanent", "fixed_term", "contractor", "intern", "working_student"], default: "permanent" },
      weeklyHours: { type: Number, default: 40 },
      workModel: { type: String, default: "Remote" },
      location: String,
      noticePeriod: String,
      hrOwner: String,
      payrollId: String,
      taxClass: String,
      pensionEnrolled: { type: Boolean, default: false },
      probationStatus: { type: String, enum: ["in_probation", "completed", "n/a"], default: "n/a" },
      nextReviewAt: Date,
      history: [{ type: { type: String }, date: Date, title: String, note: String }],
    },
    compensation: {
      salary: { type: Number, default: 0 },
      currency: { type: String, default: "EUR" },
      payFrequency: { type: String, enum: ["monthly", "biweekly", "hourly"], default: "monthly" },
      bonusTarget: { type: Number, default: 0 },
      equity: String,
      effectiveFrom: Date,
      history: [{ salary: Number, from: Date, reason: String, approvedBy: oid("User") }],
    },
    access: {
      systems: [String],
      twoFactor: { type: Boolean, default: false },
      lastLoginAt: Date,
      permissionsOverride: [String],
    },
    documents: [{ name: String, type: String, url: String, status: { type: String, enum: ["draft", "sent", "signed", "expired"], default: "draft" }, signedAt: Date }],
    equipment: [{ item: String, serial: String, assignedAt: Date, returnedAt: Date, renewalAt: Date }],
    lifecycle: [{ stage: String, date: Date, note: String }],
    skills: [String],
  },
  { indexes: [[{ name: "text", email: "text", title: "text" }]] }
);

export const NvTimeOff = model("NvTimeOff", {
  member_id: oid("NvTeamMember", { required: true, index: true }),
  type: { type: String, enum: ["vacation", "sick", "unpaid", "parental", "other"], default: "vacation" },
  startDate: { type: Date, required: true },
  endDate: { type: Date, required: true },
  days: { type: Number, default: 1 },
  status: { type: String, enum: ["pending", "approved", "rejected", "cancelled"], default: "pending" },
  reason: String,
  decidedBy: oid("User"),
  decidedAt: Date,
});

export const NvPerformanceReview = model("NvPerformanceReview", {
  member_id: oid("NvTeamMember", { required: true, index: true }),
  reviewer_id: oid("User"),
  period: { type: String, required: true }, // e.g. 2026-H1
  rating: { type: Number, min: 0, max: 5, default: 0 },
  goals: [{ title: String, progress: { type: Number, default: 0 }, status: { type: String, default: "on_track" } }],
  strengths: String,
  improvements: String,
  feedback: [{ from: String, text: String, at: { type: Date, default: Date.now } }],
  status: { type: String, enum: ["draft", "submitted", "acknowledged"], default: "draft" },
  submittedAt: Date,
});

export const NvJobOpening = model("NvJobOpening", {
  title: { type: String, required: true },
  department_id: oid("NvDepartment"),
  location: String,
  employmentType: String,
  status: { type: String, enum: ["draft", "open", "paused", "closed"], default: "open" },
  hiringManager_id: oid("NvTeamMember"),
  description: String,
  requirements: [String],
  openedAt: { type: Date, default: Date.now },
  closedAt: Date,
});

export const NvCandidate = model("NvCandidate", {
  job_id: oid("NvJobOpening", { required: true, index: true }),
  name: { type: String, required: true },
  email: String,
  phone: String,
  stage: { type: String, enum: ["applied", "screen", "interview", "offer", "hired", "rejected"], default: "applied", index: true },
  score: { type: Number, default: 0 },
  source: String,
  resume: { url: String },
  notes: [{ text: String, by: String, at: { type: Date, default: Date.now } }],
  interviews: [{ at: Date, interviewer: String, kind: String, feedback: String, score: Number }],
  aiSummary: String,
});

export const NvOnboarding = model("NvOnboarding", {
  member_id: oid("NvTeamMember", { required: true, index: true }),
  kind: { type: String, enum: ["onboarding", "offboarding"], default: "onboarding" },
  status: { type: String, enum: ["in_progress", "completed", "cancelled"], default: "in_progress" },
  progress: { type: Number, default: 0 },
  tasks: [{ label: String, owner: String, dueDate: Date, done: { type: Boolean, default: false }, doneAt: Date }],
  completedAt: Date,
});
