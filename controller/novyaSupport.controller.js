import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, daysAgo, pct } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { askKora, askKoraJSON } from "../utils/novyaKoraAI.js";
import { NvSupportConversation, NvEscalation, NvQueue, NvQualityReview, NvArticle, NvContentGap } from "../model/novyaSupport.model.js";
import { NvOrganization } from "../model/novyaOrg.model.js";
import { createApproval } from "../utils/novyaApprovals.js";
import { getExecutor } from "../utils/novyaExecutors.js";

const slugify = (s, field = "name") => { if (typeof s !== "string" || !s.trim()) throw new AppError(400, field + " is required"); return s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, ""); };
const slaFor = async (queueId, priority) => {
  const q = queueId ? await NvQueue.findById(queueId).lean() : null;
  const fr = (q?.sla?.firstResponseMin ?? 60) * (priority === "urgent" ? 0.25 : priority === "high" ? 0.5 : 1);
  const rs = (q?.sla?.resolutionHours ?? 24) * (priority === "urgent" ? 0.25 : priority === "high" ? 0.5 : 1);
  return { firstResponseDueAt: new Date(Date.now() + fr * 60000), resolutionDueAt: new Date(Date.now() + rs * 3600000), breached: false };
};

/** Pick queue by rules (first matching active queue), else null */
const routeToQueue = async (conv) => {
  const queues = await NvQueue.find({ active: true }).lean();
  const val = (f) => f.split(".").reduce((o, k) => o?.[k], conv);
  for (const q of queues) {
    if (!q.rules?.length) continue;
    const match = q.rules.every((r) => { const v = val(r.field); switch (r.op) { case "ne": return v !== r.value; case "in": return [].concat(r.value).includes(v); case "contains": return String(v || "").toLowerCase().includes(String(r.value).toLowerCase()); case "gt": return v > r.value; case "lt": return v < r.value; default: return v === r.value; } });
    if (match) return q;
  }
  return null;
};

// ═════════ Interactions / Inbox ═════════
export const convList = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["subject", "customerName", "conv_code"]) };
  ["status", "priority", "channel", "queue_id", "owner_id", "org_id"].forEach((k) => req.query[k] && (filter[k] = req.query[k].includes?.(",") ? { $in: req.query[k].split(",") } : req.query[k]));
  if (req.query.mine === "true") filter.owner_id = req.user._id;
  const { data, meta } = await paginate(NvSupportConversation, filter, req.query, { select: "-messages", populate: [{ path: "org_id", select: "name" }, { path: "queue_id", select: "name" }, { path: "owner_id", select: "name" }] });
  const counts = await NvSupportConversation.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  ok(res, data, "Conversations", { meta: { ...meta, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])) } });
});
export const convGet = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const c = await NvSupportConversation.findById(req.params.id).populate("org_id", "name org_code planSlug health").populate("queue_id", "name").populate("owner_id", "name").populate("escalation_id", "esc_code state");
  if (!c) throw new AppError(404, "Conversation not found");
  ok(res, c, "Conversation");
});
export const convCreate = catchAsync(async (req, res) => {
  const body = { ...req.body, conv_code: genCode("SUP") };
  const q = body.queue_id ? null : await routeToQueue(body);
  if (q) body.queue_id = q._id;
  body.sla = await slaFor(body.queue_id, body.priority || "medium");
  created(res, await NvSupportConversation.create(body), "Conversation created");
});
export const convReply = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const c = await NvSupportConversation.findById(req.params.id);
  if (!c) throw new AppError(404, "Conversation not found");
  const internal = req.body.internal === true;
  c.messages.push({ from: internal ? "internal" : "agent", authorName: req.user.name, text: req.body.text });
  if (!internal && !c.sla.firstRespondedAt) { c.sla.firstRespondedAt = new Date(); if (c.sla.firstResponseDueAt && c.sla.firstRespondedAt > c.sla.firstResponseDueAt) c.sla.breached = true; }
  if (!internal) c.status = req.body.status || "waiting_customer";
  if (!c.owner_id) c.owner_id = req.user._id;
  await c.save();
  ok(res, c, internal ? "Internal note added" : "Reply sent");
});
export const convUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const c = await NvSupportConversation.findById(req.params.id);
  if (!c) throw new AppError(404, "Conversation not found");
  ["status", "priority", "owner_id", "queue_id", "tags", "category"].forEach((k) => req.body[k] !== undefined && (c[k] = req.body[k]));
  if (["resolved", "closed"].includes(c.status) && !c.resolvedAt) c.resolvedAt = new Date();
  await c.save();
  ok(res, c, "Conversation updated");
});
/** Kora summary + suggested reply (Interaction Workspace side panel) */
export const convKora = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const c = await NvSupportConversation.findById(req.params.id).populate("org_id", "name planSlug status");
  if (!c) throw new AppError(404, "Conversation not found");
  const json = await askKoraJSON({ prompt: 'Summarize this support conversation and draft a professional reply. JSON {"summary":string,"sentiment":"positive|neutral|negative","suggestedReply":string,"suggestedPriority":"low|medium|high|urgent"}', context: JSON.stringify({ org: c.org_id, subject: c.subject, messages: c.messages.slice(-15).map((m) => ({ from: m.from, text: m.text })) }) });
  if (json) { c.koraSummary = json.summary; c.suggestedReply = json.suggestedReply; if (json.sentiment) c.sentiment = json.sentiment; await c.save(); }
  ok(res, json || { summary: null }, json ? "Kora analysis" : "Kora unavailable");
});

// ═════════ Escalations ═════════
export const escalationList = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["title", "esc_code"]) };
  ["state", "targetTeam", "priority", "org_id"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const { data, meta } = await paginate(NvEscalation, filter, req.query, { sortBy: "decisionDueAt", sortDir: "asc", populate: [{ path: "org_id", select: "name" }, { path: "supportOwner_id", select: "name" }] });
  ok(res, data, "Escalations", { meta });
});
export const escalationGet = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const e = await NvEscalation.findById(req.params.id).populate("org_id", "name").populate("supportOwner_id", "name").populate("conversation_id", "conv_code subject").populate("approval_id", "apr_code status");
  if (!e) throw new AppError(404, "Escalation not found");
  ok(res, e, "Escalation");
});
/** POST /support/escalations { conversation_id, title, targetTeam, requestedDecision:{ title, details, amount, executor } } */
export const escalate = catchAsync(async (req, res) => {
  const { conversation_id, title, targetTeam = "finance", priority = "high", summary, evidence = [], requestedDecision, dueInMinutes = 60 } = req.body;
  if (!title) throw new AppError(400, "title is required");
  let conv = null;
  if (conversation_id) { assertId(conversation_id); conv = await NvSupportConversation.findById(conversation_id); }
  const e = await NvEscalation.create({ esc_code: genCode("ESC"), title, org_id: conv?.org_id || req.body.org_id, conversation_id, targetTeam, priority, supportOwner_id: conv?.owner_id || req.user._id, decisionDueAt: new Date(Date.now() + dueInMinutes * 60000), summary, evidence, requestedDecision, timeline: [{ text: "Escalation created", by: req.user.name }, { text: `Routed to ${targetTeam}`, by: "System" }] });
  if (conv) { conv.status = "escalated"; conv.escalation_id = e._id; await conv.save(); }
  created(res, e, "Escalation created");
});
export const escalationTimeline = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const e = await NvEscalation.findByIdAndUpdate(req.params.id, { $push: { timeline: { text: req.body.text, by: req.user.name } } }, { returnDocument: 'after' });
  if (!e) throw new AppError(404, "Escalation not found");
  ok(res, e, "Timeline updated");
});
export const escalationReassign = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const e = await NvEscalation.findByIdAndUpdate(req.params.id, { targetTeam: req.body.targetTeam, $push: { timeline: { text: `Reassigned to ${req.body.targetTeam}`, by: req.user.name } } }, { returnDocument: 'after' });
  if (!e) throw new AppError(404, "Escalation not found");
  ok(res, e, "Escalation reassigned");
});
/** POST /support/escalations/:id/open-approval — "Open Finance approval": creates the global Approval for the requested decision */
export const escalationOpenApproval = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const e = await NvEscalation.findById(req.params.id);
  if (!e) throw new AppError(404, "Escalation not found");
  if (e.approval_id) throw new AppError(400, "Approval already opened");
  const ex = e.requestedDecision?.executor?.kind ? e.requestedDecision.executor : undefined;
  if (ex) getExecutor(ex.kind);
  const a = await createApproval({ type: e.targetTeam === "finance" ? "billing_refund" : "other", title: e.requestedDecision?.title || e.title, description: e.requestedDecision?.details, entityType: "NvEscalation", entity_id: e._id, entityName: e.title, org_id: e.org_id, user: req.user, priority: "high", executor: ex, dueAt: e.decisionDueAt });
  e.approval_id = a._id; e.state = "in_review"; e.timeline.push({ text: `${e.targetTeam} approval opened`, by: req.user.name }); await e.save();
  created(res, { escalation: e, approval: a }, "Approval opened");
});
export const escalationReturn = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const e = await NvEscalation.findByIdAndUpdate(req.params.id, { state: "returned", $push: { timeline: { text: "Returned to Support", by: req.user.name } } }, { returnDocument: 'after' });
  if (!e) throw new AppError(404, "Escalation not found");
  if (e.conversation_id) await NvSupportConversation.findByIdAndUpdate(e.conversation_id, { status: "open" });
  ok(res, e, "Returned to support");
});

// ═════════ Queues & routing ═════════
const queueCrud = makeCrud(NvQueue, { label: "Queue", searchFields: ["name"], beforeCreate: (b) => ({ ...b, slug: b.slug || slugify(b.name) }), populate: [{ path: "members", select: "name" }] });
export const queueList = catchAsync(async (req, res) => {
  const qs = await NvQueue.find().populate("members", "name").lean();
  const load = await NvSupportConversation.aggregate([{ $match: { status: { $in: ["open", "waiting_internal", "escalated"] } } }, { $group: { _id: "$queue_id", open: { $sum: 1 }, breached: { $sum: { $cond: ["$sla.breached", 1, 0] } } } }]);
  ok(res, qs.map((q) => ({ ...q, open: load.find((l) => String(l._id) === String(q._id))?.open || 0, breached: load.find((l) => String(l._id) === String(q._id))?.breached || 0 })), "Queues");
});
export const queueGet = queueCrud.get; export const queueCreate = queueCrud.create; export const queueUpdate = queueCrud.update; export const queueDelete = queueCrud.remove;
export const queueTestRouting = catchAsync(async (req, res) => { const q = await routeToQueue(req.body); ok(res, q ? { queue: q.name, id: q._id } : { queue: null }, "Routing test"); });
export const queueDetail = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const q = await NvQueue.findById(req.params.id).populate("members", "name email").lean();
  if (!q) throw new AppError(404, "Queue not found");
  const items = await NvSupportConversation.find({ queue_id: q._id, status: { $nin: ["resolved", "closed"] } }).sort({ priority: -1, createdAt: 1 }).limit(50).select("-messages").lean();
  ok(res, { queue: q, items }, "Queue detail");
});

// ═════════ Quality & SLA ═════════
export const slaOverview = catchAsync(async (req, res) => {
  const since = daysAgo(Number(req.query.days) || 30);
  const [total, breached, resolved, frt, csat, qa] = await Promise.all([
    NvSupportConversation.countDocuments({ createdAt: { $gte: since } }), NvSupportConversation.countDocuments({ createdAt: { $gte: since }, "sla.breached": true }), NvSupportConversation.find({ resolvedAt: { $gte: since } }).select("createdAt resolvedAt").lean(),
    NvSupportConversation.aggregate([{ $match: { createdAt: { $gte: since }, "sla.firstRespondedAt": { $exists: true } } }, { $group: { _id: null, avg: { $avg: { $subtract: ["$sla.firstRespondedAt", "$createdAt"] } } } }]),
    NvSupportConversation.aggregate([{ $match: { csat: { $exists: true } } }, { $group: { _id: null, avg: { $avg: "$csat" } } }]), NvQualityReview.aggregate([{ $group: { _id: null, avg: { $avg: "$total" } } }]),
  ]);
  const avgRes = resolved.length ? resolved.reduce((s, r) => s + (new Date(r.resolvedAt) - new Date(r.createdAt)), 0) / resolved.length : 0;
  ok(res, { conversations: total, slaBreaches: breached, slaCompliancePct: total ? Math.round((1 - breached / total) * 1000) / 10 : 100, avgFirstResponseMin: Math.round((frt[0]?.avg || 0) / 60000), avgResolutionHours: Math.round((avgRes / 3600000) * 10) / 10, csat: Math.round((csat[0]?.avg || 0) * 10) / 10, qualityScore: Math.round(qa[0]?.avg || 0) }, "Quality & SLA");
});
export const reviewCrud = makeCrud(NvQualityReview, { label: "Quality review", filterFields: ["conversation_id", "agent_id", "status"], populate: [{ path: "conversation_id", select: "conv_code subject" }, { path: "agent_id", select: "name" }],
  beforeCreate: (b, req) => { const s = b.scores || {}; const vals = [s.accuracy, s.tone, s.resolution, s.compliance].filter((x) => typeof x === "number"); return { ...b, reviewer_id: req.user._id, total: vals.length ? Math.round(vals.reduce((a, c) => a + c, 0) / vals.length) : 0 }; } });
/** Kora auto-reviews a conversation against quality criteria */
export const autoReview = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const c = await NvSupportConversation.findById(req.params.id);
  if (!c) throw new AppError(404, "Conversation not found");
  const json = await askKoraJSON({ prompt: 'Score the support agent 0-100. JSON {"accuracy":n,"tone":n,"resolution":n,"compliance":n,"notes":string,"flags":[string]}', context: JSON.stringify(c.messages.map((m) => ({ from: m.from, text: m.text }))) });
  if (!json) throw new AppError(503, "Kora could not review this conversation");
  const total = Math.round((json.accuracy + json.tone + json.resolution + json.compliance) / 4);
  created(res, await NvQualityReview.create({ conversation_id: c._id, agent_id: c.owner_id, reviewer_id: req.user._id, scores: { accuracy: json.accuracy, tone: json.tone, resolution: json.resolution, compliance: json.compliance }, total, notes: json.notes, flags: json.flags, source: "kora" }), "Reviewed by Kora");
});

// ═════════ Help center ═════════
const articleCrud = makeCrud(NvArticle, { label: "Article", searchFields: ["title", "body", "tags"], filterFields: ["status", "category", "audience"], beforeCreate: (b, req) => ({ ...b, author_id: req.user._id, slug: b.slug || `${slugify(b.title, "title")}-${genCode("A").slice(2, 6)}` }),
  beforeUpdate: (b, doc, req) => { if (b.body !== undefined && b.body !== doc.body) { doc.versions.push({ version: doc.version, title: doc.title, body: doc.body, by: req.user._id }); doc.version += 1; } if (b.status === "published" && doc.status !== "published") b.publishedAt = new Date(); return b; } });
export const articleList = articleCrud.list; export const articleGet = articleCrud.get; export const articleCreate = articleCrud.create; export const articleUpdate = articleCrud.update; export const articleDelete = articleCrud.remove;
export const articleFeedback = catchAsync(async (req, res) => { assertId(req.params.id); const a = await NvArticle.findByIdAndUpdate(req.params.id, { $inc: req.body.helpful ? { helpfulYes: 1 } : { helpfulNo: 1 } }, { returnDocument: 'after' }); if (!a) throw new AppError(404, "Article not found"); ok(res, { helpfulYes: a.helpfulYes, helpfulNo: a.helpfulNo }, "Thanks for the feedback"); });
export const articleDraftWithKora = catchAsync(async (req, res) => {
  const { topic, gap_id } = req.body;
  if (!topic) throw new AppError(400, "topic is required");
  const r = await askKora({ prompt: `Write a clear help-center article (markdown, with short sections and numbered steps) about: ${topic}. Do not invent product behavior you are unsure about; mark unknown details as [TO CONFIRM].` });
  const a = await NvArticle.create({ title: topic, slug: `${slugify(topic)}-${genCode("A").slice(2, 6)}`, body: r.text, status: "draft", aiDrafted: true, author_id: req.user._id });
  if (gap_id) await NvContentGap.findByIdAndUpdate(gap_id, { status: "drafting", article_id: a._id });
  created(res, a, "Draft created");
});
export const gapList = catchAsync(async (req, res) => { const { data, meta } = await paginate(NvContentGap, req.query.status ? { status: req.query.status } : { status: { $in: ["open", "drafting"] } }, req.query, { sortBy: "count" }); ok(res, data, "Content gaps", { meta }); });
export const gapRecord = catchAsync(async (req, res) => { if (!req.body.query) throw new AppError(400, "query is required"); ok(res, await NvContentGap.findOneAndUpdate({ query: req.body.query.toLowerCase().trim() }, { $inc: { count: 1 }, $set: { lastSeenAt: new Date() }, $setOnInsert: { source: req.body.source || "kora" } }, { upsert: true, returnDocument: 'after' }), "Gap recorded"); });
export const gapUpdate = catchAsync(async (req, res) => { assertId(req.params.id); const g = await NvContentGap.findByIdAndUpdate(req.params.id, { status: req.body.status, article_id: req.body.article_id }, { returnDocument: 'after' }); if (!g) throw new AppError(404, "Gap not found"); ok(res, g, "Gap updated"); });
export const helpCenterOverview = catchAsync(async (req, res) => {
  const [byStatus, top, worst, gaps] = await Promise.all([NvArticle.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]), NvArticle.find({ status: "published" }).sort({ views: -1 }).limit(5).select("title views helpfulYes helpfulNo").lean(), NvArticle.find({ status: "published", helpfulNo: { $gt: 0 } }).sort({ helpfulNo: -1 }).limit(5).select("title helpfulYes helpfulNo").lean(), NvContentGap.countDocuments({ status: "open" })]);
  ok(res, { byStatus: Object.fromEntries(byStatus.map((s) => [s._id, s.n])), topArticles: top, lowRated: worst, openGaps: gaps }, "Help center overview");
});

// ═════════ Overview, analytics, scan ═════════
export const supportOverview = catchAsync(async (req, res) => {
  const [open, urgent, escalated, unassigned, breaching] = await Promise.all([NvSupportConversation.countDocuments({ status: { $in: ["open", "waiting_internal", "escalated"] } }), NvSupportConversation.countDocuments({ status: { $nin: ["resolved", "closed"] }, priority: "urgent" }), NvEscalation.countDocuments({ state: { $in: ["escalated", "in_review"] } }), NvSupportConversation.countDocuments({ status: "open", owner_id: null }), NvSupportConversation.countDocuments({ status: { $nin: ["resolved", "closed"] }, "sla.resolutionDueAt": { $lte: new Date(Date.now() + 3600000) } })]);
  ok(res, { open, urgent, escalated, unassigned, slaAtRisk: breaching }, "Support overview");
});
export const supportAnalytics = catchAsync(async (req, res) => {
  const since = daysAgo(Number(req.query.days) || 30);
  const [byCategory, byChannel, daily, byOrg] = await Promise.all([
    NvSupportConversation.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: "$category", n: { $sum: 1 } } }, { $sort: { n: -1 } }]), NvSupportConversation.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: "$channel", n: { $sum: 1 } } }]),
    NvSupportConversation.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    NvSupportConversation.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: "$org_id", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 5 }, { $lookup: { from: "nvorganizations", localField: "_id", foreignField: "_id", as: "o" } }]),
  ]);
  ok(res, { byCategory, byChannel, daily, topOrganizations: byOrg.map((o) => ({ org_id: o._id, name: o.o[0]?.name, tickets: o.n })) }, "Support analytics");
});
/** Support Scan: Kora scans open conversations and flags what needs attention */
export const supportScan = catchAsync(async (req, res) => {
  const open = await NvSupportConversation.find({ status: { $nin: ["resolved", "closed"] } }).sort({ createdAt: -1 }).limit(40).select("conv_code subject priority sentiment sla messages").lean();
  const flagged = open.filter((c) => c.sla?.breached || c.priority === "urgent" || c.sentiment === "negative").map((c) => ({ conv_code: c.conv_code, subject: c.subject, reason: c.sla?.breached ? "SLA breached" : c.priority === "urgent" ? "Urgent" : "Negative sentiment" }));
  const r = await askKora({ prompt: "Give a 3-bullet support health summary and the top action.", context: JSON.stringify({ openCount: open.length, flagged }) });
  ok(res, { scanned: open.length, flagged, summary: r.text }, "Support scan complete");
});
