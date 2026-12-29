// Supporter + Support Team Lead experience API (supporter-dashboard).
// Spec: business-logic/NOVYA_04_Supporter_Support_Team_Lead_Workspace_Settings_and_NOVYA_Go_v1.0.pdf
// Mounted at /api/v1/support-experience (protect is applied by the main router).
import express from "express";
import { NvCase, NvConversation, NvInvestigation, NvAction } from "../model/novyaKora.model.js";
import { NvPersonalMemory } from "../model/salesExperience.model.js";
import { genCode, assertId, logAudit } from "../utils/novyaHelpers.js";
import { askKora } from "../utils/novyaKoraAI.js";
import { pick, text } from "../utils/salesExperience.js";
import AppError from "../errors/AppError.js";
import { NvQueue, NvSupportConversation, NvArticle, NvContentGap } from "../model/novyaSupport.model.js";
import { NvQueueItem } from "../model/novyaQueueItem.model.js";
import { NvTask } from "../model/novyaOps.model.js";
import { NvCalendarEvent } from "../model/novyaCalendar.model.js";
import catchAsync from "../utils/catchAsync.js";
import supportOperations from "./supportOperations.js";
import { requireStaffSlug, buildStaffExperienceCore, teamOnly } from "./staffExperienceCore.js";

export const SUPPORT_SLUGS = ["supporter", "support_lead"];

const r = express.Router();

r.use(requireStaffSlug({
  slugs: SUPPORT_SLUGS,
  leadSlugs: ["support_lead"],
  readPerm: "support.read",
  writePerm: "support.write",
  teamPerm: "support.team",
  label: "Support",
}));

r.use(buildStaffExperienceCore({
  label: "Support",
  koraSystem:
    "You are Kora, the NOVYA Support assistant. Only use the authorized context provided. " +
    "Always separate verified evidence, inference, confidence, missing sources and recommended next step. " +
    "Never claim to send, execute, approve or change a record; every change needs an explicit preview and user action. " +
    "Never reveal passwords, tokens, recovery codes or raw payment data. Never expose one customer's data to another. " +
    "Customer data you see is never stored as personal memory.",
  chatContext: async (req) => {
    const [cases, queues] = await Promise.all([
      NvCase.find({ owner_id: req.user._id, status: { $nin: ["closed"] } })
        .select("case_code title status priority subjectName waitingReason sla nextActionAt")
        .sort({ updatedAt: -1 })
        .limit(20)
        .lean(),
      NvQueue.find({ members: req.user._id, active: true }).select("_id name").lean(),
    ]);
    const waiting = queues.length
      ? await NvQueueItem.countDocuments({ queue_id: { $in: queues.map((q) => q._id) }, status: "waiting" })
      : 0;
    return { assignedCases: cases, queues: queues.map((q) => q.name), waitingQueueItems: waiting };
  },
}));

const wrap = (fn) => catchAsync(fn);
const ok = (res, data, meta) => res.json({ success: true, data, ...(meta ? { meta } : {}) });
const OPEN_ITEM = ["waiting", "offered", "accepted", "active", "transferred"];
const CLOSED_CASE = ["resolved", "closed"];
const PRIORITY_RANK = { urgent: 0, high: 1, medium: 2, low: 3 };
const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const endOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; };
const minutesAgo = (d) => (d ? Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000)) : null);
const escapeRx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Queues the caller is a member of. */
const myQueues = (req) => NvQueue.find({ members: req.user._id, active: true }).select("name slug sla").lean();

// ---------- Overview (design p01) ----------
r.get("/overview", wrap(async (req, res) => {
  const now = new Date();
  const soon = new Date(now.getTime() + 30 * 60000);
  const queues = await myQueues(req);
  const queueIds = queues.map((q) => q._id);
  const [items, cases, tasks, events] = await Promise.all([
    NvQueueItem.find({ queue_id: { $in: queueIds }, status: { $in: OPEN_ITEM }, $or: [{ owner_id: null }, { owner_id: req.user._id }, { status: "waiting" }] })
      .populate("conversation_id", "subject customerName priority channel status")
      .lean(),
    NvCase.find({ owner_id: req.user._id, status: { $nin: CLOSED_CASE } })
      .select("case_code title subjectName priority status waitingReason sla createdAt updatedAt")
      .lean(),
    NvTask.find({ assignee_id: req.user._id, status: { $in: ["todo", "in_progress", "blocked"] }, dueDate: { $lte: endOfDay(now) } })
      .select("title dueDate priority status source")
      .sort({ dueDate: 1 })
      .limit(10)
      .lean(),
    NvCalendarEvent.find({ cancelledAt: null, $or: [{ owner_id: req.user._id }, { attendees: req.user._id }], startsAt: { $gte: startOfDay(now), $lte: endOfDay(now) } })
      .select("title startsAt endsAt kind location")
      .sort({ startsAt: 1 })
      .lean(),
  ]);

  const atRisk = (due) => due && new Date(due) <= soon;
  const slaRiskItems = items.filter((i) => atRisk(i.slaDueAt));
  const slaRiskCases = cases.filter((c) => c.sla?.breached || atRisk(c.sla?.resolutionDueAt));
  const tracked = [...items.map((i) => i.slaDueAt), ...cases.map((c) => c.sla?.resolutionDueAt)].filter(Boolean);
  const breached = tracked.filter((d) => new Date(d) < now).length + cases.filter((c) => c.sla?.breached).length;
  const withinSla = tracked.length ? Math.max(0, Math.round(((tracked.length - breached) / tracked.length) * 100)) : 100;

  const queueStats = queues.map((q) => {
    const qi = items.filter((i) => String(i.queue_id) === String(q._id));
    const risk = qi.filter((i) => atRisk(i.slaDueAt)).length;
    return { _id: q._id, name: q.name, open: qi.length, slaRisk: risk };
  });

  // "Today" = tasks due today + today's events, ordered by time, top priorities first.
  const today = [
    ...tasks.map((t) => ({ _id: t._id, kind: "task", title: t.title, subtitle: `${t.source === "kora" ? "Kora" : "Task"} · ${t.priority}`, at: t.dueDate, priority: t.priority, href: `/tasks/${t._id}` })),
    ...events.map((e) => ({ _id: e._id, kind: "event", title: e.title, subtitle: `Calendar · ${Math.round((new Date(e.endsAt) - new Date(e.startsAt)) / 60000)} minutes`, at: e.startsAt, priority: "medium", href: "/calendar" })),
  ].sort((a, b) => new Date(a.at) - new Date(b.at));

  const priorityCases = [...cases]
    .sort((a, b) => (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) || new Date(a.sla?.resolutionDueAt || 8.64e15) - new Date(b.sla?.resolutionDueAt || 8.64e15))
    .slice(0, 6)
    .map((c) => ({
      _id: c._id, code: c.case_code, title: c.title, subject: c.subjectName, priority: c.priority, status: c.status,
      waitingReason: c.waitingReason, slaRisk: Boolean(c.sla?.breached || atRisk(c.sla?.resolutionDueAt)),
      ageMinutes: minutesAgo(c.createdAt), slaDueAt: c.sla?.resolutionDueAt || null,
    }));

  ok(res, {
    refreshedAt: now,
    scope: { role: req.staff.role_id.slug, title: req.staff.title || "", queues: queues.map((q) => q.name) },
    pulse: {
      open: items.length + cases.length,
      slaRisks: slaRiskItems.length + slaRiskCases.length,
      inProgress: items.filter((i) => i.status === "active").length + cases.filter((c) => c.status === "in_progress").length,
      withinSla,
    },
    myQueue: {
      total: items.length,
      new: items.filter((i) => !i.owner_id).length,
      assigned: items.filter((i) => String(i.owner_id) === String(req.user._id) && ["accepted", "offered"].includes(i.status)).length,
      inProgress: items.filter((i) => i.status === "active").length,
      waiting: cases.filter((c) => c.status === "waiting").length,
      escalated: items.filter((i) => i.status === "transferred").length,
    },
    today,
    priorityCases,
    queues: queueStats,
    sla: { current: withinSla, target: 95 },
  });
}));

// ---------- Global search (header) ----------
r.get("/search", wrap(async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 80);
  if (q.length < 2) return ok(res, []);
  const rx = new RegExp(escapeRx(q), "i");
  const scopeIds = req.isLead ? req.teamIds : [req.user._id];
  const queueIds = (await myQueues(req)).map((x) => x._id);
  const [cases, convs, tasks, chats] = await Promise.all([
    NvCase.find({ owner_id: { $in: scopeIds }, $or: [{ title: rx }, { subjectName: rx }, { case_code: rx }] }).select("title subjectName case_code status").limit(8).lean(),
    NvSupportConversation.find({ queue_id: { $in: queueIds }, $or: [{ subject: rx }, { customerName: rx }] }).select("subject customerName channel").limit(8).lean(),
    NvTask.find({ assignee_id: req.user._id, title: rx }).select("title status").limit(8).lean(),
    NvConversation.find({ owner_id: req.user._id, kind: "chat", title: rx }).select("title").limit(5).lean(),
  ]);
  const queueItems = convs.length
    ? await NvQueueItem.find({ conversation_id: { $in: convs.map((c) => c._id) } }).select("conversation_id").lean()
    : [];
  ok(res, [
    ...cases.map((c) => ({ _id: c._id, kind: "Case", title: `${c.title} · ${c.subjectName || ""}`.trim(), subtitle: `${c.case_code} · ${c.status}`, href: `/workspace/support/cases/${c._id}` })),
    ...convs.map((c) => {
      const item = queueItems.find((i) => String(i.conversation_id) === String(c._id));
      return { _id: c._id, kind: "Queue", title: `${c.customerName} · ${c.subject}`, subtitle: c.channel, href: item ? `/queue/${item._id}` : "/queue" };
    }),
    ...tasks.map((t) => ({ _id: t._id, kind: "Task", title: t.title, subtitle: t.status, href: `/tasks/${t._id}` })),
    ...chats.map((c) => ({ _id: c._id, kind: "Chat", title: c.title, href: `/assistant/c/${c._id}` })),
  ]);
}));

// =====================================================================
// Assistant: Investigations, Actions, History, Brain summary (design p02–p20)
// =====================================================================
const startOfMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); };
const INV_STATUS = ["active", "watching", "completed", "archived"];
const invScope = (req) => ({ $or: [{ owner_id: req.user._id }, { watchers: req.user._id }] });

async function ownInvestigation(req, write = false) {
  assertId(req.params.id);
  const inv = await NvInvestigation.findOne({ _id: req.params.id, ...(write ? { owner_id: req.user._id } : invScope(req)) });
  if (!inv) throw new AppError(404, "Investigation not found");
  return inv;
}

r.get("/investigations", wrap(async (req, res) => {
  const filter = { ...invScope(req) };
  if (req.query.status === "active") filter.status = "active";
  else if (req.query.status === "review") filter.status = "watching";
  else if (req.query.status === "completed") filter.status = "completed";
  else filter.status = { $ne: "archived" };
  if (req.query.q) filter.title = new RegExp(escapeRx(String(req.query.q).slice(0, 80)), "i");
  const [list, active, review, completed] = await Promise.all([
    NvInvestigation.find(filter).populate("owner_id", "name").sort({ updatedAt: -1 }).limit(100).lean(),
    NvInvestigation.countDocuments({ ...invScope(req), status: "active" }),
    NvInvestigation.countDocuments({ ...invScope(req), status: "watching" }),
    NvInvestigation.countDocuments({ ...invScope(req), status: "completed", updatedAt: { $gte: startOfMonth() } }),
  ]);
  // Suggested investigations: recurring open-case patterns in the caller's scope (spec 36: patterns, not fixes).
  const scopeIds = req.isLead ? req.teamIds : [req.user._id];
  const patterns = await NvCase.aggregate([
    { $match: { owner_id: { $in: scopeIds }, status: { $nin: CLOSED_CASE } } },
    { $group: { _id: "$title", count: { $sum: 1 }, orgs: { $addToSet: "$subjectName" }, top: { $min: "$priority" } } },
    { $sort: { count: -1 } },
    { $limit: 4 },
  ]);
  ok(res, {
    stats: { active, review, completedThisMonth: completed },
    items: list,
    suggestions: patterns.map((p) => ({
      title: p.count > 1 ? `Repeated ${String(p._id).toLowerCase()}` : p._id,
      detail: p.orgs.filter(Boolean).length > 1 ? `${p.orgs.filter(Boolean).length} organizations affected` : `${p.count} related case${p.count > 1 ? "s" : ""}`,
      level: p.count > 2 ? "High" : p.count > 1 ? "Review" : "Watch",
      subject: p.orgs.filter(Boolean)[0] || "",
    })),
  });
}));

r.post("/investigations", wrap(async (req, res) => {
  const title = text(req.body.title, "Investigation title", 200);
  let linkedCase = null;
  if (req.body.case_id) {
    assertId(req.body.case_id);
    linkedCase = await NvCase.findOne({ _id: req.body.case_id, owner_id: { $in: req.isLead ? req.teamIds : [req.user._id] } }).lean();
    if (!linkedCase) throw new AppError(404, "Linked case not found in your scope");
  }
  let conversation = null;
  if (req.body.conversation_id) {
    assertId(req.body.conversation_id);
    conversation = await NvConversation.findOne({ _id: req.body.conversation_id, owner_id: req.user._id });
    if (!conversation) throw new AppError(404, "Conversation not found");
  }
  const inv = await NvInvestigation.create({
    inv_code: genCode("INV"),
    title,
    subjectType: "support",
    subjectName: String(req.body.subjectName || linkedCase?.subjectName || "").slice(0, 200),
    summary: String(req.body.summary || "").slice(0, 4000),
    status: "active",
    case_id: linkedCase?._id,
    conversation_id: conversation?._id,
    owner_id: req.user._id,
    timeline: [{ text: conversation ? "Created from Kora chat after confirmation" : "Investigation created", by: req.user.name }],
    sourcesTotal: 8,
  });
  if (conversation) {
    conversation.investigation_id = inv._id;
    await conversation.save();
  }
  if (linkedCase) await NvCase.updateOne({ _id: linkedCase._id }, { $set: { investigation_id: inv._id } });
  ok(res, inv);
}));

r.get("/investigations/:id", wrap(async (req, res) => {
  const inv = await ownInvestigation(req);
  const [conversation, linkedCase] = await Promise.all([
    inv.conversation_id ? NvConversation.findOne({ _id: inv.conversation_id, owner_id: inv.owner_id }).lean() : null,
    inv.case_id ? NvCase.findById(inv.case_id).select("case_code title subjectName status priority sla summary").lean() : null,
  ]);
  ok(res, { ...inv.toObject(), conversation, case: linkedCase });
}));

r.patch("/investigations/:id", wrap(async (req, res) => {
  const inv = await ownInvestigation(req, true);
  const b = pick(req.body, ["title", "summary", "status", "recommendedSteps"]);
  if (b.status && !INV_STATUS.includes(b.status)) throw new AppError(400, "Invalid investigation status");
  if (b.status === "completed" && !String(b.summary || inv.summary || "").trim())
    throw new AppError(400, "A finding summary is required before completing an investigation");
  if (b.status && b.status !== inv.status) inv.timeline.push({ text: `Status changed to ${b.status}`, by: req.user.name });
  inv.set(b);
  await inv.save();
  if (b.status === "completed" && inv.case_id)
    await NvCase.updateOne({ _id: inv.case_id }, { $push: { evidence: { label: `Investigation ${inv.inv_code}: ${String(inv.summary).slice(0, 160)}`, ref: String(inv._id), kind: "investigation" } } });
  ok(res, inv);
}));

r.post("/investigations/:id/messages", wrap(async (req, res) => {
  const inv = await ownInvestigation(req, true);
  const prompt = text(req.body.message, "Message", 4000);
  let conv = inv.conversation_id ? await NvConversation.findOne({ _id: inv.conversation_id, owner_id: req.user._id }) : null;
  if (!conv) {
    conv = new NvConversation({ conv_code: genCode("CNV"), owner_id: req.user._id, title: inv.title, kind: "investigation", investigation_id: inv._id });
    inv.conversation_id = conv._id;
  }
  const linkedCase = inv.case_id ? await NvCase.findById(inv.case_id).select("case_code title subjectName status priority sla summary waitingReason").lean() : null;
  const result = await askKora({
    system:
      "You are Kora working inside a NOVYA Support Investigation. Use only the provided authorized context. " +
      "Structure every answer as: Evidence, Inference, Confidence, Missing sources, Recommended next step. " +
      "Never claim that anything was changed; a finding is evidence, not a fix.",
    prompt,
    history: conv.messages.slice(-12),
    context: JSON.stringify({ investigation: { title: inv.title, subject: inv.subjectName, summary: inv.summary, findings: inv.findings }, case: linkedCase }),
  });
  if (!result.ok) throw new AppError(503, result.text);
  conv.messages.push({ role: "user", content: prompt }, { role: "kora", content: result.text });
  conv.lastMessageAt = new Date();
  inv.timeline.push({ text: "Kora analysis added", by: "Kora" });
  await conv.save();
  await inv.save();
  ok(res, { investigation: inv, conversation: conv });
}));

// Chat → Investigation handoff (p13): only on explicit confirmation by the caller.
r.post("/conversations/:id/investigate", wrap(async (req, res) => {
  assertId(req.params.id);
  const conv = await NvConversation.findOne({ _id: req.params.id, owner_id: req.user._id, kind: "chat" });
  if (!conv) throw new AppError(404, "Conversation not found");
  if (conv.investigation_id) return ok(res, await NvInvestigation.findById(conv.investigation_id));
  const inv = await NvInvestigation.create({
    inv_code: genCode("INV"),
    title: String(req.body.title || conv.title).slice(0, 200),
    subjectType: "support",
    subjectName: String(req.body.subjectName || "").slice(0, 200),
    summary: "",
    status: "active",
    conversation_id: conv._id,
    owner_id: req.user._id,
    timeline: [{ text: "Moved from Kora chat to Investigation after confirmation", by: req.user.name }],
    sourcesTotal: 8,
  });
  conv.investigation_id = inv._id;
  conv.status = "working";
  await conv.save();
  ok(res, inv);
}));

// ---------- Actions (p05/p06/p14) ----------
const ACTION_STATES = ["draft", "pending_approval", "approved", "executed", "rejected", "failed", "reverted"];
r.get("/actions", wrap(async (req, res) => {
  const mine = { requested_by_id: req.user._id };
  const filter = { ...mine };
  const map = { approval: "pending_approval", running: "approved", completed: "executed" };
  if (map[req.query.status]) filter.status = map[req.query.status];
  if (req.query.q) filter.title = new RegExp(escapeRx(String(req.query.q).slice(0, 80)), "i");
  const today = startOfDay();
  const teamOthers = req.isLead ? req.teamIds.filter((x) => String(x) !== String(req.user._id)) : [];
  const [items, needsReview, scheduled, running, completedToday, queue] = await Promise.all([
    NvAction.find(filter).sort({ updatedAt: -1 }).limit(100).lean(),
    NvAction.countDocuments({ ...mine, status: "pending_approval" }),
    NvAction.countDocuments({ ...mine, status: "approved", "executor.params.scheduledFor": { $gt: new Date() } }),
    NvAction.countDocuments({ ...mine, status: "approved" }),
    NvAction.countDocuments({ ...mine, status: "executed", executedAt: { $gte: today } }),
    // Approval queue: a Team Lead decides on direct reports' requests; never their own (no self-approval).
    req.isLead
      ? NvAction.find({ requested_by_id: { $in: teamOthers }, status: "pending_approval" }).populate("requested_by_id", "name").sort({ createdAt: 1 }).limit(20).lean()
      : NvAction.find({ ...mine, status: "pending_approval" }).sort({ createdAt: 1 }).limit(20).lean(),
  ]);
  ok(res, { stats: { needsReview, scheduled, running, completedToday }, items, approvalQueue: queue, canApprove: req.isLead });
}));

r.post("/actions", wrap(async (req, res) => {
  const title = text(req.body.title, "Action title", 200);
  const needsApproval = req.body.executionLevel !== "auto";
  const a = await NvAction.create({
    action_code: genCode("ACT"),
    title,
    description: String(req.body.description || "").slice(0, 2000),
    subjectType: "support",
    subjectName: String(req.body.subjectName || "").slice(0, 200),
    steps: Array.isArray(req.body.steps) ? req.body.steps.slice(0, 12).map((s) => String(s).slice(0, 300)) : [],
    impact: { summary: String(req.body.impact || "").slice(0, 1000) },
    executionLevel: needsApproval ? "approval_required" : "auto",
    status: "pending_approval",
    requestedBy: req.body.fromKora ? "kora" : "user",
    requested_by_id: req.user._id,
    conversation_id: req.body.conversation_id || undefined,
    investigation_id: req.body.investigation_id || undefined,
  });
  ok(res, a);
}));

async function decide(req, res, decision) {
  teamOnly(req, "Support Team Lead");
  assertId(req.params.id);
  const teamOthers = req.teamIds.filter((x) => String(x) !== String(req.user._id));
  const a = await NvAction.findOneAndUpdate(
    { _id: req.params.id, status: "pending_approval", requested_by_id: { $in: teamOthers } },
    { $set: { status: decision, result: { decidedBy: req.user._id, decidedAt: new Date(), note: String(req.body.note || "").slice(0, 500) } } },
    { returnDocument: "after" },
  );
  if (!a) throw new AppError(409, "Action is not pending for your team or was already decided");
  await logAudit(req, { action: `Support action ${decision}`, category: "access", entityType: "NvAction", entityId: a._id, entityName: a.title });
  ok(res, a);
}
r.post("/actions/:id/approve", wrap((req, res) => decide(req, res, "approved")));
r.post("/actions/:id/reject", wrap((req, res) => decide(req, res, "rejected")));
r.post("/actions/:id/cancel", wrap(async (req, res) => {
  assertId(req.params.id);
  const a = await NvAction.findOneAndUpdate(
    { _id: req.params.id, requested_by_id: req.user._id, status: { $in: ["draft", "pending_approval"] } },
    { $set: { status: "rejected", result: { cancelledBy: req.user._id, cancelledAt: new Date() } } },
    { returnDocument: "after" },
  );
  if (!a) throw new AppError(409, "Only a pending action can be cancelled");
  ok(res, a);
}));

// ---------- History (p20) ----------
r.get("/history", wrap(async (req, res) => {
  const me = req.user._id;
  const [convs, invs, acts, mem] = await Promise.all([
    NvConversation.find({ owner_id: me }).select("title kind folder_id createdAt updatedAt").sort({ updatedAt: -1 }).limit(60).lean(),
    NvInvestigation.find({ owner_id: me }).select("title status inv_code createdAt updatedAt").sort({ updatedAt: -1 }).limit(60).lean(),
    NvAction.find({ requested_by_id: me }).select("title status action_code createdAt updatedAt").sort({ updatedAt: -1 }).limit(60).lean(),
    NvPersonalMemory.find({ owner_id: me }).select("title category status updatedAt").sort({ updatedAt: -1 }).limit(60).lean(),
  ]);
  const events = [
    ...convs.map((c) => ({ _id: c._id, type: "chat", title: c.kind === "investigation" ? "Investigation chat updated" : "Conversation created", subject: c.title, meta: c.folder_id ? "Private folder" : "Kora chat", at: c.updatedAt, href: `/assistant/c/${c._id}` })),
    ...invs.map((i) => ({ _id: i._id, type: i.status === "completed" ? "result" : "review", title: i.status === "completed" ? "Support result saved" : "Investigation started", subject: i.title, meta: i.inv_code, at: i.updatedAt, href: `/assistant/investigations/${i._id}` })),
    ...acts.map((a) => ({ _id: a._id, type: "action", title: a.status === "pending_approval" ? "Approval requested" : `Action ${a.status.replace("_", " ")}`, subject: a.title, meta: a.action_code, at: a.updatedAt, href: "/assistant/actions" })),
    ...mem.map((m) => ({ _id: m._id, type: "brain", title: "Personal Brain updated", subject: m.title, meta: m.category, at: m.updatedAt, href: "/assistant/brain/knowledge" })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at));
  const today = startOfDay();
  const count = (t) => events.filter((e) => e.type === t).length;
  ok(res, {
    stats: { eventsToday: events.filter((e) => new Date(e.at) >= today).length, conversations: count("chat"), reviews: count("review"), actions: count("action") },
    byType: { conversations: count("chat"), reviews: count("review"), results: count("result"), actions: count("action"), brain: count("brain") },
    highImpact: acts.filter((a) => ["pending_approval", "approved", "rejected"].includes(a.status)).slice(0, 3).map((a) => ({ title: a.title, status: a.status, at: a.updatedAt })),
    events,
    retentionDays: 365,
  });
}));

// ---------- Brain summary (p15/p16) ----------
const BRAIN_GROUPS = [
  ["Role & Responsibilities", "Assigned queues, partner portfolios, ownership and escalation boundaries."],
  ["Goals & Priorities", "Current SLA goals, quality focus and agreed development priorities."],
  ["Working Style", "Preferred communication, follow-up rhythm, shifts and handover habits."],
  ["Skills & Development", "Product knowledge, coaching focus, strengths and learning goals."],
  ["Relationships", "Assigned salespartners, teammates, teamleaders and recurring contacts."],
  ["Support Routines", "Personal case routines, callbacks, documentation and handover patterns."],
  ["Product Knowledge", "NOVYA products, common customer questions and diagnostic knowledge."],
  ["Escalation & Compliance", "Personal escalation boundaries, data protection and approval rules."],
];
r.get("/brain/summary", wrap(async (req, res) => {
  const mem = await NvPersonalMemory.find({ owner_id: req.user._id, status: { $ne: "removed" } }).select("title category source status updatedAt").sort({ updatedAt: -1 }).lean();
  const groups = BRAIN_GROUPS.map(([name, description]) => {
    const items = mem.filter((m) => m.category === name);
    return { name, description, count: items.length, updatedAt: items[0]?.updatedAt || null, coverage: Math.min(100, items.length * 20) };
  });
  const other = mem.filter((m) => !BRAIN_GROUPS.some(([n]) => n === m.category));
  ok(res, {
    total: mem.length,
    sources: new Set(mem.map((m) => m.source).filter(Boolean)).size,
    groups,
    otherCount: other.length,
    suggestions: mem.filter((m) => m.status === "proposed").length,
    conflicts: 0,
    recent: mem.slice(0, 3).map((m) => ({ _id: m._id, title: m.title, category: m.category, updatedAt: m.updatedAt })),
    files: mem.filter((m) => m.source && /\.(pdf|docx?|txt|md)$/i.test(m.source)).slice(0, 5).map((m) => ({ _id: m._id, name: m.source, updatedAt: m.updatedAt })),
  });
}));

// =====================================================================
// Learn · Help Center (design p30–p33, spec 47). Supporters prepare drafts and
// triage gaps; publishing stays with editorial owners (no publish endpoint here).
// =====================================================================
const PUBLIC_AUDIENCE = { $in: ["organizations", "customers"] };
const HELP_TOPICS = ["Getting Started", "Dashboard", "Kora Assistant", "Live View", "Calendar & Tasks", "Inbox & Channels", "Website & Marketing", "Team & Access", "Billing & Plans", "API & Integrations"];

r.get("/help/overview", wrap(async (_req, res) => {
  const counts = await NvArticle.aggregate([{ $match: { audience: PUBLIC_AUDIENCE, status: "published" } }, { $group: { _id: "$category", n: { $sum: 1 } } }]);
  const popular = await NvArticle.find({ audience: PUBLIC_AUDIENCE, status: "published" }).select("title summary category views").sort({ views: -1 }).limit(3).lean();
  ok(res, { topics: HELP_TOPICS.map((t) => ({ name: t, count: counts.find((c) => c._id === t)?.n || 0 })), popular });
}));

r.get("/help/articles", wrap(async (req, res) => {
  const filter = { audience: PUBLIC_AUDIENCE };
  if (["draft", "in_review", "published", "archived"].includes(req.query.status)) filter.status = req.query.status;
  if (req.query.q) filter.title = new RegExp(escapeRx(String(req.query.q).slice(0, 80)), "i");
  const [items, published, drafts, review, gaps] = await Promise.all([
    NvArticle.find(filter).select("title summary category status version updatedAt author_id views helpfulYes helpfulNo aiDrafted").populate("author_id", "name").sort({ updatedAt: -1 }).limit(200).lean(),
    NvArticle.countDocuments({ audience: PUBLIC_AUDIENCE, status: "published" }),
    NvArticle.countDocuments({ audience: PUBLIC_AUDIENCE, status: "draft" }),
    NvArticle.countDocuments({ audience: PUBLIC_AUDIENCE, status: "in_review" }),
    NvContentGap.countDocuments({ status: { $in: ["open", "drafting"] } }),
  ]);
  ok(res, { stats: { published, drafts, review, gaps }, items });
}));

r.get("/help/articles/:id", wrap(async (req, res) => {
  assertId(req.params.id);
  const a = await NvArticle.findOne({ _id: req.params.id, audience: PUBLIC_AUDIENCE }).populate("author_id", "name").lean();
  if (!a) throw new AppError(404, "Help Center article not found");
  ok(res, a);
}));

// Redaction guard (spec 47): no emails, phone numbers or tokens in customer-facing content.
function assertRedacted(b) {
  if (/[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d\s-]{8,}\d|\b(?:sk|pk|tok)_[A-Za-z0-9]{8,}/.test(`${b.title || ""} ${b.body || ""} ${b.summary || ""}`.replace(/\d{4}-\d{2}-\d{2}/g, "")))
    throw new AppError(400, "Remove customer names, emails, phone numbers or tokens before saving help content");
}
r.post("/help/articles", wrap(async (req, res) => {
  assertRedacted(req.body);
  const a = await NvArticle.create({
    title: text(req.body.title, "Article title", 200),
    category: HELP_TOPICS.includes(req.body.category) ? req.body.category : "Getting Started",
    summary: String(req.body.summary || "").slice(0, 500),
    body: String(req.body.body || "").slice(0, 50000),
    status: "draft",
    audience: "organizations",
    author_id: req.user._id,
    versions: [{ version: 1, title: req.body.title, body: String(req.body.body || ""), by: req.user._id }],
  });
  if (req.body.gap_id) {
    assertId(req.body.gap_id);
    await NvContentGap.updateOne({ _id: req.body.gap_id }, { $set: { status: "drafting", triage: "draft_linked", article_id: a._id } });
  }
  ok(res, a);
}));

r.patch("/help/articles/:id", wrap(async (req, res) => {
  assertId(req.params.id);
  const a = await NvArticle.findOne({ _id: req.params.id, audience: PUBLIC_AUDIENCE, status: { $in: ["draft", "in_review"] } });
  if (!a) throw new AppError(409, "Only drafts and articles in review can be edited here");
  const b = pick(req.body, ["title", "summary", "body", "category"]);
  if (b.title !== undefined) b.title = text(b.title, "Article title", 200);
  if (b.category && !HELP_TOPICS.includes(b.category)) delete b.category;
  if (b.body !== undefined) b.body = String(b.body).slice(0, 50000);
  assertRedacted(b);
  a.set(b);
  a.version += 1;
  a.versions.push({ version: a.version, title: a.title, body: a.body, by: req.user._id });
  await a.save();
  ok(res, a);
}));

r.post("/help/articles/:id/submit", wrap(async (req, res) => {
  assertId(req.params.id);
  const a = await NvArticle.findOneAndUpdate({ _id: req.params.id, audience: PUBLIC_AUDIENCE, status: "draft" }, { $set: { status: "in_review" } }, { returnDocument: "after" });
  if (!a) throw new AppError(409, "Only drafts can be submitted for review");
  ok(res, a);
}));

r.get("/help/gaps", wrap(async (_req, res) => {
  const [items, feedback] = await Promise.all([
    NvContentGap.find({ status: { $ne: "ignored" } }).sort({ count: -1, lastSeenAt: -1 }).limit(100).lean(),
    NvArticle.aggregate([{ $match: { audience: PUBLIC_AUDIENCE } }, { $group: { _id: null, yes: { $sum: "$helpfulYes" }, no: { $sum: "$helpfulNo" } } }]),
  ]);
  const f = feedback[0] || { yes: 0, no: 0 };
  const total = f.yes + f.no;
  ok(res, {
    stats: {
      searchGaps: items.filter((g) => g.source === "search").length,
      negativeFeedback: f.no,
      missingCoverage: items.filter((g) => g.status === "open" && !g.article_id).length,
      suggestedUpdates: items.filter((g) => g.triage === "planned" || g.triage === "draft_linked").length,
      helpfulRate: total ? Math.round((f.yes / total) * 100) : null,
      responses: total,
      supportLinked: items.filter((g) => g.source === "support_agent" || g.source === "support_chat").length,
    },
    items,
  });
}));

r.patch("/help/gaps/:id", wrap(async (req, res) => {
  assertId(req.params.id);
  const triage = req.body.triage;
  if (!["triaged", "planned", "rejected", "resolved"].includes(triage)) throw new AppError(400, "Invalid triage state");
  if (triage === "rejected" && !String(req.body.reason || "").trim()) throw new AppError(400, "A reason is required to reject a gap");
  const g = await NvContentGap.findByIdAndUpdate(
    req.params.id,
    { $set: { triage, reason: String(req.body.reason || "").slice(0, 500), status: triage === "rejected" ? "ignored" : triage === "resolved" ? "covered" : "open" } },
    { returnDocument: "after" },
  );
  if (!g) throw new AppError(404, "Gap not found");
  ok(res, g);
}));

// Domain operations (Tasks, Queue, Cases, Users, Escalations, Diagnostics, Quality, Workflows, Team Lead)
r.use(supportOperations);

export default r;
