import httpStatus from "http-status";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import { assertId, created, genCode, ok, paginate, searchFilter, logAudit, daysAgo } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { askKora, askKoraJSON } from "../utils/novyaKoraAI.js";
import { NvConversation, NvFolder, NvInvestigation, NvCase, NvAction, NvKnowledge, NvKnowledgeSource } from "../model/novyaKora.model.js";
import { NvOrganization, NvInvoice, NvUsageRecord, NvOrgActivity } from "../model/novyaOrg.model.js";
import { NvSupportConversation, NvEscalation } from "../model/novyaSupport.model.js";
import { NvService, NvIncident } from "../model/novyaDevops.model.js";
import { NvApproval } from "../model/novyaOps.model.js";
import { createApproval, decideApproval } from "../utils/novyaApprovals.js";
import { previewExecutor, getExecutor } from "../utils/novyaExecutors.js";
import { computeOrgHealth } from "../utils/novyaHealth.js";

// ───────────── context retrieval (what Kora is allowed to "see") ─────────────
const orgSnapshot = async (org) => {
  const [invoices, support, escalations, usage, activity] = await Promise.all([
    NvInvoice.find({ org_id: org._id }).sort({ issuedAt: -1 }).limit(5).select("invoice_no status total dueAt").lean(),
    NvSupportConversation.find({ org_id: org._id }).sort({ createdAt: -1 }).limit(5).select("subject status priority").lean(),
    NvEscalation.find({ org_id: org._id, state: { $ne: "closed" } }).select("esc_code title state").lean(),
    NvUsageRecord.findOne({ org_id: org._id }).sort({ period: -1 }).lean(),
    NvOrgActivity.find({ org_id: org._id }).sort({ createdAt: -1 }).limit(5).select("title createdAt").lean(),
  ]);
  const health = await computeOrgHealth(org);
  return {
    name: org.name, code: org.org_code, status: org.status, plan: org.planSlug, mrr: org.mrr, region: org.region,
    onboardingProgress: org.onboarding?.progress, members: org.members?.length, unverifiedMembers: (org.members || []).filter((m) => !m.verified).length,
    aiAgents: (org.aiAgents || []).map((a) => `${a.key}:${a.status}`), health, invoices, support, escalations, usage: usage?.metrics, recentActivity: activity,
  };
};

export const buildContext = async (message = "") => {
  const sources = new Set(["Usage", "Billing", "Support", "Team"]);
  const parts = [];
  // organizations mentioned by name
  const orgs = await NvOrganization.find({ status: { $ne: "churned" } }).select("name").lean();
  const lower = message.toLowerCase();
  const mentioned = orgs.filter((o) => o.name && lower.includes(o.name.toLowerCase())).slice(0, 2);
  for (const m of mentioned) parts.push(`ORGANIZATION ${m.name}: ${JSON.stringify(await orgSnapshot(await NvOrganization.findById(m._id)))}`);
  // platform status for system questions
  if (/(latency|provider|outage|incident|system|health|twilio|elevenlabs|openai|deploy)/i.test(message)) {
    const [services, incidents] = await Promise.all([NvService.find().select("name status latencyMs errorRate provider region").lean(), NvIncident.find({ status: { $ne: "resolved" } }).select("inc_code title severity status").lean()]);
    parts.push(`SERVICES: ${JSON.stringify(services)}\nOPEN INCIDENTS: ${JSON.stringify(incidents)}`);
    sources.add("Monitoring");
  }
  // knowledge (Kora Brain)
  const kb = await NvKnowledge.find({ status: "live", $text: { $search: message.slice(0, 200) } }, { score: { $meta: "textScore" } }).sort({ score: { $meta: "textScore" } }).limit(4).select("title content domain").lean().catch(() => []);
  if (kb.length) { parts.push(`KNOWLEDGE: ${JSON.stringify(kb.map((k) => ({ t: k.title, c: k.content?.slice(0, 500), d: k.domain })))}`); sources.add("Brain"); }
  return { text: parts.join("\n\n"), sources: [...sources] };
};

// ───────────── chat ─────────────
/** POST /novya/kora/chat  { message, conversation_id?, folder_id?, kind? } */
export const chat = catchAsync(async (req, res) => {
  const { message, conversation_id, folder_id, kind } = req.body;
  if (!message?.trim()) throw new AppError(400, "Message is required");

  let conv;
  if (conversation_id) {
    assertId(conversation_id, "conversation_id");
    conv = await NvConversation.findOne({ _id: conversation_id, owner_id: req.user._id });
    if (!conv) throw new AppError(404, "Conversation not found");
  } else {
    conv = new NvConversation({ conv_code: genCode("CNV"), owner_id: req.user._id, folder_id: folder_id || null, kind: kind || "chat", title: message.trim().slice(0, 60) });
  }

  const ctx = await buildContext(message);
  const reply = await askKora({ history: conv.messages.slice(-12).map((m) => ({ role: m.role, content: m.content })), prompt: message, context: ctx.text });
  conv.messages.push({ role: "user", content: message });
  conv.messages.push({ role: "kora", content: reply.text, sources: ctx.sources.length, meta: { sources: ctx.sources } });
  conv.connectedSources = ctx.sources;
  conv.lastMessageAt = new Date();
  await conv.save();
  ok(res, { conversation: conv, reply: reply.text, sources: ctx.sources }, "Kora replied");
});

export const listConversations = catchAsync(async (req, res) => {
  const filter = { owner_id: req.user._id, status: { $ne: "archived" }, ...searchFilter(req.query.q, ["title", "messages.content"]) };
  if (req.query.folder_id) filter.folder_id = req.query.folder_id;
  if (req.query.kind) filter.kind = req.query.kind;
  const { data, meta } = await paginate(NvConversation, filter, req.query, { sortBy: "lastMessageAt", select: "-messages", populate: [{ path: "folder_id", select: "name" }] });
  ok(res, data, "Conversations fetched", { meta });
});

export const getConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const conv = await NvConversation.findOne({ _id: req.params.id, $or: [{ owner_id: req.user._id }, { sharedWith: req.user._id }] }).populate("folder_id", "name").populate("investigation_id").populate("action_id");
  if (!conv) throw new AppError(404, "Conversation not found");
  ok(res, conv, "Conversation fetched");
});

export const updateConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const patch = {};
  ["title", "folder_id", "pinned", "status"].forEach((k) => req.body[k] !== undefined && (patch[k] = req.body[k]));
  const conv = await NvConversation.findOneAndUpdate({ _id: req.params.id, owner_id: req.user._id }, patch, { new: true }).select("-messages");
  if (!conv) throw new AppError(404, "Conversation not found");
  ok(res, conv, "Conversation updated");
});

export const shareConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { user_ids = [] } = req.body;
  const conv = await NvConversation.findOneAndUpdate({ _id: req.params.id, owner_id: req.user._id }, { $addToSet: { sharedWith: { $each: user_ids } } }, { new: true }).select("-messages");
  if (!conv) throw new AppError(404, "Conversation not found");
  ok(res, conv, "Conversation shared");
});

export const deleteConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const r = await NvConversation.deleteOne({ _id: req.params.id, owner_id: req.user._id });
  if (!r.deletedCount) throw new AppError(404, "Conversation not found");
  ok(res, { _id: req.params.id }, "Conversation deleted");
});

// ───────────── folders ─────────────
const folderCrud = makeCrud(NvFolder, { label: "Folder", searchFields: ["name"], scope: (req) => ({ owner_id: req.user._id }), beforeCreate: (b, req) => ({ ...b, owner_id: req.user._id }), allowed: ["name", "description", "color", "pinned", "owner_id"] });
export const createFolder = folderCrud.create;
export const updateFolder = folderCrud.update;
export const getFolderDetail = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const folder = await NvFolder.findOne({ _id: req.params.id, owner_id: req.user._id }).lean();
  if (!folder) throw new AppError(404, "Folder not found");
  const conversations = await NvConversation.find({ folder_id: folder._id }).sort({ lastMessageAt: -1 }).select("-messages").lean();
  ok(res, { ...folder, conversations }, "Folder fetched");
});
export const listFolders = catchAsync(async (req, res) => {
  const folders = await NvFolder.find({ owner_id: req.user._id }).sort({ pinned: -1, name: 1 }).lean();
  const counts = await NvConversation.aggregate([{ $match: { owner_id: req.user._id, folder_id: { $ne: null } } }, { $group: { _id: "$folder_id", n: { $sum: 1 } } }]);
  const map = Object.fromEntries(counts.map((c) => [String(c._id), c.n]));
  ok(res, folders.map((f) => ({ ...f, conversationCount: map[String(f._id)] || 0 })), "Folders fetched");
});
export const deleteFolder = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const f = await NvFolder.findOneAndDelete({ _id: req.params.id, owner_id: req.user._id });
  if (!f) throw new AppError(404, "Folder not found");
  await NvConversation.updateMany({ folder_id: f._id }, { folder_id: null }); // conversations are kept
  ok(res, { _id: f._id }, "Folder deleted");
});

// ───────────── investigations & cases ─────────────
/** POST /novya/kora/investigations { prompt, organization_id? } — Kora gathers evidence and drafts findings */
export const startInvestigation = catchAsync(async (req, res) => {
  const { prompt, organization_id, title } = req.body;
  if (!prompt?.trim()) throw new AppError(400, "prompt is required");
  let org = null;
  if (organization_id) { assertId(organization_id, "organization_id"); org = await NvOrganization.findById(organization_id); }
  const ctx = await buildContext(`${org?.name || ""} ${prompt}`);
  const json = await askKoraJSON({
    prompt: `Investigate: ${prompt}\nReturn JSON {"summary":string,"findings":[{"label":string,"detail":string,"severity":"info|warning|critical"}],"recommendedSteps":[string],"hypotheses":[{"text":string,"confidence":number 0-1}]}`,
    context: org ? `${JSON.stringify(await orgSnapshot(org))}\n${ctx.text}` : ctx.text,
  });
  const inv = await NvInvestigation.create({
    inv_code: genCode("INV"), title: title || prompt.slice(0, 80), subjectType: org ? "organization" : "other", subject_id: org?._id, subjectName: org?.name || "",
    summary: json?.summary || "Kora could not generate a summary automatically.", findings: json?.findings || [], recommendedSteps: json?.recommendedSteps || [], hypotheses: json?.hypotheses || [],
    sourcesVerified: ctx.sources.length, sourcesTotal: ctx.sources.length, owner_id: req.user._id, timeline: [{ text: "Investigation started", by: req.user.name }],
  });
  const conv = await NvConversation.create({ conv_code: genCode("CNV"), owner_id: req.user._id, kind: "investigation", title: inv.title, investigation_id: inv._id, connectedSources: ctx.sources,
    messages: [{ role: "user", content: prompt }, { role: "kora", content: [inv.summary, ...(inv.recommendedSteps.length ? ["", "Recommended next steps:", ...inv.recommendedSteps.map((s, i) => `${i + 1}. ${s}`)] : [])].join("\n"), sources: ctx.sources.length }] });
  inv.conversation_id = conv._id;
  await inv.save();
  created(res, { investigation: inv, conversation: conv }, "Investigation started");
});

export const investigationCrud = makeCrud(NvInvestigation, { label: "Investigation", searchFields: ["title", "subjectName", "inv_code"], filterFields: ["status", "subjectType"], codeField: "inv_code", codePrefix: "INV", scope: () => ({}) });

export const investigationFollowUp = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const inv = await NvInvestigation.findById(req.params.id);
  if (!inv) throw new AppError(404, "Investigation not found");
  const conv = await NvConversation.findById(inv.conversation_id);
  req.body.conversation_id = conv?._id?.toString();
  return chat(req, res);
});

export const toggleWatchInvestigation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const inv = await NvInvestigation.findById(req.params.id);
  if (!inv) throw new AppError(404, "Investigation not found");
  const has = inv.watchers.some((w) => String(w) === String(req.user._id));
  inv.watchers = has ? inv.watchers.filter((w) => String(w) !== String(req.user._id)) : [...inv.watchers, req.user._id];
  if (!has && inv.status === "active") inv.status = "watching";
  await inv.save();
  ok(res, inv, has ? "Unwatched" : "Watching");
});

/** POST /novya/kora/investigations/:id/complete — creates the Case with evidence and actions */
export const completeInvestigation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const inv = await NvInvestigation.findById(req.params.id);
  if (!inv) throw new AppError(404, "Investigation not found");
  if (inv.case_id) throw new AppError(400, "Investigation already completed");
  const actions = await NvAction.find({ investigation_id: inv._id }).select("_id").lean();
  const c = await NvCase.create({ case_code: genCode("CASE"), title: inv.title, investigation_id: inv._id, subjectName: inv.subjectName, summary: inv.summary, owner_id: req.user._id,
    evidence: inv.findings.map((f) => ({ label: f.label, ref: f.detail, kind: f.severity })), actions: actions.map((a) => a._id), status: actions.length ? "monitoring" : "resolved", closedAt: actions.length ? undefined : new Date() });
  inv.set({ status: "completed", case_id: c._id });
  inv.timeline.push({ text: `Completed → ${c.case_code}`, by: req.user.name });
  await inv.save();
  created(res, { investigation: inv, case: c }, "Investigation completed");
});

export const caseCrud = makeCrud(NvCase, { label: "Case", searchFields: ["title", "case_code", "subjectName"], filterFields: ["status"], populate: [{ path: "actions", select: "action_code title status" }] });

// ───────────── actions (Kora proposes → admin approves → executor runs) ─────────────
/** POST /novya/kora/actions  { title, executor:{kind,params}, subjectName?, steps?, conversation_id?, investigation_id?, reviewAfterHours?, requestedBy? } */
export const proposeAction = catchAsync(async (req, res) => {
  const { title, description, executor, subjectName, subjectType, subject_id, steps, conversation_id, investigation_id, autoReviewHours = 0, requestedBy = "kora" } = req.body;
  if (!title || !executor?.kind) throw new AppError(400, "title and executor.kind are required");
  const ex = getExecutor(executor.kind);
  const impact = await previewExecutor(executor.kind, executor.params || {});
  const action = await NvAction.create({
    action_code: genCode("ACT"), title, description, executor, impact, steps: steps || [], subjectName, subjectType, subject_id, conversation_id, investigation_id, autoReviewHours,
    reversible: Boolean(impact.reversible), requestedBy, requested_by_id: req.user._id, executionLevel: ex.requiresApproval === false ? "auto" : "approval_required", status: "pending_approval", connectedSources: ["Usage", "Billing", "Support", "Team"],
  });
  const approval = await createApproval({ type: "kora_action", title, description: description || steps?.join("; "), entityType: "NvAction", entity_id: action._id, entityName: subjectName, user: req.user, source: requestedBy === "kora" ? "kora" : "user", priority: ex.risk === "high" ? "high" : "medium", executor, action_id: action._id });
  action.approval_id = approval._id;
  await action.save();
  if (conversation_id) await NvConversation.findByIdAndUpdate(conversation_id, { action_id: action._id, status: "ready_for_action" });
  created(res, { action, approval }, "Action prepared — awaiting approval");
});

export const actionCrud = makeCrud(NvAction, { label: "Action", searchFields: ["title", "action_code", "subjectName"], filterFields: ["status", "subjectType"], populate: [{ path: "approval_id", select: "apr_code status" }], audit: false });

/** POST /novya/kora/actions/:id/decision { decision: "approve" | "reject", note } — "Approve and execute" / "Reject action" */
export const decideAction = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const action = await NvAction.findById(req.params.id);
  if (!action) throw new AppError(404, "Action not found");
  const approval = await NvApproval.findById(action.approval_id);
  if (!approval) throw new AppError(404, "Linked approval not found");
  const out = await decideApproval(approval, { decision: req.body.decision === "reject" ? "reject" : "approve", note: req.body.note, user: req.user, req });
  await logAudit(req, { action: `Kora action ${out.status}`, category: "ai", entityType: "NvAction", entityId: action._id, entityName: action.title });
  ok(res, { approval: out, action: await NvAction.findById(action._id) }, `Action ${out.status}`);
});

// ───────────── Kora Brain ─────────────
const DOMAINS = [
  { key: "organizations", title: "Organizations", description: "Company records, plans, locations and governance." },
  { key: "systems", title: "Systems & Services", description: "Providers, infrastructure, status and dependencies." },
  { key: "finance", title: "Finance", description: "Revenue, transactions, plans and billing rules." },
  { key: "governance", title: "Governance", description: "Permissions, security, privacy and internal policies." },
  { key: "people", title: "People", description: "Customers, contacts, teams and access relationships." },
  { key: "operations", title: "Operations", description: "Workflows, support processes and operating routines." },
  { key: "product", title: "Product & Brand", description: "Product behavior, brand system and public content." },
  { key: "risk", title: "Risk & Compliance", description: "Risks, incidents, controls and escalation logic." },
];

export const brainOverview = catchAsync(async (req, res) => {
  const [byDomain, sources, sourcesSynced, todayCount, lastSync, suggestions] = await Promise.all([
    NvKnowledge.aggregate([{ $match: { status: "live" } }, { $group: { _id: "$domain", items: { $sum: 1 }, updatedAt: { $max: "$updatedAt" } } }]),
    NvKnowledgeSource.countDocuments(),
    NvKnowledgeSource.countDocuments({ status: "synced" }),
    NvKnowledge.countDocuments({ status: "live", updatedAt: { $gte: daysAgo(1) } }),
    NvKnowledgeSource.findOne().sort({ lastSyncAt: -1 }).select("lastSyncAt").lean(),
    NvKnowledge.countDocuments({ status: "suggested" }),
  ]);
  const srcByDomain = await NvKnowledgeSource.aggregate([{ $group: { _id: "$domain", total: { $sum: 1 }, synced: { $sum: { $cond: [{ $eq: ["$status", "synced"] }, 1, 0] } } } }]);
  const domains = DOMAINS.map((d) => {
    const k = byDomain.find((x) => x._id === d.key); const s = srcByDomain.find((x) => x._id === d.key);
    return { ...d, items: k?.items || 0, updatedAt: k?.updatedAt || null, sources: s?.total || 0, coveragePct: s?.total ? Math.round((s.synced / s.total) * 100) : 0 };
  });
  ok(res, { totals: { items: domains.reduce((s, d) => s + d.items, 0), sources, updatedToday: todayCount }, domains, suggestions, learning: { synchronized: sourcesSynced, total: sources, lastCycleAt: lastSync?.lastSyncAt || null } }, "Kora Brain overview");
});

export const listKnowledge = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["title", "content", "tags"]) };
  ["domain", "status", "sourceType"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  if (!filter.status) filter.status = { $in: ["live", "suggested"] };
  const { data, meta } = await paginate(NvKnowledge, filter, req.query, { sortBy: "updatedAt" });
  ok(res, data, "Knowledge fetched", { meta });
});

const knowledgeCrud = makeCrud(NvKnowledge, { label: "Knowledge", searchFields: ["title", "content"], filterFields: ["domain", "status"], audit: true, beforeCreate: (b, req) => ({ ...b, addedBy: req.user._id, sourceType: b.sourceType || "manual", status: b.status || "live" }) });
export const getKnowledge = knowledgeCrud.get;
export const addKnowledge = knowledgeCrud.create;
export const updateKnowledge = knowledgeCrud.update;
export const deleteKnowledge = knowledgeCrud.remove;

const chunkText = (text, size = 1200) => {
  const paras = text.split(/\n{2,}/); const out = []; let cur = "";
  for (const p of paras) { if ((cur + p).length > size && cur) { out.push(cur.trim()); cur = ""; } cur += p + "\n\n"; }
  if (cur.trim()) out.push(cur.trim());
  return out;
};

/** POST /novya/kora/brain/import (multipart: file, domain) — text/markdown/csv/json are parsed; other files are stored and queued */
export const importKnowledge = catchAsync(async (req, res) => {
  const file = req.file;
  if (!file) throw new AppError(400, "file is required");
  if (file.size > 25 * 1024 * 1024) throw new AppError(400, "File too large (max 25 MB)");
  const domain = req.body.domain || "organizations";
  const source = await NvKnowledgeSource.create({ name: file.originalname, type: "file", domain, status: "processing", file: { mime: file.mimetype, sizeBytes: file.size }, addedBy: req.user._id });
  const parseable = /^(text\/|application\/json)/.test(file.mimetype) || /\.(md|txt|csv|json)$/i.test(file.originalname);
  let items = 0;
  try {
    const up = await uploadOnCloudinary(file.buffer, { resource_type: "raw", folder: "novya/brain", public_id: `${Date.now()}_${file.originalname.replace(/[^\w.-]/g, "_")}` });
    source.file.url = up?.secure_url;
    if (parseable) {
      const chunks = chunkText(file.buffer.toString("utf8"));
      await NvKnowledge.insertMany(chunks.map((c, i) => ({ domain, title: `${file.originalname} · part ${i + 1}`, content: c, source_id: source._id, sourceType: "import", status: "live", addedBy: req.user._id })));
      items = chunks.length; source.status = "synced"; source.lastSyncAt = new Date();
    } else {
      source.status = "pending"; // PDF/DOCX need a parser worker — stored and queued
    }
  } catch (e) { source.status = "failed"; source.error = e.message; }
  source.itemCount = items;
  await source.save();
  created(res, source, source.status === "synced" ? `Imported ${items} knowledge items` : `Source ${source.status}`);
});

export const listKnowledgeSources = catchAsync(async (req, res) => {
  const { data, meta } = await paginate(NvKnowledgeSource, req.query.status ? { status: req.query.status } : {}, req.query);
  ok(res, data, "Sources fetched", { meta });
});

/** POST /novya/kora/brain/suggestions/review { ids:[], decision:"approve|reject" } */
export const reviewSuggestions = catchAsync(async (req, res) => {
  const { ids = [], decision } = req.body;
  const filter = ids.length ? { _id: { $in: ids }, status: "suggested" } : { status: "suggested" };
  const r = await NvKnowledge.updateMany(filter, { status: decision === "approve" ? "live" : "rejected", reviewedBy: req.user._id });
  ok(res, { updated: r.modifiedCount }, "Suggestions reviewed");
});

/** POST /novya/kora/brain/suggest — Kora proposes knowledge from recently resolved cases */
export const generateSuggestions = catchAsync(async (req, res) => {
  const cases = await NvCase.find({ status: "resolved", updatedAt: { $gte: daysAgo(30) } }).limit(10).lean();
  const json = await askKoraJSON({ prompt: 'From these resolved cases propose reusable knowledge. JSON: {"items":[{"domain":"organizations|systems|finance|governance|people|operations|product|risk","title":string,"content":string}]}', context: JSON.stringify(cases.map((c) => ({ t: c.title, s: c.summary }))) });
  const items = (json?.items || []).slice(0, 10);
  if (items.length) await NvKnowledge.insertMany(items.map((i) => ({ ...i, sourceType: "suggestion", status: "suggested", confidence: 0.7 })));
  ok(res, { created: items.length }, "Suggestions generated");
});

// ───────────── history ─────────────
export const koraHistory = catchAsync(async (req, res) => {
  const since = req.query.days ? daysAgo(Number(req.query.days)) : daysAgo(90);
  const [convs, actions, invs] = await Promise.all([
    NvConversation.find({ owner_id: req.user._id, updatedAt: { $gte: since } }).select("title kind updatedAt").lean(),
    NvAction.find({ updatedAt: { $gte: since } }).select("title status updatedAt subjectName").lean(),
    NvInvestigation.find({ updatedAt: { $gte: since } }).select("title status updatedAt subjectName").lean(),
  ]);
  const rows = [...convs.map((c) => ({ type: "conversation", ...c })), ...actions.map((a) => ({ type: "action", ...a })), ...invs.map((i) => ({ type: "investigation", ...i }))].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  const filtered = req.query.type ? rows.filter((r) => r.type === req.query.type) : rows;
  ok(res, filtered.slice(0, 200), "History fetched", { meta: { total: filtered.length, counts: { conversations: convs.length, actions: actions.length, investigations: invs.length } } });
});

export const actionsSummary = catchAsync(async (req, res) => {
  const rows = await NvAction.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  ok(res, Object.fromEntries(rows.map((r) => [r._id, r.n])), "Action summary");
});
