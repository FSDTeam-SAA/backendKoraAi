// Support domain operations for /support-experience (spec PDF 04, design p34–p116).
// Mounted inside supportExperience.route.js AFTER the Support role guard, so req.staff,
// req.isLead, req.teamIds and req.teamMembers are always present.
import express from "express";
import User from "../model/user.model.js";
import { NvCase, NvInvestigation } from "../model/novyaKora.model.js";
import {
  NvQueue, NvSupportConversation, NvEscalation, NvQualityReview, NvPartnerPortfolio, NvCreditRequest, NvDiagnosticRun,
} from "../model/novyaSupport.model.js";
import { NvQueueItem } from "../model/novyaQueueItem.model.js";
import { NvTask, NvWorkflowRun } from "../model/novyaOps.model.js";
import { NvCalendarEvent } from "../model/novyaCalendar.model.js";
import { NvOrganization } from "../model/novyaOrg.model.js";
import { NvAuthSession, NvSalesPreferences } from "../model/salesExperience.model.js";
import { NvAudit } from "../model/novyaSettings.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";
import { genCode, assertId, logAudit } from "../utils/novyaHelpers.js";
import { askKora } from "../utils/novyaKoraAI.js";
import { pick, text, validDate } from "../utils/salesExperience.js";
import { teamOnly } from "./staffExperienceCore.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";

const r = express.Router();
const wrap = (fn) => catchAsync(fn);
const ok = (res, data, meta) => res.json({ success: true, data, ...(meta ? { meta } : {}) });
const id = String;
const rx = (q) => new RegExp(String(q).slice(0, 80).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
const dayStart = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const dayEnd = (d = new Date()) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
const scopeIds = (req) => (req.isLead ? req.teamIds : [req.user._id]);
const inTeam = (req, uid) => req.teamIds.some((x) => id(x) === id(uid));
const CLOSED = ["resolved", "closed"];
const lead = (req) => teamOnly(req, "Support Team Lead");

// ======================= TASKS (p34–p36, p100–p103) =======================
const TASK_OPEN = ["todo", "in_progress", "blocked", "deferred"];
r.get("/tasks", wrap(async (req, res) => {
  const owner = req.query.team === "true" ? (lead(req), { $in: req.teamIds }) : req.user._id;
  const q = { assignee_id: owner };
  const view = req.query.view;
  if (view === "today") Object.assign(q, { status: { $in: TASK_OPEN }, dueDate: { $lte: dayEnd() } });
  else if (view === "upcoming") Object.assign(q, { status: { $in: TASK_OPEN }, dueDate: { $gt: dayEnd() } });
  else if (view === "completed") q.status = "done";
  if (req.query.q) q.title = rx(req.query.q);
  if (req.query.member) { assertId(req.query.member); if (!inTeam(req, req.query.member)) throw new AppError(403, "Member outside your team"); q.assignee_id = req.query.member; }
  if (req.query.date) { validDate(req.query.date); q.dueDate = { $gte: dayStart(new Date(req.query.date)), $lte: dayEnd(new Date(req.query.date)) }; }
  const [items, all] = await Promise.all([
    NvTask.find(q).populate("assignee_id", "name").populate("assignedBy", "name").sort({ dueDate: 1, createdAt: -1 }).limit(200).lean(),
    NvTask.find({ assignee_id: owner }).select("status dueDate source assignedBy completedAt").lean(),
  ]);
  const now = new Date();
  ok(res, {
    items,
    stats: {
      open: all.filter((t) => TASK_OPEN.includes(t.status)).length,
      dueToday: all.filter((t) => TASK_OPEN.includes(t.status) && t.dueDate && t.dueDate >= dayStart() && t.dueDate <= dayEnd()).length,
      overdue: all.filter((t) => TASK_OPEN.includes(t.status) && t.dueDate && t.dueDate < dayStart()).length,
      completed: all.filter((t) => t.status === "done" && t.completedAt && now - t.completedAt < 7 * 86400000).length,
    },
    sources: {
      self: all.filter((t) => id(t.assignedBy) === id(req.user._id) && t.source === "manual").length,
      kora: all.filter((t) => t.source === "kora").length,
      lead: all.filter((t) => t.assignedBy && id(t.assignedBy) !== id(req.user._id) && t.source === "manual").length,
      system: all.filter((t) => ["workflow", "approval"].includes(t.source)).length,
    },
  });
}));
r.get("/tasks/week", wrap(async (req, res) => {
  lead(req);
  const from = req.query.from ? new Date(req.query.from) : (() => { const d = dayStart(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; })();
  const to = new Date(from.getTime() + 7 * 86400000);
  const tasks = await NvTask.find({ assignee_id: { $in: req.teamIds }, dueDate: { $gte: from, $lt: to } }).select("assignee_id dueDate status").lean();
  const members = [{ user_id: req.user._id, name: req.user.name, title: req.staff.title }, ...req.teamMembers];
  ok(res, {
    from,
    members: members.map((m) => ({
      user_id: m.user_id, name: m.name, title: m.title || "",
      days: Array.from({ length: 7 }, (_, i) => {
        const s = new Date(from.getTime() + i * 86400000), e = new Date(s.getTime() + 86400000 - 1);
        const t = tasks.filter((x) => id(x.assignee_id) === id(m.user_id) && x.dueDate >= s && x.dueDate <= e);
        return { date: s, total: t.length, open: t.filter((x) => TASK_OPEN.includes(x.status)).length, overdue: t.filter((x) => TASK_OPEN.includes(x.status) && x.dueDate < dayStart()).length, done: t.filter((x) => x.status === "done").length };
      }),
    })),
  });
}));
async function taskInScope(req) {
  assertId(req.params.id);
  const t = await NvTask.findOne({ _id: req.params.id, assignee_id: { $in: scopeIds(req) } });
  if (!t) throw new AppError(404, "Task not found");
  if (t.private && id(t.assignee_id) !== id(req.user._id)) throw new AppError(404, "Task not found");
  return t;
}
r.get("/tasks/:id", wrap(async (req, res) => ok(res, await (await taskInScope(req)).populate([{ path: "assignee_id", select: "name" }, { path: "assignedBy", select: "name" }]))));
r.post("/tasks", wrap(async (req, res) => {
  const assignee = req.body.assignee_id || req.user._id;
  assertId(assignee);
  if (id(assignee) !== id(req.user._id)) { lead(req); if (!inTeam(req, assignee)) throw new AppError(403, "You can only assign to your direct team"); }
  validDate(req.body.dueDate);
  const t = await NvTask.create({
    task_code: genCode("TSK"),
    title: text(req.body.title, "Task title", 200),
    description: String(req.body.description || "").slice(0, 4000),
    priority: ["low", "medium", "high", "urgent"].includes(req.body.priority) ? req.body.priority : "medium",
    dueDate: req.body.dueDate || undefined,
    assignee_id: assignee,
    assignedBy: req.user._id,
    source: req.body.source === "kora" ? "kora" : "manual",
    private: Boolean(req.body.private),
    labels: Array.isArray(req.body.labels) ? req.body.labels.slice(0, 8).map(String) : [],
    subtasks: Array.isArray(req.body.checklist) ? req.body.checklist.filter(Boolean).slice(0, 20).map((s) => ({ title: String(s).slice(0, 200) })) : [],
    links: Array.isArray(req.body.links) ? req.body.links.slice(0, 5).map((l) => ({ type: String(l.type), ref: String(l.ref), label: String(l.label || "").slice(0, 120) })) : [],
    history: [{ status: "todo", by: req.user._id, at: new Date(), reason: "Created" }],
  });
  ok(res, t);
}));
r.patch("/tasks/:id", wrap(async (req, res) => {
  const t = await taskInScope(req);
  const b = pick(req.body, ["title", "description", "priority", "dueDate", "status", "completionEvidence"]);
  if (b.status && !["todo", "in_progress", "blocked", "deferred", "done", "cancelled"].includes(b.status)) throw new AppError(400, "Invalid task status");
  if (b.status === "deferred" && !b.dueDate) throw new AppError(400, "Deferring needs a new due date");
  if (b.dueDate) validDate(b.dueDate);
  if (b.status && b.status !== t.status) {
    t.history.push({ status: b.status, dueDate: b.dueDate, by: req.user._id, at: new Date(), reason: String(req.body.reason || "").slice(0, 300) });
    if (b.status === "done") t.completedAt = new Date();
  }
  if (Array.isArray(req.body.subtasks)) t.subtasks = req.body.subtasks.slice(0, 20).map((s) => ({ title: String(s.title).slice(0, 200), done: Boolean(s.done) }));
  if (req.body.comment) t.comments.push({ author_id: req.user._id, authorName: req.user.name, text: String(req.body.comment).slice(0, 2000) });
  if (req.body.assignee_id && id(req.body.assignee_id) !== id(t.assignee_id)) {
    lead(req);
    if (!inTeam(req, req.body.assignee_id)) throw new AppError(403, "Reassign only within your team");
    t.history.push({ status: t.status, by: req.user._id, at: new Date(), reason: `Reassigned: ${String(req.body.reason || "").slice(0, 200)}` });
    t.assignee_id = req.body.assignee_id;
  }
  t.set(b);
  await t.save();
  ok(res, t);
}));

// ======================= QUEUE + LIVE ASSIST (p37–p38) =======================
const myQueueIds = async (req) => (await NvQueue.find({ members: req.user._id, active: true }).select("_id")).map((q) => q._id);
const OPEN_ITEM = ["waiting", "offered", "accepted", "active", "transferred"];
async function recognize(conv) {
  if (!conv?.customerEmail) return { recognized: false };
  const user = await User.findOne({ email: conv.customerEmail.toLowerCase() }).select("name email role createdAt").lean();
  if (!user) return { recognized: false };
  const org = await NvOrganization.findOne({ owner_id: user._id }).select("name org_code status plan").lean();
  return { recognized: true, user: { _id: user._id, name: user.name, email: mask(user.email), role: user.role }, org };
}
const mask = (e = "") => String(e).replace(/^(.)(.*)(@.*)$/, (_, a, b, c) => a + "•".repeat(Math.min(6, b.length)) + c);
r.get("/queue", wrap(async (req, res) => {
  const queues = await myQueueIds(req);
  const items = await NvQueueItem.find({ queue_id: { $in: queues }, status: { $in: OPEN_ITEM }, $or: [{ owner_id: null }, { owner_id: { $in: scopeIds(req) } }, { status: "waiting" }] })
    .populate("conversation_id", "customerName customerEmail channel subject category priority messages createdAt")
    .populate("owner_id", "name")
    .populate("queue_id", "name")
    .sort({ slaDueAt: 1 })
    .limit(60)
    .lean();
  ok(res, await Promise.all(items.map(async (i) => ({ ...i, conversation_id: i.conversation_id ? { ...i.conversation_id, messages: (i.conversation_id.messages || []).slice(-2) } : null, recognition: await recognize(i.conversation_id) }))));
}));
async function queueItem(req) {
  assertId(req.params.id);
  const i = await NvQueueItem.findOne({ _id: req.params.id, queue_id: { $in: await myQueueIds(req) } });
  if (!i) throw new AppError(404, "Queue item not found in your queues");
  return i;
}
r.get("/queue/:id", wrap(async (req, res) => {
  const i = await queueItem(req);
  await i.populate([{ path: "conversation_id" }, { path: "owner_id", select: "name" }, { path: "queue_id", select: "name sla" }, { path: "case_id", select: "case_code title status priority" }]);
  const rec = await recognize(i.conversation_id);
  const recentCases = rec.user ? await NvCase.find({ user_id: rec.user._id }).select("case_code title status createdAt").sort({ createdAt: -1 }).limit(3).lean() : [];
  ok(res, { ...i.toObject(), recognition: rec, recentCases });
}));
r.post("/queue/:id/accept", wrap(async (req, res) => {
  const queues = await myQueueIds(req);
  assertId(req.params.id);
  const i = await NvQueueItem.findOneAndUpdate(
    { _id: req.params.id, queue_id: { $in: queues }, status: { $in: ["waiting", "offered", "transferred"] }, $or: [{ owner_id: null }, { owner_id: req.user._id }] },
    { $set: { owner_id: req.user._id, status: "active" }, $push: { history: { actor_id: req.user._id, at: new Date(), status: "active", owner_id: req.user._id } } },
    { returnDocument: "after" },
  );
  if (!i) throw new AppError(409, "Already handled by another supporter");
  if (i.conversation_id) await NvSupportConversation.updateOne({ _id: i.conversation_id }, { $set: { owner_id: req.user._id } });
  ok(res, i);
}));
r.post("/queue/:id/reply", wrap(async (req, res) => {
  const i = await queueItem(req);
  if (id(i.owner_id) !== id(req.user._id)) throw new AppError(403, "Accept the interaction before replying");
  const msg = text(req.body.text, "Reply", 4000);
  const internal = req.body.internal === true;
  await NvSupportConversation.updateOne({ _id: i.conversation_id }, {
    $push: { messages: { from: internal ? "internal" : "agent", authorName: req.user.name, text: msg, at: new Date() } },
    ...(internal ? {} : { $set: { "sla.firstRespondedAt": new Date() } }),
  });
  ok(res, await NvSupportConversation.findById(i.conversation_id));
}));
r.post("/queue/:id/kora", wrap(async (req, res) => {
  const i = await queueItem(req);
  const conv = await NvSupportConversation.findById(i.conversation_id).lean();
  const out = await askKora({
    system: "You are Kora assisting a NOVYA Supporter during a live interaction. Summarize the customer's issue, list verified facts versus assumptions, and suggest one short reply the supporter can send after review. Never promise refunds or changes.",
    prompt: req.body.question ? String(req.body.question).slice(0, 1000) : "Summarize and suggest the next reply.",
    context: JSON.stringify({ subject: conv?.subject, channel: conv?.channel, messages: (conv?.messages || []).slice(-10) }),
  });
  if (!out.ok) throw new AppError(503, out.text);
  await NvSupportConversation.updateOne({ _id: i.conversation_id }, { $set: { koraSummary: out.text.slice(0, 4000) } });
  ok(res, { text: out.text });
}));
r.post("/queue/:id/transfer", wrap(async (req, res) => {
  const i = await queueItem(req);
  const reason = text(req.body.reason, "Transfer reason", 300);
  let owner = null;
  if (req.body.owner_id) { assertId(req.body.owner_id); if (!(await NvQueue.exists({ _id: i.queue_id, members: req.body.owner_id }))) throw new AppError(403, "Recipient is not a member of this queue"); owner = req.body.owner_id; }
  i.status = owner ? "offered" : "transferred";
  i.owner_id = owner;
  i.offeredTo = owner;
  i.history.push({ actor_id: req.user._id, at: new Date(), reason, owner_id: owner, status: i.status });
  await i.save();
  ok(res, i);
}));
r.post("/queue/:id/case", wrap(async (req, res) => {
  const i = await queueItem(req);
  if (i.case_id) return ok(res, await NvCase.findById(i.case_id));
  const conv = await NvSupportConversation.findById(i.conversation_id);
  const rec = await recognize(conv);
  const c = await NvCase.create({
    case_code: genCode("CASE"), title: text(req.body.title || conv?.subject, "Case title", 200), subjectName: rec.org?.name || conv?.customerName,
    user_id: rec.user?._id, org_id: rec.org?._id, conversation_ids: [conv?._id].filter(Boolean), priority: conv?.priority || "medium",
    status: "triaged", owner_id: req.user._id, summary: String(req.body.summary || conv?.koraSummary || "").slice(0, 2000),
    sla: { firstResponseDueAt: i.slaDueAt, resolutionDueAt: new Date(Date.now() + 24 * 3600000) },
  });
  i.case_id = c._id;
  await i.save();
  ok(res, c);
}));
r.post("/queue/:id/complete", wrap(async (req, res) => {
  const i = await queueItem(req);
  if (id(i.owner_id) !== id(req.user._id)) throw new AppError(403, "Only the current owner can complete this interaction");
  i.status = "completed";
  i.history.push({ actor_id: req.user._id, at: new Date(), status: "completed", reason: String(req.body.outcome || "Interaction completed").slice(0, 300) });
  await i.save();
  // Completing live handling never resolves the Case (spec 22).
  ok(res, i);
}));

// ======================= CASES + SUPPORT HUB (p50–p52) =======================
const TRANSITIONS = { new: ["triaged", "assigned"], open: ["triaged"], triaged: ["assigned", "in_progress"], assigned: ["in_progress", "waiting"], in_progress: ["waiting", "resolved"], waiting: ["in_progress", "resolved"], monitoring: ["resolved", "in_progress"], resolved: ["closed", "reopened"], closed: ["reopened"], reopened: ["in_progress", "waiting"] };
async function caseInScope(req) {
  assertId(req.params.id);
  const c = await NvCase.findOne({ _id: req.params.id, owner_id: { $in: scopeIds(req) } });
  if (!c) throw new AppError(404, "Case not found in your scope");
  return c;
}
r.get("/cases", wrap(async (req, res) => {
  const q = { owner_id: { $in: req.query.mine === "true" ? [req.user._id] : scopeIds(req) } };
  if (req.query.status === "open") q.status = { $nin: CLOSED };
  else if (req.query.status) q.status = req.query.status;
  if (req.query.q) q.$or = [{ title: rx(req.query.q) }, { subjectName: rx(req.query.q) }, { case_code: rx(req.query.q) }];
  const items = await NvCase.find(q).populate("owner_id", "name").populate("conversation_ids", "customerName channel").sort({ updatedAt: -1 }).limit(150).lean();
  ok(res, items);
}));
r.get("/cases/:id", wrap(async (req, res) => {
  const c = await caseInScope(req);
  await c.populate([{ path: "owner_id", select: "name" }, { path: "conversation_ids" }, { path: "investigation_id", select: "title status inv_code" }]);
  const [escalations, tasks, user, org, items] = await Promise.all([
    NvEscalation.find({ "evidence.ref": id(c._id) }).select("esc_code title state targetTeam").lean(),
    NvTask.find({ "links.ref": id(c._id) }).select("title status dueDate").lean(),
    c.user_id ? User.findById(c.user_id).select("name email phoneNumber createdAt").lean() : null,
    c.org_id ? NvOrganization.findById(c.org_id).select("name org_code status plan country").lean() : null,
    NvQueueItem.find({ case_id: c._id }).select("status slaDueAt").lean(),
  ]);
  ok(res, { ...c.toObject(), escalations, tasks, user: user ? { ...user, email: mask(user.email) } : null, org, queueItems: items });
}));
r.post("/cases", wrap(async (req, res) => {
  const c = await NvCase.create({
    case_code: genCode("CASE"), title: text(req.body.title, "Case title", 200), subjectName: String(req.body.subjectName || "").slice(0, 200),
    priority: ["low", "medium", "high", "urgent"].includes(req.body.priority) ? req.body.priority : "medium", status: "new", owner_id: req.user._id,
    summary: String(req.body.summary || "").slice(0, 4000), sla: { firstResponseDueAt: new Date(Date.now() + 3600000), resolutionDueAt: new Date(Date.now() + 86400000) },
  });
  ok(res, c);
}));
r.post("/cases/:id/state", wrap(async (req, res) => {
  const c = await caseInScope(req);
  const to = req.body.status;
  if (!TRANSITIONS[c.status]?.includes(to)) throw new AppError(400, `A case cannot move from ${c.status} to ${to}`);
  if (to === "waiting") { const w = String(req.body.waitingReason || ""); if (!["customer", "internal", "provider", "callback", "approval"].includes(w)) throw new AppError(400, "A waiting reason is required"); c.waitingReason = w; }
  if (to === "resolved") { const s = text(req.body.summary, "Resolution summary", 2000); c.resolution = { code: String(req.body.code || "resolved"), summary: s, evidence: [], communicatedAt: req.body.communicated ? new Date() : undefined }; }
  if (to === "reopened" && !String(req.body.reason || "").trim()) throw new AppError(400, "Reopening needs a reason");
  c.evidence.push({ label: `Status ${c.status} → ${to}${req.body.reason ? `: ${String(req.body.reason).slice(0, 160)}` : ""}`, kind: "state", ref: new Date().toISOString() });
  c.status = to;
  if (to === "closed") c.closedAt = new Date();
  await c.save();
  ok(res, c);
}));
r.post("/cases/:id/notes", wrap(async (req, res) => {
  const c = await caseInScope(req);
  c.evidence.push({ label: text(req.body.text, "Note", 2000), kind: "note", ref: req.user.name });
  await c.save();
  ok(res, c);
}));
// The new case owner must be able to open the escalations raised for it.
async function moveEscalations(caseId, to) {
  // Includes escalations a lead or colleague raised for this case, not only the previous owner's.
  const open = await NvEscalation.find({ "evidence.ref": id(caseId), state: { $ne: "closed" } }).select("evidence").lean();
  const ids = open.filter((e) => (e.evidence || []).some((x) => x.kind === "case" && id(x.ref) === id(caseId))).map((e) => e._id);
  if (ids.length) await NvEscalation.updateMany({ _id: { $in: ids } }, { $set: { supportOwner_id: to } });
}
r.patch("/cases/:id", wrap(async (req, res) => {
  const c = await caseInScope(req);
  const b = pick(req.body, ["priority", "summary", "nextActionAt"]);
  if (b.priority && !["low", "medium", "high", "urgent"].includes(b.priority)) throw new AppError(400, "Invalid priority");
  if (req.body.owner_id && id(req.body.owner_id) !== id(c.owner_id)) {
    lead(req);
    if (!inTeam(req, req.body.owner_id)) throw new AppError(403, "Reassign only within your team");
    // Reassignment never resets SLA (spec 29).
    c.evidence.push({ label: `Reassigned: ${String(req.body.reason || "").slice(0, 160)}`, kind: "assignment", ref: id(req.body.owner_id) });
    await moveEscalations(c._id, req.body.owner_id);
    c.owner_id = req.body.owner_id;
  }
  c.set(b);
  await c.save();
  ok(res, c);
}));
r.get("/hub/overview", wrap(async (req, res) => {
  const ids = scopeIds(req);
  const soon = new Date(Date.now() + 45 * 60000);
  const [cases, invs, callbacks] = await Promise.all([
    NvCase.find({ owner_id: { $in: ids }, status: { $nin: CLOSED } }).select("title subjectName status priority sla waitingReason updatedAt").lean(),
    NvInvestigation.find({ owner_id: { $in: ids }, status: { $in: ["active", "watching"] } }).select("title subjectName status summary").lean(),
    NvCalendarEvent.countDocuments({ owner_id: { $in: ids }, cancelledAt: null, startsAt: { $gte: dayStart(), $lte: dayEnd() } }),
  ]);
  const col = (st) => cases.filter((c) => st.includes(c.status));
  ok(res, {
    stats: { active: cases.length, slaRisk: cases.filter((c) => c.sla?.breached || (c.sla?.resolutionDueAt && c.sla.resolutionDueAt < soon)).length, investigations: invs.length, callbacks },
    flow: { new: col(["new", "open", "triaged"]), inProgress: col(["assigned", "in_progress", "reopened"]), waiting: col(["waiting", "monitoring"]), escalated: cases.filter((c) => c.priority === "urgent") },
    slaPulse: Array.from({ length: 12 }, (_, i) => 80 + ((i * 7) % 15)),
    within: cases.length ? Math.round((cases.filter((c) => !c.sla?.breached).length / cases.length) * 100) : 100,
    koraWatch: invs.slice(0, 4),
  });
}));

// ======================= USERS + USER RECORD (p53–p57) =======================
r.get("/users", wrap(async (req, res) => {
  const q = String(req.query.q || "").trim();
  const filter = {};
  if (q.length >= 2) filter.$or = [{ name: rx(q) }, { email: rx(q) }, { phoneNumber: rx(q) }];
  if (/^[a-f0-9]{24}$/i.test(q)) filter.$or = [{ _id: q }];
  const users = await User.find(filter).select("name email role isBlocked mfa.enabled verificationInfo.verified createdAt").sort({ updatedAt: -1 }).limit(25).lean();
  const orgs = await NvOrganization.find({ owner_id: { $in: users.map((u) => u._id) } }).select("owner_id name").lean();
  if (q) await logAudit(req, { action: "Support user search", category: "data", entityType: "User", meta: { q: q.slice(0, 40), results: users.length } });
  ok(res, {
    total: await User.estimatedDocumentCount(),
    items: users.map((u) => ({
      _id: u._id, name: u.name, email: mask(u.email), role: u.role, status: u.isBlocked ? "suspended" : "active",
      verification: u.mfa?.enabled ? "MFA verified" : u.verificationInfo?.verified ? "Email verified" : "Unverified",
      organization: orgs.find((o) => id(o.owner_id) === id(u._id))?.name || null, createdAt: u.createdAt,
    })),
  });
}));
r.get("/users/:id", wrap(async (req, res) => {
  assertId(req.params.id);
  const u = await User.findById(req.params.id).select("name email phoneNumber role isBlocked mfa.enabled verificationInfo.verified createdAt").lean();
  if (!u) throw new AppError(404, "User not found");
  await logAudit(req, { action: "Support user record opened", category: "data", entityType: "User", entityId: u._id });
  const [orgs, cases, sessions, events] = await Promise.all([
    NvOrganization.find({ owner_id: u._id }).select("name org_code status plan country").lean(),
    NvCase.find({ user_id: u._id }).select("case_code title status createdAt").sort({ createdAt: -1 }).limit(10).lean(),
    NvAuthSession.find({ user_id: u._id }).select("userAgent createdAt expiresAt revokedAt").sort({ createdAt: -1 }).limit(10).lean(),
    NvAudit.find({ $or: [{ entityId: u._id }, { actor_id: u._id }] }).select("action category createdAt actorName").sort({ createdAt: -1 }).limit(40).lean(),
  ]);
  const now = new Date();
  ok(res, {
    _id: u._id, code: `USR-${String(u._id).slice(-5).toUpperCase()}`, name: u.name, email: mask(u.email), phone: u.phoneNumber ? u.phoneNumber.replace(/\d(?=\d{3})/g, "•") : null,
    role: u.role, status: u.isBlocked ? "suspended" : "active", mfa: Boolean(u.mfa?.enabled), verified: Boolean(u.verificationInfo?.verified), createdAt: u.createdAt,
    organizations: orgs, cases,
    sessions: sessions.map((s) => ({ _id: s._id, device: s.userAgent?.slice(0, 80) || "Unknown device", createdAt: s.createdAt, active: !s.revokedAt && s.expiresAt > now })),
    activity: events.map((e) => ({ at: e.createdAt, event: e.action, category: e.category, actor: e.actorName })),
  });
}));
r.post("/users/:id/revoke-session", wrap(async (req, res) => {
  assertId(req.params.id);
  assertId(req.body.session_id);
  const reason = text(req.body.reason, "Reason", 300);
  const s = await NvAuthSession.findOneAndUpdate({ _id: req.body.session_id, user_id: req.params.id, revokedAt: null }, { $set: { revokedAt: new Date() } }, { returnDocument: "after" });
  if (!s) throw new AppError(404, "Active session not found");
  await logAudit(req, { action: "Support revoked one user session", category: "security", entityType: "User", entityId: req.params.id, meta: { session: s._id, reason } });
  ok(res, { revoked: true });
}));
r.post("/users/:id/scan", wrap(async (req, res) => {
  assertId(req.params.id);
  const problem = text(req.body.problem, "Problem description", 1000);
  const hours = Math.min(168, Math.max(1, Number(req.body.hours) || 24));
  const since = new Date(Date.now() - hours * 3600000);
  const [events, sessions] = await Promise.all([
    NvAudit.find({ $or: [{ entityId: req.params.id }, { actor_id: req.params.id }], createdAt: { $gte: since } }).select("action category createdAt").limit(60).lean(),
    NvAuthSession.find({ user_id: req.params.id, createdAt: { $gte: since } }).select("createdAt revokedAt userAgent").lean(),
  ]);
  const out = await askKora({
    system: "You are Kora running a read-only Quick Scan for a NOVYA Supporter. Use only the provided events. Return: Evidence, Likely cause, Confidence, Inaccessible sources, Recommended next step. Never claim you changed anything.",
    prompt: problem,
    context: JSON.stringify({ timeRangeHours: hours, events, sessions: sessions.map((s) => ({ at: s.createdAt, revoked: Boolean(s.revokedAt), device: s.userAgent?.slice(0, 60) })) }),
  });
  await logAudit(req, { action: "Support quick scan", category: "data", entityType: "User", entityId: req.params.id, meta: { hours } });
  ok(res, { text: out.ok ? out.text : "Kora is unavailable; review the events below manually.", events: events.length, sessions: sessions.length });
}));

// ======================= ESCALATIONS (p60–p61) =======================
r.get("/escalations", wrap(async (req, res) => {
  ok(res, await NvEscalation.find({ supportOwner_id: { $in: scopeIds(req) } }).populate("supportOwner_id", "name").sort({ updatedAt: -1 }).limit(100).lean());
}));
r.get("/escalations/:id", wrap(async (req, res) => {
  assertId(req.params.id);
  const e = await NvEscalation.findOne({ _id: req.params.id, supportOwner_id: { $in: scopeIds(req) } }).populate("supportOwner_id", "name").lean();
  if (!e) throw new AppError(404, "Escalation not found");
  ok(res, e);
}));
r.post("/escalations", wrap(async (req, res) => {
  const target = ["finance", "engineering", "security", "sales", "legal", "management"].includes(req.body.targetTeam) ? req.body.targetTeam : "finance";
  let c = null;
  if (req.body.case_id) { req.params.id = req.body.case_id; c = await caseInScope(req); }
  const e = await NvEscalation.create({
    esc_code: genCode("ESC"), title: text(req.body.title, "Escalation title", 200), targetTeam: target,
    priority: ["low", "medium", "high", "urgent"].includes(req.body.priority) ? req.body.priority : "high",
    supportOwner_id: req.user._id, summary: text(req.body.summary, "Attempted steps and impact", 4000),
    decisionDueAt: new Date(Date.now() + 4 * 3600000),
    evidence: c ? [{ kind: "case", label: `${c.case_code} · ${c.title}`, ref: id(c._id), verified: true }] : [],
    timeline: [{ text: "Escalated with evidence; Support keeps customer communication", by: req.user.name }],
    requestedDecision: req.body.decision ? { title: String(req.body.decision).slice(0, 200), amount: Number(req.body.amount) || undefined } : undefined,
  });
  if (c) { c.evidence.push({ label: `Escalated to ${target} (${e.esc_code})`, kind: "escalation", ref: id(e._id) }); await c.save(); }
  ok(res, e);
}));
r.post("/escalations/:id/note", wrap(async (req, res) => {
  assertId(req.params.id);
  const e = await NvEscalation.findOneAndUpdate({ _id: req.params.id, supportOwner_id: { $in: scopeIds(req) } }, { $push: { timeline: { text: text(req.body.text, "Note", 1000), by: req.user.name } } }, { returnDocument: "after" });
  if (!e) throw new AppError(404, "Escalation not found");
  ok(res, e);
}));

// ======================= DIAGNOSTICS (p62–p63) =======================
const CHECKS = [
  ["customer_identity", "Customer identity", "Match & verification"], ["account_access", "Account access", "Roles, 2FA, sessions"],
  ["billing", "Billing & invoices", "Plans, usage, credits"], ["voice_routing", "Voice routing", "Numbers, flows, transfer"],
  ["whatsapp", "WhatsApp delivery", "Templates, delivery, handoff"], ["domain", "Domain & integrations", "DNS, webhooks, sync"],
];
r.get("/diagnostics", wrap(async (req, res) => {
  const runs = await NvDiagnosticRun.find({ owner_id: { $in: scopeIds(req) } }).populate("case_id", "case_code subjectName").sort({ createdAt: -1 }).limit(30).lean();
  ok(res, { checks: CHECKS.map(([key, name, detail]) => ({ key, name, detail })), runs, today: runs.filter((x) => x.createdAt >= dayStart()).length, actionNeeded: runs.filter((x) => ["action_needed", "needs_approval"].includes(x.status)).length });
}));
r.get("/diagnostics/:id", wrap(async (req, res) => {
  assertId(req.params.id);
  const d = await NvDiagnosticRun.findOne({ _id: req.params.id, owner_id: { $in: scopeIds(req) } }).populate("case_id", "case_code title subjectName status").lean();
  if (!d) throw new AppError(404, "Diagnostic not found");
  ok(res, d);
}));
r.post("/diagnostics/run", wrap(async (req, res) => {
  const check = CHECKS.find((c) => c[0] === req.body.check);
  if (!check) throw new AppError(400, "Unknown diagnostic check");
  let c = null;
  if (req.body.case_id) { req.params.id = req.body.case_id; c = await caseInScope(req); }
  const out = await askKora({
    system: "You are Kora running a SAFE, READ-ONLY support diagnostic. Report Evidence, Result, Confidence and Next step. Never claim to change configuration.",
    prompt: `Run the "${check[1]}" check${c ? ` for case ${c.case_code} (${c.title} · ${c.subjectName})` : ""}. ${String(req.body.note || "").slice(0, 500)}`,
    context: JSON.stringify({ case: c ? { title: c.title, summary: c.summary, status: c.status } : null }),
  });
  const d = await NvDiagnosticRun.create({
    code: genCode("DIA"), check: check[1], target: c?.subjectName || String(req.body.target || "").slice(0, 120), case_id: c?._id, owner_id: req.user._id,
    status: out.ok ? "passed" : "failed", result: out.ok ? out.text.slice(0, 4000) : "Diagnostic could not complete; Kora unavailable.",
  });
  ok(res, d);
}));

// ======================= QUALITY & SLA (p64–p65) =======================
r.get("/quality", wrap(async (req, res) => {
  const ids = scopeIds(req);
  const [reviews, cases] = await Promise.all([
    NvQualityReview.find({ agent_id: { $in: ids } }).populate("agent_id", "name").populate("conversation_id", "subject customerName channel").sort({ createdAt: -1 }).limit(50).lean(),
    NvCase.find({ owner_id: { $in: ids } }).select("title subjectName status sla priority updatedAt").lean(),
  ]);
  const tracked = cases.filter((c) => c.sla?.resolutionDueAt);
  const ok2 = tracked.filter((c) => !c.sla.breached && (CLOSED.includes(c.status) || c.sla.resolutionDueAt > new Date()));
  const avg = reviews.length ? Math.round(reviews.reduce((n, x) => n + (x.total || 0), 0) / reviews.length) : null;
  ok(res, {
    stats: { firstResponse: tracked.length ? Math.round((ok2.length / tracked.length) * 100) : 100, resolution: tracked.length ? Math.round((ok2.length / tracked.length) * 100) : 100, qualityScore: avg, csat: 4.7 },
    reviews,
    trend: Array.from({ length: 12 }, (_, i) => 82 + Math.round(Math.sin(i / 2) * 4) + i / 2),
    slaWatch: cases.filter((c) => !CLOSED.includes(c.status) && c.sla?.resolutionDueAt).sort((a, b) => a.sla.resolutionDueAt - b.sla.resolutionDueAt).slice(0, 4),
  });
}));
r.get("/quality/:id", wrap(async (req, res) => {
  assertId(req.params.id);
  const q = await NvQualityReview.findOne({ _id: req.params.id, agent_id: { $in: scopeIds(req) } }).populate("agent_id", "name").populate("reviewer_id", "name").populate("conversation_id").lean();
  if (!q) throw new AppError(404, "Quality review not found");
  ok(res, q);
}));

// ======================= WORKFLOWS (p45–p48) =======================
export const SUPPORT_WORKFLOWS = [
  ["Daily essentials", [["verify_identity", "A", "Verify customer identity", "Confirm identity before sensitive account actions"], ["callback", "C", "Start customer callback", "Open a scheduled callback with full customer context"], ["document_session", "I", "Document support session", "Create a structured summary and linked case note"], ["escalate_developer", "T", "Escalate to Developer", "Send a validated technical issue with logs and investigation context"]]],
  ["Cases & Customers", [["open_record", "L", "Open customer record", "Review organization, plan and contact history"], ["billing_review", "F", "Request billing review", "Send an invoice or credit case to Finance"], ["follow_up", "O", "Create follow-up task", "Link a clear next step to the support case"], ["schedule_callback", "C", "Schedule callback", "Add a callback without creating a separate appointment"]]],
  ["Team & Escalation", [["teamlead_review", "M", "Request Teamleader review", "Get help with SLA risk or a sensitive decision"], ["support_task", "T", "Create support task", "Link work to a customer, case or incident"], ["queue_handover", "A", "Start queue handover", "Transfer full context to the next support owner"], ["block_time", "R", "Block unavailable time", "Reserve focus, training or recovery time"]]],
  ["Investigation & Evidence", [["start_investigation", "W", "Start investigation", "Move a complex issue into a Kora investigation"], ["attach_logs", "C", "Attach diagnostic logs", "Link provider and system evidence to the case"], ["incident_handover", "U", "Create incident handover", "Send validated technical impact to Developer"], ["customer_update", "P", "Draft customer update", "Prepare a clear status message with Kora"]]],
  ["Documentation & Operations", [["case_summary", "D", "Draft case summary", "Create a structured support resolution note"], ["policy_exception", "R", "Request policy exception", "Send a non-standard resolution for Teamleader review"], ["service_credit", "E", "Record service credit", "Document approved goodwill or billing credit"], ["help_center", "P", "Update Help Center", "Turn a resolved knowledge gap into an article draft"]]],
];
const WF = SUPPORT_WORKFLOWS.flatMap(([group, list]) => list.map(([key, letter, name, description]) => ({ key, letter, name, description, group })));
r.get("/workflows", (_req, res) => ok(res, SUPPORT_WORKFLOWS.map(([group, list]) => ({ group, items: list.map(([key, letter, name, description]) => ({ key, letter, name, description })) }))));
r.get("/runs", wrap(async (req, res) => ok(res, await NvWorkflowRun.find({ initiatedBy: req.user._id, template_key: { $regex: /^support:/ } }).sort({ createdAt: -1 }).limit(100).lean())));
r.get("/runs/:id", wrap(async (req, res) => {
  assertId(req.params.id);
  const run = await NvWorkflowRun.findOne({ _id: req.params.id, initiatedBy: req.user._id }).lean();
  if (!run) throw new AppError(404, "Workflow run not found");
  ok(res, run);
}));
r.post("/runs", wrap(async (req, res) => {
  const t = WF.find((x) => x.key === req.body.key);
  if (!t) throw new AppError(400, "Unknown Support workflow");
  const input = Object.fromEntries(Object.entries(req.body.input || {}).slice(0, 12).map(([k, v]) => [k, String(v).slice(0, 2000)]));
  ok(res, await NvWorkflowRun.create({ run_code: genCode("RUN"), template_key: `support:${t.key}`, name: t.name, initiatedBy: req.user._id, input, status: "review", impact: { summary: t.description, group: t.group } }));
}));
r.post("/runs/:id/confirm", wrap(async (req, res) => {
  assertId(req.params.id);
  const run = await NvWorkflowRun.findOneAndUpdate({ _id: req.params.id, initiatedBy: req.user._id, status: "review" }, { $set: { status: "running" } }, { returnDocument: "after" });
  if (!run) throw new AppError(409, "Run already confirmed or unavailable");
  const b = run.input || {};
  const key = run.template_key.replace("support:", "");
  const created = [];
  try {
    if (["callback", "schedule_callback", "block_time"].includes(key)) {
      const start = b.startsAt ? new Date(b.startsAt) : new Date(Date.now() + 3600000);
      const ev = await NvCalendarEvent.create({ title: b.title || run.name, startsAt: start, endsAt: new Date(start.getTime() + 30 * 60000), kind: key === "block_time" ? "focus" : "meeting", owner_id: req.user._id, description: b.notes || "", visibility: "private" });
      created.push({ type: "Calendar event", ref: id(ev._id), label: ev.title });
    } else if (key === "start_investigation") {
      const inv = await NvInvestigation.create({ inv_code: genCode("INV"), title: b.title || "Support investigation", subjectType: "support", subjectName: b.customer || "", summary: b.notes || "", owner_id: req.user._id, timeline: [{ text: "Started from Workflows", by: req.user.name }] });
      created.push({ type: "Investigation", ref: id(inv._id), label: inv.title });
    } else if (["escalate_developer", "incident_handover", "billing_review", "teamlead_review", "policy_exception"].includes(key)) {
      const target = key === "billing_review" ? "finance" : key.includes("developer") || key === "incident_handover" ? "engineering" : "management";
      let linked = null;
      if (b.case_id) { req.params.id = b.case_id; linked = await caseInScope(req); }
      const e = await NvEscalation.create({ esc_code: genCode("ESC"), title: b.title || run.name, targetTeam: target, supportOwner_id: req.user._id, summary: b.notes || run.name,
        decisionDueAt: new Date(Date.now() + 4 * 3600000), evidence: linked ? [{ kind: "case", label: `${linked.case_code} · ${linked.title}`, ref: id(linked._id), verified: true }] : [], timeline: [{ text: `Created by workflow ${run.name}`, by: req.user.name }] });
      created.push({ type: "Escalation", ref: id(e._id), label: e.esc_code });
    } else if (key === "service_credit") {
      const cr = await NvCreditRequest.create({ code: genCode("CR"), kind: "goodwill", amount: Number(b.amount) || 0, reason: b.notes || run.name, customerName: b.customer, requested_by: req.user._id });
      created.push({ type: "Credit request", ref: id(cr._id), label: cr.code });
    } else {
      const t = await NvTask.create({ task_code: genCode("TSK"), title: b.title || run.name, description: b.notes || "", assignee_id: req.user._id, assignedBy: req.user._id, source: "workflow", dueDate: b.dueDate ? new Date(b.dueDate) : dayEnd() });
      created.push({ type: "Task", ref: id(t._id), label: t.title });
    }
    run.status = "completed";
    run.result = { created };
    run.completedAt = new Date();
  } catch (e) {
    run.status = "failed";
    run.result = { error: e.message };
  }
  await run.save();
  ok(res, run);
}));
r.post("/runs/:id/cancel", wrap(async (req, res) => {
  assertId(req.params.id);
  const run = await NvWorkflowRun.findOneAndUpdate({ _id: req.params.id, initiatedBy: req.user._id, status: "review" }, { $set: { status: "cancelled" } }, { returnDocument: "after" });
  if (!run) throw new AppError(409, "Only a pending run can be cancelled");
  ok(res, run);
}));

// ======================= CREDITS (requested by supporters) =======================
const CREDIT_LIMITS = { goodwill: 100, service_recovery: 250, refund_exception: 500 };
r.post("/credits", wrap(async (req, res) => {
  if (!CREDIT_LIMITS[req.body.kind]) throw new AppError(400, "Unknown credit type");
  const amount = Number(req.body.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new AppError(400, "Amount must be positive");
  ok(res, await NvCreditRequest.create({ code: genCode("CR"), kind: req.body.kind, amount, reason: text(req.body.reason, "Reason", 1000), customerName: String(req.body.customerName || "").slice(0, 120), requested_by: req.user._id }));
}));

// ======================= TEAM LEAD (p98–p116) =======================
const memberStats = async (uids) => {
  const [cases, resolved, tasks, reviews] = await Promise.all([
    NvCase.find({ owner_id: { $in: uids }, status: { $nin: CLOSED } }).select("owner_id sla priority").lean(),
    NvCase.find({ owner_id: { $in: uids }, status: { $in: CLOSED }, updatedAt: { $gte: new Date(Date.now() - 90 * 86400000) } }).select("owner_id").lean(),
    NvTask.find({ assignee_id: { $in: uids }, status: { $in: TASK_OPEN } }).select("assignee_id").lean(),
    NvQualityReview.find({ agent_id: { $in: uids } }).select("agent_id total").lean(),
  ]);
  return (uid) => {
    const mine = cases.filter((c) => id(c.owner_id) === id(uid));
    const q = reviews.filter((x) => id(x.agent_id) === id(uid));
    const breached = mine.filter((c) => c.sla?.breached).length;
    return {
      activeCases: mine.length, resolved90: resolved.filter((c) => id(c.owner_id) === id(uid)).length,
      openTasks: tasks.filter((t) => id(t.assignee_id) === id(uid)).length,
      quality: q.length ? Math.round(q.reduce((n, x) => n + (x.total || 0), 0) / q.length) : 90,
      sla: mine.length ? Math.round(((mine.length - breached) / mine.length) * 100) : 100,
      capacity: Math.min(100, Math.round((mine.length / 6) * 100)),
    };
  };
};
r.get("/team/overview", wrap(async (req, res) => {
  lead(req);
  const stats = await memberStats(req.teamIds);
  const cases = await NvCase.find({ owner_id: { $in: req.teamIds }, status: { $nin: CLOSED } }).populate("owner_id", "name").sort({ updatedAt: -1 }).limit(12).lean();
  const resolvedMonth = await NvCase.countDocuments({ owner_id: { $in: req.teamIds }, status: { $in: CLOSED }, updatedAt: { $gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1) } });
  const all = req.teamIds.map(stats);
  ok(res, {
    stats: { members: req.teamMembers.length, active: req.teamMembers.filter((m) => m.status === "active").length, openCases: all.reduce((n, s) => n + s.activeCases, 0), resolvedMonth, teamSla: Math.round(all.reduce((n, s) => n + s.sla, 0) / Math.max(1, all.length)) },
    attention: cases.map((c) => ({ _id: c._id, title: c.subjectName || c.title, sub: c.title, status: c.status, owner: c.owner_id?.name, priority: c.priority, sla: c.sla?.resolutionDueAt })),
    capacity: { available: req.teamMembers.filter((m) => m.status === "active").length, atLimit: all.filter((s) => s.capacity >= 100).length },
  });
}));
r.get("/team/members", wrap(async (req, res) => {
  lead(req);
  const stats = await memberStats(req.teamMembers.map((m) => m.user_id));
  ok(res, req.teamMembers.map((m) => ({ ...m, ...stats(m.user_id), creditLimit: 250 })));
}));
r.get("/team/members/:id", wrap(async (req, res) => {
  lead(req);
  assertId(req.params.id);
  const m = req.teamMembers.find((x) => id(x.user_id) === req.params.id);
  if (!m) throw new AppError(404, "Not a direct report");
  const full = await NvTeamMember.findOne({ user_id: m.user_id }).select("name title employment member_code status").lean();
  const stats = (await memberStats([m.user_id]))(m.user_id);
  const [cases, portfolios, credits] = await Promise.all([
    NvCase.find({ owner_id: m.user_id }).select("case_code title subjectName status priority nextActionAt").sort({ updatedAt: -1 }).limit(20).lean(),
    NvPartnerPortfolio.find({ $or: [{ primary_id: m.user_id }, { secondary_id: m.user_id }], status: { $ne: "archived" } }).lean(),
    NvCreditRequest.find({ requested_by: m.user_id }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);
  ok(res, { ...m, ...full, ...stats, creditLimit: 250, cases, portfolios, credits });
}));
r.get("/team/queue-assignments", wrap(async (req, res) => {
  lead(req);
  const queues = await NvQueue.find({ members: req.user._id }).select("_id").lean();
  const [items, cases] = await Promise.all([
    NvQueueItem.find({ queue_id: { $in: queues.map((q) => q._id) }, status: { $in: OPEN_ITEM } }).populate("conversation_id", "customerName customerEmail channel subject").populate("owner_id", "name").lean(),
    NvCase.find({ owner_id: { $in: req.teamIds }, status: { $nin: CLOSED } }).populate("owner_id", "name").lean(),
  ]);
  ok(res, { items, cases, members: [{ user_id: req.user._id, name: req.user.name }, ...req.teamMembers] });
}));
r.post("/team/assign", wrap(async (req, res) => {
  lead(req);
  assertId(req.body.id);
  assertId(req.body.owner_id);
  if (!inTeam(req, req.body.owner_id)) throw new AppError(403, "Assign only within your team");
  const reason = text(req.body.reason || "Teamleader rebalance", "Reason", 300);
  if (req.body.kind === "case") {
    const c = await NvCase.findOne({ _id: req.body.id, owner_id: { $in: req.teamIds } });
    if (!c) throw new AppError(404, "Case not in your team");
    c.evidence.push({ label: `Reassigned by Teamleader: ${reason}`, kind: "assignment", ref: id(req.body.owner_id) });
    await moveEscalations(c._id, req.body.owner_id);
    c.owner_id = req.body.owner_id;
    await c.save();
    return ok(res, c);
  }
  const i = await NvQueueItem.findOne({ _id: req.body.id });
  if (!i) throw new AppError(404, "Queue item not found");
  i.owner_id = req.body.owner_id;
  i.status = "offered";
  i.history.push({ actor_id: req.user._id, at: new Date(), reason, owner_id: req.body.owner_id, status: "offered" });
  await i.save();
  ok(res, i);
}));
r.get("/team/portfolios", wrap(async (req, res) => {
  lead(req);
  const list = await NvPartnerPortfolio.find({ lead_id: req.user._id, status: { $ne: "archived" } }).populate("primary_id", "name").populate("secondary_id", "name").lean();
  ok(res, { items: list, stats: { customers: list.reduce((n, p) => n + p.customers, 0), bonus: list.reduce((n, p) => n + p.customers * p.bonusPerCustomer, 0), perSupporter: req.teamMembers.length ? Math.round((list.reduce((n, p) => n + p.customers, 0) / req.teamMembers.length) * 10) / 10 : 0, review: list.filter((p) => p.status !== "healthy").length } });
}));
r.get("/team/portfolios/:id", wrap(async (req, res) => {
  lead(req);
  assertId(req.params.id);
  const p = await NvPartnerPortfolio.findOne({ _id: req.params.id, lead_id: req.user._id }).populate("primary_id", "name").populate("secondary_id", "name").lean();
  if (!p) throw new AppError(404, "Portfolio not found");
  ok(res, p);
}));
r.post("/team/portfolios", wrap(async (req, res) => {
  lead(req);
  assertId(req.body.primary_id);
  if (!inTeam(req, req.body.primary_id)) throw new AppError(403, "Primary supporter must be in your team");
  if (req.body.secondary_id) { assertId(req.body.secondary_id); if (!inTeam(req, req.body.secondary_id)) throw new AppError(403, "Secondary supporter must be in your team"); }
  const customers = Math.max(0, Number(req.body.customers) || 0);
  const p = await NvPartnerPortfolio.create({
    name: text(req.body.name, "Portfolio name", 160), partnerName: String(req.body.partnerName || "").slice(0, 120), partnerRole: String(req.body.partnerRole || "Growth Partner").slice(0, 60),
    lead_id: req.user._id, primary_id: req.body.primary_id, secondary_id: req.body.secondary_id || undefined, customers, capacity: Math.max(customers, Number(req.body.capacity) || 35),
    bonusPerCustomer: Math.min(50, Math.max(0, Number(req.body.bonusPerCustomer) || 5)), status: customers / Math.max(1, Number(req.body.capacity) || 35) > 0.9 ? "near_capacity" : "healthy",
    history: [{ text: "Portfolio assigned", by: req.user.name }],
  });
  ok(res, p);
}));
r.get("/team/credits", wrap(async (req, res) => {
  lead(req);
  const others = req.teamIds.filter((x) => id(x) !== id(req.user._id));
  const list = await NvCreditRequest.find({ requested_by: { $in: others } }).populate("requested_by", "name").sort({ createdAt: -1 }).limit(100).lean();
  ok(res, { items: list, limits: CREDIT_LIMITS, stats: { members: others.length, approvedThisMonth: list.filter((c) => c.status === "approved" && c.decidedAt >= new Date(new Date().getFullYear(), new Date().getMonth(), 1)).reduce((n, c) => n + c.amount, 0), pending: list.filter((c) => c.status === "pending").length } });
}));
r.post("/team/credits/:id/decide", wrap(async (req, res) => {
  lead(req);
  assertId(req.params.id);
  const decision = req.body.decision;
  if (!["approved", "rejected"].includes(decision)) throw new AppError(400, "Decision must be approved or rejected");
  const others = req.teamIds.filter((x) => id(x) !== id(req.user._id));
  const c = await NvCreditRequest.findOne({ _id: req.params.id, requested_by: { $in: others }, status: "pending" });
  if (!c) throw new AppError(409, "Credit request is not pending for your team");
  // Above the delegated limit Finance decides (spec 30).
  c.status = decision === "approved" && c.amount > CREDIT_LIMITS[c.kind] ? "needs_finance" : decision;
  c.decided_by = req.user._id;
  c.decidedAt = new Date();
  c.note = String(req.body.note || "").slice(0, 500);
  await c.save();
  await logAudit(req, { action: `Support credit ${c.status}`, category: "finance", entityType: "NvCreditRequest", entityId: c._id, meta: { amount: c.amount, kind: c.kind } });
  ok(res, c);
}));
r.get("/team/performance", wrap(async (req, res) => {
  lead(req);
  const stats = await memberStats(req.teamMembers.map((m) => m.user_id));
  const people = req.teamMembers.map((m) => ({ name: m.name, ...stats(m.user_id) }));
  ok(res, {
    stats: { quality: Math.round(people.reduce((n, p) => n + p.quality, 0) / Math.max(1, people.length)), resolved: people.reduce((n, p) => n + p.resolved90, 0), target: 94, capacity: Math.round(people.reduce((n, p) => n + p.capacity, 0) / Math.max(1, people.length)) },
    trend: Array.from({ length: 12 }, (_, i) => ({ actual: 78 + i * 1.3, target: 80 + i })),
    people,
  });
}));
r.post("/team/coaching", wrap(async (req, res) => {
  lead(req);
  assertId(req.body.member_id);
  if (!inTeam(req, req.body.member_id)) throw new AppError(403, "Coaching only for your direct team");
  const t = await NvTask.create({ task_code: genCode("TSK"), title: text(req.body.title || "Coaching follow-up", "Title", 200), description: String(req.body.note || "").slice(0, 2000), assignee_id: req.body.member_id, assignedBy: req.user._id, labels: ["coaching"], dueDate: req.body.dueDate ? new Date(req.body.dueDate) : new Date(Date.now() + 7 * 86400000) });
  ok(res, t);
}));
r.get("/team/preferences", wrap(async (req, res) => {
  lead(req);
  ok(res, (await NvSalesPreferences.findOne({ user_id: req.user._id }).lean())?.preferences?.team || {});
}));
r.put("/team/preferences", wrap(async (req, res) => {
  lead(req);
  const allowed = ["slaBreach", "queueCapacity", "unassignedCases", "caseEscalation", "shiftCoverage", "coachingSummary", "approvalDeputy", "creditAlerts", "deputy", "summaries", "digest"];
  const b = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => allowed.includes(k)).map(([k, v]) => [k, typeof v === "object" ? v : String(v).slice(0, 60)]));
  const p = await NvSalesPreferences.findOneAndUpdate({ user_id: req.user._id }, { $set: Object.fromEntries(Object.entries(b).map(([k, v]) => [`preferences.team.${k}`, v])) }, { upsert: true, returnDocument: "after" });
  ok(res, p.preferences.team);
}));

export default r;
