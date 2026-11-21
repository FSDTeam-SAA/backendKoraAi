import { escaped } from '../utils/salesExperience.js';
import express from 'express';
import {NvCase,NvConversation,NvInvestigation,NvAction} from '../model/novyaKora.model.js';
import {NvPersonalMemory} from '../model/salesExperience.model.js';
import {NvArticle,NvContentGap} from '../model/novyaSupport.model.js';
import {genCode,assertId,logAudit} from '../utils/novyaHelpers.js';
import {askKora} from '../utils/novyaKoraAI.js';
import {pick,text} from '../utils/salesExperience.js';
import AppError from '../errors/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import {teamOnly} from './staffExperienceCore.js';
import { createApproval, decideApproval } from '../utils/novyaApprovals.js';
import { NvApproval } from '../model/novyaOps.model.js';
const r=express.Router(),wrap=catchAsync,ok=(res,data)=>res.json({success:true,data});
const startOfDay=()=>{const d=new Date();d.setHours(0,0,0,0);return d;};
const escapeRx=s=>escaped(s);
const startOfMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); };
const INV_STATUS = ["active", "watching", "completed", "archived"];
const invScope = (req) => ({ subjectType: "system", $or: [{ owner_id: req.user._id }, { watchers: req.user._id }] });

async function ownInvestigation(req, write = false) {
  assertId(req.params.id);
  const inv = await NvInvestigation.findOne({ _id: req.params.id, subjectType: "system", ...(write ? { owner_id: req.user._id } : invScope(req)) });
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
  const patterns = [];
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
  const linkedCase = null;
  if (req.body.case_id) throw new AppError(403,'Support case access is not available in this workspace');
  let conversation = null;
  if (req.body.conversation_id) {
    assertId(req.body.conversation_id);
    conversation = await NvConversation.findOne({ _id: req.body.conversation_id, owner_id: req.user._id });
    if (!conversation) throw new AppError(404, "Conversation not found");
  }
  const inv = await NvInvestigation.create({
    inv_code: genCode("INV"),
    title,
    subjectType: "system",
    subjectName: String(req.body.subjectName || linkedCase?.subjectName || "").slice(0, 200),
    summary: String(req.body.summary || "").slice(0, 4000),
    status: "active",
    case_id: linkedCase?._id,
    conversation_id: conversation?._id,
    owner_id: req.user._id,
    timeline: [{ text: conversation ? "Created from Kora chat after confirmation" : "Investigation created", by: req.user.name }],
    sourcesTotal: 0,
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
  if (b.status && b.status !== inv.status && !String(req.body.reason || "").trim()) throw new AppError(400,"A reason is required to close or reopen an investigation");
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
      "You are Kora working inside a NOVYA Developer Investigation. Use only the provided authorized context. " +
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
    subjectType: "system",
    subjectName: String(req.body.subjectName || "").slice(0, 200),
    summary: "",
    status: "active",
    conversation_id: conv._id,
    owner_id: req.user._id,
    timeline: [{ text: "Moved from Kora chat to Investigation after confirmation", by: req.user.name }],
    sourcesTotal: 0,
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
  ok(res, { stats: { needsReview, scheduled, running, completedToday }, items, approvalQueue: queue, canApprove: req.isLead && req.staffPerms.has("devops.approve") });
}));

r.post("/actions", wrap(async (req, res) => {
  const title = text(req.body.title, "Action title", 200);
  if (req.body.conversation_id && !await NvConversation.exists({ _id: req.body.conversation_id, owner_id: req.user._id })) throw new AppError(404, 'Personal conversation not found');
  if (req.body.investigation_id && !await NvInvestigation.exists({ _id: req.body.investigation_id, owner_id: req.user._id, subjectType: 'system' })) throw new AppError(404, 'Personal investigation not found');
  const needsApproval = true;
  const a = await NvAction.create({
    action_code: genCode("ACT"),
    title,
    description: String(req.body.description || "").slice(0, 2000),
    subjectType: "system",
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
  const approval = await createApproval({ type: 'kora_action', title: a.title, description: a.description, entityType: 'NvAction', entity_id: a._id, entityName: a.subjectName, user: req.user, action_id: a._id, risk: { level: 'high', notes: ['Engineering proposal only. Approval does not execute production changes.'] } });
  a.approval_id = approval._id; await a.save();
  ok(res, a);
}));

async function decide(req, res, decision) {
  teamOnly(req, "Developer Team Lead");
  if (!req.staffPerms.has("devops.approve")) throw new AppError(403,"Delegated engineering approval capability required");
  assertId(req.params.id);
  const teamOthers = req.teamIds.filter((x) => String(x) !== String(req.user._id));
  const pending = await NvAction.findOne({ _id: req.params.id, subjectType: 'system', status: 'pending_approval', requested_by_id: { $in: teamOthers } });
  if (pending?.approval_id) {
    const canonical = await NvApproval.findOne({ _id: pending.approval_id, status: 'pending', action_id: pending._id });
    if (!canonical) throw new AppError(409, 'Canonical action approval was already decided');
    await decideApproval(canonical, { decision: decision === 'approved' ? 'approve' : 'reject', note: String(req.body.note || ''), user: req.user, req, executeNow: false });
    return ok(res, await NvAction.findById(pending._id));
  }
  const a = await NvAction.findOneAndUpdate(
    { _id: req.params.id, status: "pending_approval", requested_by_id: { $in: teamOthers } },
    { $set: { status: decision, result: { decidedBy: req.user._id, decidedAt: new Date(), note: String(req.body.note || "").slice(0, 500) } } },
    { returnDocument: "after" },
  );
  if (!a) throw new AppError(409, "Action is not pending for your team or was already decided");
  await logAudit(req, { action: `Engineering action ${decision}`, category: "access", entityType: "NvAction", entityId: a._id, entityName: a.title });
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
  if (a.approval_id) await NvApproval.updateOne({ _id: a.approval_id, status: 'pending', requestedBy_id: req.user._id }, { $set: { status: 'cancelled' } });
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
    ...invs.map((i) => ({ _id: i._id, type: i.status === "completed" ? "result" : "review", title: i.status === "completed" ? "Engineering result saved" : "Investigation started", subject: i.title, meta: i.inv_code, at: i.updatedAt, href: `/assistant/investigations/${i._id}` })),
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
  ["Role & Responsibilities", "Assigned services, engineering ownership and review responsibilities."],
  ["Goals & Priorities", "Delivery goals, reliability focus and agreed development priorities."],
  ["Working Style", "Preferred communication, follow-up rhythm, shifts and handover habits."],
  ["Skills & Development", "Product knowledge, coaching focus, strengths and learning goals."],
  ["Relationships", "Assigned engineering teammates, reviewers and recurring contacts."],
  ["Engineering Routines", "Personal review routines, documentation and engineering handovers."],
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
const PUBLIC_AUDIENCE = "developers";
const HELP_TOPICS = ["Getting Started", "Developer Dashboard", "Developer Hub", "Code Studio", "Kora Assistant", "Calendar & Tasks", "Inbox & Channels", "Team & Access", "API & Integrations"];

r.get("/help/overview", wrap(async (_req, res) => {
  const counts = await NvArticle.aggregate([{ $match: { audience: PUBLIC_AUDIENCE, status: "published" } }, { $group: { _id: "$category", n: { $sum: 1 } } }]);
  const popular = await NvArticle.find({ audience: PUBLIC_AUDIENCE, status: "published" }).select("title summary category views").sort({ views: -1 }).limit(3).lean();
  ok(res, { topics: HELP_TOPICS.map((t) => ({ name: t, count: counts.find((c) => c._id === t)?.n || 0 })), popular });
}));

r.get("/help/articles", wrap(async (req, res) => {
  const filter = { audience: PUBLIC_AUDIENCE, status: "published" };

  if (req.query.q) filter.title = new RegExp(escapeRx(String(req.query.q).slice(0, 80)), "i");
  const [items, published, drafts, review, gaps] = await Promise.all([
    NvArticle.find(filter).select("title summary category status version updatedAt author_id views helpfulYes helpfulNo aiDrafted").populate("author_id", "name").sort({ updatedAt: -1 }).limit(200).lean(),
    NvArticle.countDocuments({ audience: PUBLIC_AUDIENCE, status: "published" }),
    NvArticle.countDocuments({ audience: PUBLIC_AUDIENCE, status: "draft" }),
    NvArticle.countDocuments({ audience: PUBLIC_AUDIENCE, status: "in_review" }),
    Promise.resolve(0),
  ]);
  ok(res, { stats: { published, drafts, review, gaps }, items });
}));

r.get("/help/articles/:id", wrap(async (req, res) => {
  assertId(req.params.id);
  const a = await NvArticle.findOne({ _id: req.params.id, audience: PUBLIC_AUDIENCE, status: "published" }).populate("author_id", "name").lean();
  if (!a) throw new AppError(404, "Help Center article not found");
  ok(res, a);
}));








export default r;
