import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import User from "../model/user.model.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, daysAgo, pct } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { NvRole, NvDepartment, NvTeamMember, NvTimeOff, NvPerformanceReview, NvJobOpening, NvCandidate, NvOnboarding } from "../model/novyaTeam.model.js";

// Compensation is sensitive: only members of roles with "team.compensation.read" (or super admins) see it.
export const canSeeComp = async (user) => {
  if (user.role === "admin") {
    const m = await NvTeamMember.findOne({ user_id: user._id }).populate("role_id", "permissions").lean();
    if (!m) return true; // super admin without HR record
    return (m.role_id?.permissions || []).some((p) => ["*", "team.compensation.read"].includes(p));
  }
  return false;
};
const strip = (m, allowComp) => { if (allowComp) return m; const { compensation, ...rest } = m; return { ...rest, compensation: undefined }; };

// ═════════ Members ═════════
const memberCrud = makeCrud(NvTeamMember, {
  label: "Team member", searchFields: ["name", "email", "title", "member_code"], filterFields: ["status", "department_id", "role_id"], codeField: "member_code", codePrefix: "NOV",
  populate: [{ path: "department_id", select: "name" }, { path: "role_id", select: "name" }, { path: "manager_id", select: "name" }],
  beforeCreate: (b) => ({ ...b, lifecycle: [{ stage: "Created", date: new Date() }] }),
});
export const memberCreate = memberCrud.create;
export const memberDelete = memberCrud.remove;
export const memberList = catchAsync(async (req, res) => {
  const allow = await canSeeComp(req.user);
  const filter = { ...searchFilter(req.query.q, ["name", "email", "title", "member_code"]) };
  ["status", "department_id", "role_id"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const { data, meta } = await paginate(NvTeamMember, filter, req.query, { select: allow ? "" : "-compensation", populate: [{ path: "department_id", select: "name" }, { path: "role_id", select: "name" }] });
  ok(res, data, "Members fetched", { meta });
});
export const memberGet = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const m = await NvTeamMember.findById(req.params.id).populate("department_id", "name").populate("role_id", "name permissions").populate("manager_id", "name").lean();
  if (!m) throw new AppError(404, "Member not found");
  const [reviews, leave] = await Promise.all([NvPerformanceReview.find({ member_id: m._id }).sort({ createdAt: -1 }).limit(3).lean(), NvTimeOff.find({ member_id: m._id }).sort({ startDate: -1 }).limit(5).lean()]);
  ok(res, { ...strip(m, await canSeeComp(req.user)), recentReviews: reviews, recentTimeOff: leave }, "Member fetched");
});
export const memberUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const m = await NvTeamMember.findById(req.params.id);
  if (!m) throw new AppError(404, "Member not found");
  const body = { ...req.body }; delete body._id;
  if (body.compensation && !(await canSeeComp(req.user))) throw new AppError(403, "Not allowed to change compensation");
  if (body.compensation?.salary && body.compensation.salary !== m.compensation?.salary) {
    body.compensation.history = [...(m.compensation?.history || []), { salary: m.compensation?.salary, from: m.compensation?.effectiveFrom, reason: body.compensation.reason || "Adjustment", approvedBy: req.user._id }];
    await logAudit(req, { action: "Compensation changed", category: "access", entityType: "NvTeamMember", entityId: m._id, entityName: m.name });
  }
  if (body.employment) body.employment = { ...(m.employment?.toObject?.() || {}), ...body.employment };
  if (body.compensation) body.compensation = { ...(m.compensation?.toObject?.() || {}), ...body.compensation };
  m.set(body);
  await m.save();
  await logAudit(req, { action: "Team member updated", entityType: "NvTeamMember", entityId: m._id, entityName: m.name, meta: { fields: Object.keys(req.body) } });
  ok(res, m, "Member updated");
});

/** POST /team/members/invite { name, email, title, department_id, role_id } — creates login (role admin) + HR record + onboarding checklist */
export const memberInvite = catchAsync(async (req, res) => {
  const { name, email, title, department_id, role_id, startDate, contractType } = req.body;
  if (!name || !email) throw new AppError(400, "name and email are required");
  if (await NvTeamMember.findOne({ email: email.toLowerCase() })) throw new AppError(409, "A team member with this email already exists");
  let user = await User.findOne({ email: email.toLowerCase() });
  let tempPassword;
  if (!user) { tempPassword = genCode("Tmp").replace("-", "") + "!a"; user = await User.create({ name, email: email.toLowerCase(), password: tempPassword, role: "admin", verificationInfo: { verified: true } }); }
  const m = await NvTeamMember.create({ member_code: genCode("NOV"), user_id: user._id, name, email: email.toLowerCase(), title, department_id, role_id, status: "invited", employment: { startDate, contractType }, lifecycle: [{ stage: "Invited", date: new Date() }] });
  await NvOnboarding.create({ member_id: m._id, kind: "onboarding", tasks: ["Sign employment agreement", "Set up accounts & 2FA", "Equipment assigned", "Meet manager", "Complete security training"].map((label) => ({ label, owner: "HR" })) });
  await logAudit(req, { action: "Team member invited", category: "access", entityType: "NvTeamMember", entityId: m._id, entityName: name });
  created(res, { member: m, tempPassword }, "Member invited"); // temp password shown once; deliver via secure channel
});

export const memberOffboard = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const m = await NvTeamMember.findById(req.params.id);
  if (!m) throw new AppError(404, "Member not found");
  m.status = "offboarding"; m.employment.endDate = req.body.endDate || m.employment.endDate; m.lifecycle.push({ stage: "Offboarding started", date: new Date(), note: req.body.reason });
  await m.save();
  const ob = await NvOnboarding.create({ member_id: m._id, kind: "offboarding", tasks: ["Revoke system access", "Collect equipment", "Final payroll", "Exit interview", "Archive documents"].map((label) => ({ label, owner: "HR" })) });
  await logAudit(req, { action: "Offboarding started", category: "access", entityType: "NvTeamMember", entityId: m._id, entityName: m.name });
  ok(res, { member: m, checklist: ob }, "Offboarding started");
});

/** POST /team/members/:id/deactivate-login — blocks the User login (needs User.isBlocked in schema) */
export const memberRevokeAccess = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const m = await NvTeamMember.findById(req.params.id);
  if (!m?.user_id) throw new AppError(404, "No login linked to this member");
  if (String(m.user_id) === String(req.user._id)) throw new AppError(400, "You cannot revoke your own access");
  await User.findByIdAndUpdate(m.user_id, { isBlocked: req.body.blocked !== false });
  await logAudit(req, { action: req.body.blocked === false ? "Access restored" : "Access revoked", category: "access", entityType: "NvTeamMember", entityId: m._id, entityName: m.name });
  ok(res, { member: m._id, blocked: req.body.blocked !== false }, "Access updated");
});

export const teamOverview = catchAsync(async (req, res) => {
  const [byStatus, byDept, openRoles, candidates, pendingLeave, onLeave, reviewsDue] = await Promise.all([
    NvTeamMember.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    NvTeamMember.aggregate([{ $match: { status: { $in: ["active", "on_leave"] } } }, { $group: { _id: "$department_id", n: { $sum: 1 } } }, { $lookup: { from: "nvdepartments", localField: "_id", foreignField: "_id", as: "d" } }]),
    NvJobOpening.countDocuments({ status: "open" }),
    NvCandidate.countDocuments({ stage: { $in: ["screen", "interview", "offer"] } }),
    NvTimeOff.countDocuments({ status: "pending" }),
    NvTimeOff.countDocuments({ status: "approved", startDate: { $lte: new Date() }, endDate: { $gte: new Date() } }),
    NvTeamMember.countDocuments({ "employment.nextReviewAt": { $lte: new Date(Date.now() + 30 * 86400000) }, status: "active" }),
  ]);
  ok(res, { headcount: Object.fromEntries(byStatus.map((s) => [s._id, s.n])), departments: byDept.map((d) => ({ name: d.d[0]?.name || "Unassigned", n: d.n })), openRoles, candidatesInPipeline: candidates, pendingTimeOff: pendingLeave, outToday: onLeave, reviewsDueIn30Days: reviewsDue }, "Team overview");
});

// ═════════ Departments & Roles ═════════
const deptCrud = makeCrud(NvDepartment, { label: "Department", searchFields: ["name"] });
export const deptList = catchAsync(async (req, res) => {
  const [depts, counts] = await Promise.all([NvDepartment.find().populate("lead_id", "name").lean(), NvTeamMember.aggregate([{ $group: { _id: "$department_id", n: { $sum: 1 } } }])]);
  ok(res, depts.map((d) => ({ ...d, members: counts.find((c) => String(c._id) === String(d._id))?.n || 0 })), "Departments");
});
export const deptCreate = deptCrud.create; export const deptUpdate = deptCrud.update; export const deptDelete = deptCrud.remove; export const deptGet = deptCrud.get;

const roleCrud = makeCrud(NvRole, { label: "Role", searchFields: ["name"], beforeCreate: (b) => ({ ...b, slug: b.slug || b.name.toLowerCase().replace(/\W+/g, "-") }),
  beforeDelete: async (doc) => { if (doc.isSystem) throw new AppError(400, "System roles cannot be deleted"); if (await NvTeamMember.countDocuments({ role_id: doc._id })) throw new AppError(400, "Role is still assigned to members"); } });
export const roleList = catchAsync(async (req, res) => {
  const [roles, counts] = await Promise.all([NvRole.find().sort({ level: -1 }).lean(), NvTeamMember.aggregate([{ $group: { _id: "$role_id", n: { $sum: 1 } } }])]);
  ok(res, roles.map((r) => ({ ...r, members: counts.find((c) => String(c._id) === String(r._id))?.n || 0 })), "Roles");
});
export const roleGet = roleCrud.get; export const roleCreate = roleCrud.create; export const roleUpdate = roleCrud.update; export const roleDelete = roleCrud.remove;
export const roleMembers = catchAsync(async (req, res) => { assertId(req.params.id); ok(res, await NvTeamMember.find({ role_id: req.params.id }).select("name email title status"), "Role members"); });

// ═════════ Time off & absence ═════════
export const timeOffList = catchAsync(async (req, res) => {
  const filter = {}; ["status", "member_id", "type"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const { data, meta } = await paginate(NvTimeOff, filter, req.query, { sortBy: "startDate", populate: [{ path: "member_id", select: "name member_code" }] });
  ok(res, data, "Time off", { meta });
});
export const timeOffCreate = catchAsync(async (req, res) => {
  const { member_id, startDate, endDate, type, reason } = req.body;
  if (!member_id || !startDate || !endDate) throw new AppError(400, "member_id, startDate, endDate are required");
  const days = Math.max(1, Math.round((new Date(endDate) - new Date(startDate)) / 86400000) + 1);
  created(res, await NvTimeOff.create({ member_id, startDate, endDate, type, reason, days, status: req.body.record ? "approved" : "pending", decidedBy: req.body.record ? req.user._id : undefined }), "Time off recorded");
});
export const timeOffDecide = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const t = await NvTimeOff.findByIdAndUpdate(req.params.id, { status: req.body.decision === "reject" ? "rejected" : "approved", decidedBy: req.user._id, decidedAt: new Date() }, { new: true });
  if (!t) throw new AppError(404, "Request not found");
  if (t.status === "approved" && t.startDate <= new Date() && t.endDate >= new Date()) await NvTeamMember.findByIdAndUpdate(t.member_id, { status: "on_leave" });
  ok(res, t, `Time off ${t.status}`);
});
export const absenceCalendar = catchAsync(async (req, res) => {
  const from = req.query.from ? new Date(req.query.from) : new Date(); const to = req.query.to ? new Date(req.query.to) : new Date(Date.now() + 30 * 86400000);
  ok(res, await NvTimeOff.find({ status: "approved", startDate: { $lte: to }, endDate: { $gte: from } }).populate("member_id", "name"), "Absence calendar");
});

// ═════════ Performance ═════════
export const reviewCrud = makeCrud(NvPerformanceReview, { label: "Performance review", filterFields: ["member_id", "status", "period"], populate: [{ path: "member_id", select: "name title member_code" }], beforeCreate: (b, req) => ({ ...b, reviewer_id: b.reviewer_id || req.user._id }),
  beforeUpdate: (b, doc) => (b.status === "submitted" && doc.status !== "submitted" ? { ...b, submittedAt: new Date() } : b) });
export const performanceOverview = catchAsync(async (req, res) => {
  const [avg, dist, due] = await Promise.all([NvPerformanceReview.aggregate([{ $match: { status: { $ne: "draft" } } }, { $group: { _id: null, avg: { $avg: "$rating" } } }]), NvPerformanceReview.aggregate([{ $match: { status: { $ne: "draft" } } }, { $group: { _id: { $round: ["$rating", 0] }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]), NvTeamMember.find({ "employment.nextReviewAt": { $lte: new Date(Date.now() + 30 * 86400000) }, status: "active" }).select("name title employment.nextReviewAt").lean()]);
  ok(res, { averageRating: Math.round((avg[0]?.avg || 0) * 10) / 10, distribution: dist, reviewsDue: due }, "Performance overview");
});

// ═════════ Recruiting ═════════
export const jobCrud = makeCrud(NvJobOpening, { label: "Job opening", searchFields: ["title"], filterFields: ["status", "department_id"], populate: [{ path: "department_id", select: "name" }] });
export const candidateCrud = makeCrud(NvCandidate, { label: "Candidate", searchFields: ["name", "email"], filterFields: ["job_id", "stage"], populate: [{ path: "job_id", select: "title" }] });
export const candidateNote = catchAsync(async (req, res) => { assertId(req.params.id); const c = await NvCandidate.findByIdAndUpdate(req.params.id, { $push: { notes: { text: req.body.text, by: req.user.name } } }, { new: true }); if (!c) throw new AppError(404, "Candidate not found"); ok(res, c, "Note added"); });
export const candidateMove = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const c = await NvCandidate.findByIdAndUpdate(req.params.id, { stage: req.body.stage }, { new: true });
  if (!c) throw new AppError(404, "Candidate not found");
  ok(res, c, "Candidate moved");
});
export const recruitingBoard = catchAsync(async (req, res) => {
  const filter = req.query.job_id ? { job_id: req.query.job_id } : {};
  const rows = await NvCandidate.find(filter).populate("job_id", "title").lean();
  const stages = ["applied", "screen", "interview", "offer", "hired", "rejected"];
  ok(res, Object.fromEntries(stages.map((s) => [s, rows.filter((r) => r.stage === s)])), "Recruiting pipeline");
});

// ═════════ Onboarding & offboarding ═════════
export const onboardingList = catchAsync(async (req, res) => {
  const filter = {}; ["kind", "status", "member_id"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const { data, meta } = await paginate(NvOnboarding, filter, req.query, { populate: [{ path: "member_id", select: "name title member_code" }] });
  ok(res, data, "Onboarding", { meta });
});
export const onboardingTask = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const o = await NvOnboarding.findById(req.params.id);
  const t = o?.tasks.id(req.params.taskId);
  if (!t) throw new AppError(404, "Task not found");
  t.done = req.body.done !== false; t.doneAt = t.done ? new Date() : undefined;
  o.progress = pct(o.tasks.filter((x) => x.done).length, o.tasks.length);
  if (o.progress === 100) {
    o.status = "completed"; o.completedAt = new Date();
    const m = await NvTeamMember.findById(o.member_id);
    if (m) { m.status = o.kind === "onboarding" ? "active" : "offboarded"; m.lifecycle.push({ stage: `${o.kind} completed`, date: new Date() }); await m.save(); if (o.kind === "offboarding" && m.user_id) await User.findByIdAndUpdate(m.user_id, { isBlocked: true }); }
  }
  await o.save();
  ok(res, o, "Task updated");
});
