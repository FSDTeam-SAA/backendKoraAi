import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import User from "../model/user.model.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, daysAgo, pct } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { assertPermission, assertCanGrant } from "../utils/novyaPermissions.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import { NvRole, NvDepartment, NvTeamMember, NvTimeOff, NvPerformanceReview, NvJobOpening, NvCandidate, NvOnboarding } from "../model/novyaTeam.model.js";

// Compensation is sensitive: only members of roles with "team.compensation.read" (or super admins) see it.
export const canSeeComp = async (user) => {
  if (user.role === "admin") {
    const m = await NvTeamMember.findOne({ user_id: user._id }).populate("role_id", "permissions").lean();
    if (!m) return true; // super admin without HR record
    if (!["active", "invited", "on_leave"].includes(m.status)) return false;
    return [...(m.role_id?.permissions || []), ...(m.access?.permissionsOverride || [])].some((p) => ["*", "team.*", "team.compensation.read"].includes(p));
  }
  return false;
};
const strip = (m, allowComp) => { if (allowComp) return m; const { compensation, ...rest } = m; return { ...rest, compensation: undefined }; };

// ═════════ Members ═════════
export const staffAssignees = catchAsync(async(req,res)=>{
  const staff=await User.find({role:"admin",isBlocked:{$ne:true}}).select("name email").sort({name:1}).limit(200).lean();
  const inactive=await NvTeamMember.find({status:{$nin:["active","invited","on_leave"]}}).select("user_id").lean();
  const blocked=new Set(inactive.map(member=>String(member.user_id)));
  ok(res,staff.filter(user=>!blocked.has(String(user._id))),"Internal staff assignees");
});
const memberCrud = makeCrud(NvTeamMember, {
  label: "Team member", searchFields: ["name", "email", "title", "member_code"], filterFields: ["status", "department_id", "role_id"], codeField: "member_code", codePrefix: "NOV",
  populate: [{ path: "department_id", select: "name" }, { path: "role_id", select: "name" }, { path: "manager_id", select: "name" }],
  allowed: ["name", "email", "phone", "title", "department_id", "role_id", "manager_id", "employment", "skills"],
  beforeCreate: async (b, req) => { if (b.role_id) await assertPermission(req.user, "team.access"); return { ...b, lifecycle: [{ stage: "Created", date: new Date() }] }; },
});
export const memberCreate = memberCrud.create;
export const memberDelete = catchAsync(async (req,res) => {
  assertId(req.params.id); await assertPermission(req.user,"team.access");
  const member=await NvTeamMember.findById(req.params.id);
  if(!member)throw new AppError(404,"Member not found");
  if(String(member.user_id)===String(req.user._id))throw new AppError(403,"Another administrator must archive your own staff record");
  // Keep the HR record so an inactive user cannot become a bootstrap administrator.
  member.status="offboarded";member.lifecycle.push({stage:"Staff record archived",date:new Date()});await member.save();
  if(member.user_id)await User.findByIdAndUpdate(member.user_id,{isBlocked:true});
  await logAudit(req,{action:"Staff record archived",category:"access",entityType:"NvTeamMember",entityId:member._id,entityName:member.name});
  ok(res,{_id:member._id,status:member.status},"Staff record archived and login blocked");
});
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
// Someone who is leaving or has left cannot be given as a manager.
const assertManager = async (managerId) => {
  if (!managerId) return;
  assertId(managerId, "manager_id");
  const manager = await NvTeamMember.findById(managerId).select("status").lean();
  if (!manager) throw new AppError(400, "Manager not found");
  if (["offboarding", "offboarded"].includes(manager.status)) throw new AppError(400, "This person has been offboarded and cannot be a manager");
};

export const memberUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const m = await NvTeamMember.findById(req.params.id);
  if (!m) throw new AppError(404, "Member not found");
  const editable = ["name", "email", "phone", "avatar", "title", "department_id", "role_id", "manager_id", "status", "employment", "compensation", "access", "documents", "equipment", "skills"];
  const body = Object.fromEntries(Object.entries(req.body).filter(([key]) => editable.includes(key)));
  if (body.manager_id && String(body.manager_id) !== String(m.manager_id || "")) {
    if (String(body.manager_id) === String(m._id)) throw new AppError(400, "A member cannot be their own manager");
    await assertManager(body.manager_id);
  }
  if ((body.role_id !== undefined && String(body.role_id || "") !== String(m.role_id || "")) || body.access !== undefined || (body.status !== undefined && body.status !== m.status)) {
    await assertPermission(req.user, "team.access");
    if (String(m.user_id) === String(req.user._id)) throw new AppError(403, "Another administrator must change your own access");
    if (m.role_id) { const current = await NvRole.findById(m.role_id).lean(); await assertCanGrant(req.user, current?.permissions); }
    if (body.role_id) { assertId(body.role_id); const role = await NvRole.findById(body.role_id).lean(); if (!role) throw new AppError(400, "Role not found"); await assertCanGrant(req.user, role.permissions); }
    if (body.access?.permissionsOverride !== undefined) await assertCanGrant(req.user, body.access.permissionsOverride);
  }
  if (body.compensation !== undefined) {
    await assertPermission(req.user, "team.compensation.write");
    if(String(m.user_id)===String(req.user._id))throw new AppError(403,'Independent compensation reviewer required');
    throw new AppError(409,'Compensation changes require a versioned people change request with independent approval');
  }
  if (body.compensation?.salary !== undefined && Number(body.compensation.salary) !== m.compensation?.salary) {
    body.compensation.history = [...(m.compensation?.history || []), { salary: m.compensation?.salary, from: m.compensation?.effectiveFrom, reason: body.compensation.reason || "Adjustment", approvedBy: req.user._id }];
    await logAudit(req, { action: "Compensation changed", category: "access", entityType: "NvTeamMember", entityId: m._id, entityName: m.name });
  }
  // Postgres bridge: nested objects are plain JSON (no toObject), so fall back to a copy instead of dropping existing fields.
  if (body.employment) body.employment = { ...(m.employment?.toObject?.() || m.employment || {}), ...body.employment };
  if (body.compensation) body.compensation = { ...(m.compensation?.toObject?.() || m.compensation || {}), ...body.compensation };
  m.set(body);
  await m.save();
  await logAudit(req, { action: "Team member updated", entityType: "NvTeamMember", entityId: m._id, entityName: m.name, meta: { fields: Object.keys(req.body) } });
  ok(res, m, "Member updated");
});

/** POST /team/members/invite { name, email, title, department_id, role_id } — creates login (role admin) + HR record + onboarding checklist */
export const memberInvite = catchAsync(async (req, res) => {
  const { name, email, title, department_id, role_id, manager_id, startDate, contractType } = req.body;
  if (!name || !email) throw new AppError(400, "name and email are required");
  if (await NvTeamMember.findOne({ email: email.toLowerCase() })) throw new AppError(409, "A team member with this email already exists");
  if (role_id) { assertId(role_id); const role = await NvRole.findById(role_id).lean(); if (!role) throw new AppError(400, "Role not found"); await assertCanGrant(req.user, role.permissions); }
  await assertManager(manager_id);
  let user = await User.findOne({ email: email.toLowerCase() });
  if (user && user.role !== "admin") throw new AppError(409, "This email belongs to a non-staff account. Use a separate internal account.");
  let tempPassword;
  const createdUser = !user;
  if (!user) { tempPassword = genCode("Tmp").replace("-", "") + "!a"; user = await User.create({ name, email: email.toLowerCase(), password: tempPassword, role: "admin", mustChangePassword: true, verificationInfo: { verified: true } }); }
  // A never-activated login left behind by an earlier failed invite gets a fresh temporary password; otherwise it could never be activated.
  else if (user.mustChangePassword && !(await NvTeamMember.exists({ user_id: user._id }))) { tempPassword = genCode("Tmp").replace("-", "") + "!a"; user.password = tempPassword; await user.save(); }
  let m;
  try { m = await NvTeamMember.create({ member_code: genCode("NOV"), user_id: user._id, name, email: email.toLowerCase(), title, department_id, role_id, manager_id, status: "invited", employment: { startDate, contractType }, lifecycle: [{ stage: "Invited", date: new Date() }] }); }
  catch (e) { if (createdUser) await User.deleteOne({ _id: user._id }); throw e; } // no orphan login when the staff record is invalid
  await NvOnboarding.create({ member_id: m._id, kind: "onboarding", tasks: ["Sign employment agreement", "Set up accounts & 2FA", "Equipment assigned", "Meet manager", "Complete security training"].map((label) => ({ label, owner: "HR" })) });
  await logAudit(req, { action: "Team member invited", category: "access", entityType: "NvTeamMember", entityId: m._id, entityName: name });
  created(res, { member: m, tempPassword }, "Member invited"); // temp password shown once; deliver via secure channel
});

export const memberOffboard = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const m = await NvTeamMember.findById(req.params.id);
  if (!m) throw new AppError(404, "Member not found");
  await assertPermission(req.user,"team.access");
  if(typeof req.body.reason!=="string"||req.body.reason.trim().length<10)throw new AppError(400,"An offboarding reason of at least 10 characters is required");
  if(String(m.user_id)===String(req.user._id))throw new AppError(403,"Another administrator must offboard your own staff record");
  if(["offboarding","offboarded"].includes(m.status))throw new AppError(409,"This member is already offboarding or offboarded");
  if(req.body.endDate && !Number.isFinite(new Date(req.body.endDate).getTime()))throw new AppError(400,"A valid end date is required");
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
  if(typeof req.body.reason!=="string"||req.body.reason.trim().length<10)throw new AppError(400,"An access change reason of at least 10 characters is required");
  if (String(m.user_id) === String(req.user._id)) throw new AppError(400, "You cannot revoke your own access");
  await User.findByIdAndUpdate(m.user_id, { isBlocked: req.body.blocked !== false });
  await logAudit(req, { action: req.body.blocked === false ? "Access restored" : "Access revoked", category: "access", entityType: "NvTeamMember", entityId: m._id, entityName: m.name, meta:{reason:req.body.reason.trim()} });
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
const deptCrud = makeCrud(NvDepartment, { label: "Department", searchFields: ["name"],populate:[{path:"lead_id",select:"name title"},{path:"parent_id",select:"name"}],allowed:["name","description","lead_id","parent_id","budget"], audit: true,
  beforeDelete: async (doc) => { if (await NvTeamMember.exists({ department_id: doc._id })) throw new AppError(409, "Move this department's members to another department first"); if (await NvDepartment.exists({ parent_id: doc._id })) throw new AppError(409, "Remove or move its sub-departments first"); } });
export const deptList = catchAsync(async (req, res) => {
  const [depts, counts] = await Promise.all([NvDepartment.find().populate("lead_id", "name").lean(), NvTeamMember.aggregate([{ $group: { _id: "$department_id", n: { $sum: 1 } } }])]);
  ok(res, depts.map((d) => ({ ...d, members: counts.find((c) => String(c._id) === String(d._id))?.n || 0 })), "Departments");
});
export const deptCreate = deptCrud.create; export const deptUpdate = deptCrud.update; export const deptDelete = deptCrud.remove; export const deptGet = deptCrud.get;

const roleCrud = makeCrud(NvRole, { label: "Role", searchFields: ["name"], beforeCreate: async (b, req) => { if (typeof b.name !== "string" || !b.name.trim()) throw new AppError(400, "Role name is required"); await assertCanGrant(req.user, b.permissions); return { ...b, name: b.name.trim(), slug: b.slug || b.name.trim().toLowerCase().replace(/\W+/g, "-") }; },
  allowed: ["name", "slug", "description", "permissions", "level"], audit: true,
  beforeDelete: async (doc, req) => {
    if (doc.isSystem) throw new AppError(409, "System roles cannot be deleted");
    if (await NvTeamMember.exists({ role_id: doc._id })) throw new AppError(409, "Assign this role's members to another role first");
    await assertCanGrant(req.user, doc.permissions);
  },
  beforeUpdate: async (body, doc, req) => {
    if (body.permissions !== undefined && await NvTeamMember.exists({ user_id: req.user._id, role_id: doc._id })) throw new AppError(403, "Another administrator must change your own role permissions");
    await assertCanGrant(req.user, doc.permissions);
    if (body.permissions !== undefined) await assertCanGrant(req.user, body.permissions);
    return body;
  },
});
export const roleList = catchAsync(async (req, res) => {
  const [roles, counts] = await Promise.all([NvRole.find().sort({ level: -1 }).lean(), NvTeamMember.aggregate([{ $group: { _id: "$role_id", n: { $sum: 1 } } }])]);
  ok(res, roles.map((r) => ({ ...r, members: counts.find((c) => String(c._id) === String(r._id))?.n || 0 })), "Roles");
});
export const roleGet = roleCrud.get; export const roleCreate = roleCrud.create; export const roleUpdate = roleCrud.update; export const roleDelete = roleCrud.remove;
export const roleMembers = catchAsync(async (req, res) => { assertId(req.params.id); ok(res, await NvTeamMember.find({ role_id: req.params.id }).select("name email title status"), "Role members"); });

// ═════════ Time off & absence ═════════
export const timeOffGet = makeCrud(NvTimeOff, { label: "Time off", populate: [{ path: "member_id", select: "name member_code" }] }).get;
export const timeOffList = catchAsync(async (req, res) => {
  const filter = {}; ["status", "member_id", "type"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const { data, meta } = await paginate(NvTimeOff, filter, req.query, { sortBy: "startDate", populate: [{ path: "member_id", select: "name member_code" }] });
  ok(res, data, "Time off", { meta });
});
export const timeOffCreate = catchAsync(async (req, res) => {
  const { member_id, startDate, endDate, type, reason } = req.body;
  if (!member_id || !startDate || !endDate) throw new AppError(400, "member_id, startDate, endDate are required");
  assertId(member_id, "member_id");
  if (!(await NvTeamMember.exists({ _id: member_id }))) throw new AppError(404, "Team member not found");
  if (!Number.isFinite(new Date(startDate).getTime()) || !Number.isFinite(new Date(endDate).getTime()) || new Date(endDate) < new Date(startDate)) throw new AppError(400, "Absence end date must be on or after its start date");
  if (await NvTimeOff.exists({ member_id, status: { $in: ["pending", "approved"] }, startDate: { $lte: new Date(endDate) }, endDate: { $gte: new Date(startDate) } })) throw new AppError(409, "An absence already covers these dates");
  const days = Math.max(1, Math.round((new Date(endDate) - new Date(startDate)) / 86400000) + 1);
  created(res, await NvTimeOff.create({ member_id, startDate, endDate, type, reason, days, status: req.body.record ? "approved" : "pending", decidedBy: req.body.record ? req.user._id : undefined }), "Time off recorded");
});
export const timeOffDecide = catchAsync(async (req, res) => {
  assertId(req.params.id);
  if (!["approve", "reject"].includes(req.body.decision)) throw new AppError(400, "Decision must be approve or reject");
  const t = await NvTimeOff.findOneAndUpdate({ _id: req.params.id, status: "pending" }, { status: req.body.decision === "reject" ? "rejected" : "approved", decidedBy: req.user._id, decidedAt: new Date() }, { returnDocument: 'after' });
  if (!t) throw new AppError(404, "Request not found");
  if (t.status === "approved" && t.startDate <= new Date() && t.endDate >= new Date()) await NvTeamMember.findByIdAndUpdate(t.member_id, { status: "on_leave" });
  ok(res, t, `Time off ${t.status}`);
});
export const absenceCalendar = catchAsync(async (req, res) => {
  const from = req.query.from ? new Date(req.query.from) : new Date(); const to = req.query.to ? new Date(req.query.to) : new Date(Date.now() + 30 * 86400000);
  ok(res, await NvTimeOff.find({ status: "approved", startDate: { $lte: to }, endDate: { $gte: from } }).populate("member_id", "name"), "Absence calendar");
});

// ═════════ Performance ═════════
export const reviewCrud = makeCrud(NvPerformanceReview, { label: "Performance review", filterFields: ["member_id", "status", "period"], populate: [{ path: "member_id", select: "name title member_code" }], beforeCreate: async (b, req) => { assertId(b.member_id, "member_id"); if (!(await NvTeamMember.exists({ _id: b.member_id }))) throw new AppError(404, "Team member not found"); return { ...b, reviewer_id: b.reviewer_id || req.user._id }; },
  beforeUpdate: (b, doc) => (b.status === "submitted" && doc.status !== "submitted" ? { ...b, submittedAt: new Date() } : b) });
export const performanceOverview = catchAsync(async (req, res) => {
  const [avg, dist, due] = await Promise.all([NvPerformanceReview.aggregate([{ $match: { status: { $ne: "draft" } } }, { $group: { _id: null, avg: { $avg: "$rating" } } }]), NvPerformanceReview.aggregate([{ $match: { status: { $ne: "draft" } } }, { $group: { _id: { $round: ["$rating", 0] }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]), NvTeamMember.find({ "employment.nextReviewAt": { $lte: new Date(Date.now() + 30 * 86400000) }, status: "active" }).select("name title employment.nextReviewAt").lean()]);
  ok(res, { averageRating: avg.length ? Math.round(avg[0].avg * 10) / 10 : null, distribution: dist, reviewsDue: due }, "Performance overview");
});

// ═════════ Recruiting ═════════
export const jobCrud = makeCrud(NvJobOpening, { label: "Job opening", searchFields: ["title"], filterFields: ["status", "department_id"], populate: [{ path: "department_id", select: "name" }] });
export const candidateCrud = makeCrud(NvCandidate, { label: "Candidate", searchFields: ["name", "email"],allowed:["name","email","phone","job_id","source","score","aiSummary","resume"], filterFields: ["job_id", "stage"], populate: [{ path: "job_id", select: "title" }] });
export const candidateNote = catchAsync(async (req, res) => { assertId(req.params.id);if(!req.body.text?.trim())throw new AppError(400,"A hiring note is required"); const c = await NvCandidate.findByIdAndUpdate(req.params.id, { $push: { notes: { text: req.body.text, by: req.user.name } } }, { returnDocument: 'after' }); if (!c) throw new AppError(404, "Candidate not found"); ok(res, c, "Note added"); });
export const candidateMove = catchAsync(async (req, res) => {
  assertId(req.params.id);
  if (!["applied", "screen", "interview", "offer", "hired", "rejected"].includes(req.body.stage)) throw new AppError(400, "Invalid candidate stage");
  const c = await NvCandidate.findByIdAndUpdate(req.params.id, { stage: req.body.stage }, { returnDocument: 'after', runValidators: true });
  if (!c) throw new AppError(404, "Candidate not found");
  ok(res, c, "Candidate moved");
});
export const candidateInterview=catchAsync(async(req,res)=>{
  assertId(req.params.id);
  const {at,interviewer,kind,feedback,score}=req.body;
  if(!Number.isFinite(new Date(at).getTime())||!interviewer?.trim())throw new AppError(400,"Interview date and interviewer are required");
  if(score!==undefined&&(!Number.isFinite(Number(score))||Number(score)<0||Number(score)>5))throw new AppError(400,"Interview score must be between 0 and 5");
  const candidate=await NvCandidate.findByIdAndUpdate(req.params.id,{$push:{interviews:{at,interviewer,kind,feedback,score}}},{returnDocument: 'after',runValidators:true});
  if(!candidate)throw new AppError(404,"Candidate not found");
  await logAudit(req,{action:"Candidate interview recorded",entityType:"NvCandidate",entityId:candidate._id,entityName:candidate.name});
  ok(res,candidate,"Interview recorded");
});
export const memberUploadDocument=catchAsync(async(req,res)=>{
  assertId(req.params.id);const member=await NvTeamMember.findById(req.params.id);if(!member)throw new AppError(404,"Member not found");
  if(!req.file)throw new AppError(400,"Choose a document");
  const upload=await uploadOnCloudinary(req.file.buffer,{resource_type:"raw",folder:"novya/team",public_id:`${Date.now()}_${req.file.originalname.replace(/[^\w.-]/g,"_")}`});
  if(!upload?.secure_url)throw new AppError(502,"Document storage did not return a file URL");
  member.documents.push({name:req.body.name?.trim()||req.file.originalname,type:req.body.type||"other",url:upload.secure_url,status:"draft"});await member.save();
  await logAudit(req,{action:"Staff document uploaded",category:"data",entityType:"NvTeamMember",entityId:member._id,entityName:member.name,meta:{name:req.file.originalname,sizeBytes:req.file.size}});
  created(res,member.documents.at(-1),"Document added to member record");
});
export const recruitingBoard = catchAsync(async (req, res) => {
  const filter = req.query.job_id ? { job_id: req.query.job_id } : {};
  const rows = await NvCandidate.find(filter).populate("job_id", "title").lean();
  const stages = ["applied", "screen", "interview", "offer", "hired", "rejected"];
  ok(res, Object.fromEntries(stages.map((s) => [s, rows.filter((r) => r.stage === s)])), "Recruiting pipeline");
});

// ═════════ Onboarding & offboarding ═════════
export const onboardingOverview = catchAsync(async(req,res)=>{
  const today=new Date();
  const [onboarding,offboarding,completed,journeys]=await Promise.all([
    NvOnboarding.countDocuments({kind:"onboarding",status:"in_progress"}),NvOnboarding.countDocuments({kind:"offboarding",status:"in_progress"}),NvOnboarding.countDocuments({status:"completed"}),
    NvOnboarding.find({status:"in_progress",tasks:{$elemMatch:{done:false,dueDate:{$lt:today}}}}).populate("member_id","name title").lean()
  ]);
  const attention=journeys.map(row=>({_id:row._id,member_id:row.member_id,kind:row.kind,overdueSteps:row.tasks.filter(task=>!task.done&&task.dueDate&&task.dueDate<today).length}));
  ok(res,{onboarding,offboarding,completed,overdueSteps:attention.reduce((sum,row)=>sum+row.overdueSteps,0),attention},"Journey overview");
});
export const onboardingGet = makeCrud(NvOnboarding, { label: "Onboarding", populate: [{ path: "member_id", select: "name title member_code" }] }).get;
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
  if(req.body.done!==false){
    const member=await NvTeamMember.findById(o.member_id);
    if(!member)throw new AppError(404,'Member not found');
    if(/revoke system access/i.test(t.label)&&!await User.exists({_id:member.user_id,isBlocked:true}))throw new AppError(409,'Identity provider has not confirmed access revocation');
    if(/security training/i.test(t.label)){
      const {NvLearningAssignment}=await import('../model/novyaLearn.model.js');
      const assignments=await NvLearningAssignment.find({learner_id:member.user_id,required:true}).lean();
      if(!assignments.length||assignments.some(a=>a.state!=='completed'))throw new AppError(409,'Required learning evidence is incomplete');
    }
    if(/employment agreement|archive documents/i.test(t.label)&&!member.documents.some(d=>d.status==='signed'))throw new AppError(409,'Signed document evidence required');
    if(/2fa/i.test(t.label)&&!member.access.twoFactor)throw new AppError(409,'Verified IAM second-factor evidence required');
    if(/equipment|collect equipment/i.test(t.label)&&o.kind==='offboarding'&&member.equipment.some(e=>!e.returnedAt))throw new AppError(409,'Equipment return evidence required');
  }
  t.done = req.body.done !== false; t.doneAt = t.done ? new Date() : undefined;
  const previouslyCompleted = o.status === "completed";
  o.progress = pct(o.tasks.filter((x) => x.done).length, o.tasks.length);
  if (o.progress === 100 && !previouslyCompleted) {
    o.status = "completed"; o.completedAt = new Date();
    const m = await NvTeamMember.findById(o.member_id);
    if (m) { m.status = o.kind === "onboarding" ? "active" : "offboarded"; m.lifecycle.push({ stage: `${o.kind} completed`, date: new Date() }); await m.save(); if (o.kind === "offboarding" && m.user_id) await User.findByIdAndUpdate(m.user_id, { isBlocked: true }); }
  }
  if(o.progress<100){o.status="in_progress";o.completedAt=undefined;}
  await o.save();
  await logAudit(req,{action:"Staff checklist updated",category:"access",entityType:"NvOnboarding",entityId:o._id,meta:{taskId:t._id,done:t.done,progress:o.progress}});
  ok(res, o, "Task updated");
});
