import { documentFormat,extractDocumentText,chunkKnowledgeText } from "../utils/novyaDocumentText.js";
import { fetchKnowledgeUrl } from "../utils/novyaKnowledgeUrl.js";
import httpStatus from "http-status";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import { assertId, created, genCode, ok, paginate, searchFilter, logAudit, daysAgo, parsePaging } from "../utils/novyaHelpers.js";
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
import { assertPermission } from "../utils/novyaPermissions.js";
import User from "../model/user.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";

// ───────────── context retrieval (what Kora is allowed to "see") ─────────────
const orgSnapshot = async org => {

  const [invoices, support, escalations, usage, activity] = await Promise.all([
    NvInvoice.find({ org_id: org._id }).sort({ issuedAt: -1 }).limit(5).select("invoice_no status total dueAt").lean(),
    NvSupportConversation.countDocuments({ org_id:org._id,status:{$ne:"resolved"} }),
    NvEscalation.find({ org_id: org._id, state: { $ne: "closed" } }).select("esc_code title state").lean(),
    NvUsageRecord.findOne({ org_id: org._id }).sort({ period: -1 }).lean(),
    NvOrgActivity.find({ org_id: org._id }).sort({ createdAt: -1 }).limit(5).select("title createdAt").lean(),
  ]);
  const health = await computeOrgHealth(org);
  return {
    name: org.name, code: org.org_code, status: org.status, plan: org.planSlug, mrr: org.mrr, region: org.region,
    onboardingProgress: org.onboarding?.progress, members: org.members?.length, unverifiedMembers: (org.members || []).filter((m) => !m.verified).length,
    aiAgents: (org.aiAgents || []).map((a) => `${a.key}:${a.status}`), health, invoices, openSupportCount:support, escalations, usage: usage?.metrics, recentActivity: activity,
  };
};

export const buildContext = async (message = "",req) => {
  const sources = new Set();
  const parts = [];
  // organizations mentioned by name
  const allowed=async(permission)=>{if(!req?.user)return false;try{await assertPermission(req.user,permission);return true;}catch(error){if(error.statusCode===403)return false;throw error;}};
  const orgs = await allowed("management.read")?await NvOrganization.find({ status: { $ne: "churned" } }).select("name").lean():[];
  const lower = message.toLowerCase();
  const mentioned = orgs.filter((o) => o.name && lower.includes(o.name.toLowerCase())).slice(0, 2);
  for (const m of mentioned) {
    parts.push(`ORGANIZATION ${m.name}: ${JSON.stringify(await orgSnapshot(await NvOrganization.findById(m._id)))}`);
    ["Organizations","Billing","Usage","Activity"].forEach(source=>sources.add(source));
    sources.add("Support metadata");
  }
  // platform status for system questions
  if (/(latency|provider|outage|incident|system|health|twilio|elevenlabs|openai|deploy)/i.test(message)&&await allowed("devops.read")) {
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
  if (typeof message !== "string" || !message.trim()) throw new AppError(400, "Message is required");
  if (message.length > 20000) throw new AppError(400, "Message must be at most 20000 characters");
  if (folder_id) {
    assertId(folder_id, "folder_id");
    if (!await NvFolder.exists({ _id: folder_id, owner_id: req.user._id })) throw new AppError(400, "Select one of your own folders");
  }

  let conv;
  if (conversation_id) {
    assertId(conversation_id, "conversation_id");
    conv = await NvConversation.findOne({ _id: conversation_id, owner_id: req.user._id });
    if (!conv) throw new AppError(404, "Conversation not found");
  } else {
    conv = new NvConversation({ conv_code: genCode("CNV"), owner_id: req.user._id, folder_id: folder_id || null, kind: kind || "chat", title: message.trim().slice(0, 60) });
  }

  const ctx = await buildContext(message,req);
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
  if (req.query.status) filter.status = req.query.status;
  const { data, meta } = await paginate(NvConversation, filter, req.query, { sortBy: "lastMessageAt", select: { messages: { $slice: -1 } }, populate: [{ path: "folder_id", select: "name" }] });
  ok(res, data.map(({ messages, ...row }) => ({ ...row, preview: messages?.[0]?.content?.slice(0, 180) || "" })), "Conversations fetched", { meta });
});

export const getConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const conv = await NvConversation.findOne({ _id: req.params.id, $or: [{ owner_id: req.user._id }, { sharedWith: req.user._id }] }).populate("folder_id", "name").populate("investigation_id").populate("action_id");
  if (!conv) throw new AppError(404, "Conversation not found");
  ok(res, { ...conv.toObject(), canEdit: String(conv.owner_id) === String(req.user._id) }, "Conversation fetched");
});

export const updateConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const patch = {};
  ["title", "folder_id", "pinned", "status"].forEach((k) => req.body[k] !== undefined && (patch[k] = req.body[k]));
  if (patch.folder_id) {
    assertId(patch.folder_id, "folder_id");
    if (!await NvFolder.exists({ _id: patch.folder_id, owner_id: req.user._id })) throw new AppError(400, "Select one of your own folders");
  }
  const conv = await NvConversation.findOneAndUpdate({ _id: req.params.id, owner_id: req.user._id }, patch, { returnDocument: 'after', runValidators: true }).select("-messages");
  if (!conv) throw new AppError(404, "Conversation not found");
  ok(res, conv, "Conversation updated");
});

export const shareConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { user_ids = [] } = req.body;
  if (!Array.isArray(user_ids) || !user_ids.length || user_ids.length > 50) throw new AppError(400, "Select 1 to 50 administrators");
  user_ids.forEach(id => assertId(id, "user_ids"));
  const [users, inactive] = await Promise.all([
    User.countDocuments({ _id: { $in: user_ids }, role: "admin", isBlocked: { $ne: true } }),
    NvTeamMember.exists({ user_id: { $in: user_ids }, status: { $nin: ["active", "invited", "on_leave"] } }),
  ]);
  if (users !== new Set(user_ids).size || inactive) throw new AppError(400, "Select active platform administrators");
  const conv = await NvConversation.findOneAndUpdate({ _id: req.params.id, owner_id: req.user._id }, { $addToSet: { sharedWith: { $each: user_ids } } }, { returnDocument: 'after' }).select("-messages");
  if (!conv) throw new AppError(404, "Conversation not found");
  ok(res, conv, "Conversation shared");
});

export const conversationShareTargets = catchAsync(async (req, res) => {
  const inactive = await NvTeamMember.find({ status: { $nin: ["active", "invited", "on_leave"] } }).select("user_id").lean();
  const users = await User.find({ role: "admin", isBlocked: { $ne: true }, _id: { $nin: [req.user._id, ...inactive.map(member => member.user_id).filter(Boolean)] }, ...searchFilter(req.query.q, ["name", "email"]) }).select("name email").sort({ name: 1 }).limit(50).lean();
  ok(res, users, "Conversation share targets fetched");
});

export const deleteConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const r = await NvConversation.deleteOne({ _id: req.params.id, owner_id: req.user._id });
  if (!r.deletedCount) throw new AppError(404, "Conversation not found");
  ok(res, { _id: req.params.id }, "Conversation deleted");
});

// ───────────── folders ─────────────
const folderCrud = makeCrud(NvFolder, { label: "Folder", searchFields: ["name"], scope: (req) => ({ owner_id: req.user._id }), beforeCreate: (b, req) => ({ ...b, owner_id: req.user._id }), allowed: ["name", "description", "color", "pinned"] });
export const createFolder = folderCrud.create;
export const updateFolder = folderCrud.update;
export const getFolderDetail = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const folder = await NvFolder.findOne({ _id: req.params.id, owner_id: req.user._id }).lean();
  if (!folder) throw new AppError(404, "Folder not found");
  const conversations = await NvConversation.find({ folder_id: folder._id, owner_id: req.user._id, status: { $ne: "archived" } }).sort({ pinned: -1, lastMessageAt: -1 }).select("-messages").lean();
  ok(res, { ...folder, conversations }, "Folder fetched");
});
export const listFolders = catchAsync(async (req, res) => {
  const folders = await NvFolder.find({ owner_id: req.user._id }).sort({ pinned: -1, name: 1 }).lean();
  const counts = await NvConversation.aggregate([{ $match: { owner_id: req.user._id, folder_id: { $ne: null }, status: { $ne: "archived" } } }, { $group: { _id: "$folder_id", n: { $sum: 1 } } }]);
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
  if (typeof prompt !== "string" || !prompt.trim()) throw new AppError(400, "prompt is required");
  if (prompt.length > 20000) throw new AppError(400, "Investigation prompt must be at most 20000 characters");
  let org = null;
  if (organization_id) { await assertPermission(req.user,"management.read");assertId(organization_id, "organization_id"); org = await NvOrganization.findById(organization_id); }
  const ctx = await buildContext(`${org?.name || ""} ${prompt}`,req);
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

export const investigationCrud = makeCrud(NvInvestigation, { label: "Investigation", searchFields: ["title", "subjectName", "inv_code"], filterFields: ["status", "subjectType"], codeField: "inv_code", codePrefix: "INV", allowed: ["title"], populate: [{ path: "owner_id", select: "name" }], scope: () => ({}) });
export const getInvestigation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const investigation = await NvInvestigation.findById(req.params.id).populate("owner_id", "name").lean();
  if (!investigation) throw new AppError(404, "Investigation not found");
  const conversation = investigation.conversation_id ? await NvConversation.findOne({ _id: investigation.conversation_id, $or: [{ owner_id: req.user._id }, { sharedWith: req.user._id }] }).lean() : null;
  ok(res, { ...investigation, conversation, canReply: String(conversation?.owner_id) === String(req.user._id), watching: investigation.watchers.some(id => String(id) === String(req.user._id)) }, "Investigation fetched");
});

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

export const caseCrud = makeCrud(NvCase, { label: "Case", searchFields: ["title", "case_code", "subjectName"], filterFields: ["status"], allowed: ["title", "status"], populate: [{ path: "actions", select: "action_code title status" }, { path: "owner_id", select: "name" }, { path: "investigation_id", select: "subjectType title" }] });

// ───────────── actions (Kora proposes → admin approves → executor runs) ─────────────
/** POST /novya/kora/actions  { title, executor:{kind,params}, subjectName?, steps?, conversation_id?, investigation_id?, reviewAfterHours?, requestedBy? } */
export const proposeAction = catchAsync(async (req, res) => {
  const { title, description, executor, subjectName, subjectType, subject_id, steps, conversation_id, investigation_id, autoReviewHours = 0, requestedBy = "kora" } = req.body;
  if (!title || !executor?.kind) throw new AppError(400, "title and executor.kind are required");
  const ex = getExecutor(executor.kind);
  const impact = await previewExecutor(executor.kind, executor.params || {});
  const action = await NvAction.create({
    action_code: genCode("ACT"), title, description, executor, impact, steps: steps || [], subjectName, subjectType, subject_id, conversation_id, investigation_id, autoReviewHours,
    reversible: Boolean(impact.reversible), requestedBy, requested_by_id: req.user._id, executionLevel: ex.requiresApproval === false ? "auto" : "approval_required", status: "pending_approval", connectedSources: [],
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
  const out = await decideApproval(approval, { decision: req.body.decision, note: req.body.note, user: req.user, req });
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
  const topics = await NvKnowledge.aggregate([{ $match: { status: "live" } }, { $group: { _id: { domain: "$domain", topic: { $ifNull: ["$topic", ""] } }, items: { $sum: 1 } } }]);
  const suggestedDomains = await NvKnowledge.aggregate([{ $match: { status: "suggested" } }, { $group: { _id: "$domain", items: { $sum: 1 } } }]);
  const domains = DOMAINS.map((d) => {
    const k = byDomain.find((x) => x._id === d.key); const s = srcByDomain.find((x) => x._id === d.key);
    return { ...d, items: k?.items || 0, updatedAt: k?.updatedAt || null, sources: s?.total || 0, suggestions: suggestedDomains.find(row => row._id === d.key)?.items || 0, topics: topics.filter(row => row._id.domain === d.key).map(row => ({ name: row._id.topic || "General knowledge", key: row._id.topic, items: row.items })), coveragePct: s?.total ? Math.round((s.synced / s.total) * 100) : 0 };
  });
  ok(res, { totals: { items: domains.reduce((s, d) => s + d.items, 0), sources, updatedToday: todayCount }, domains, suggestions, learning: { synchronized: sourcesSynced, total: sources, lastCycleAt: lastSync?.lastSyncAt || null } }, "Kora Brain overview");
});

export const listKnowledge = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["title", "content", "tags"]) };
  ["domain", "status", "sourceType"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  if (req.query.topic !== undefined) filter.topic = req.query.topic === "" ? { $in: ["", null] } : req.query.topic;
  if (!filter.status) filter.status = { $in: ["live", "suggested"] };
  const { data, meta } = await paginate(NvKnowledge, filter, req.query, { sortBy: "updatedAt" });
  ok(res, data, "Knowledge fetched", { meta });
});

const knowledgeCrud = makeCrud(NvKnowledge, { label: "Knowledge", searchFields: ["title", "content"], filterFields: ["domain", "status"], allowed: ["title", "domain", "content", "tags", "entities", "topic", "status"], audit: true, beforeCreate: (b, req) => ({ ...b, addedBy: req.user._id, sourceType: "manual", status: b.status || "live" }) });
export const getKnowledge = knowledgeCrud.get;
export const addKnowledge = knowledgeCrud.create;
export const updateKnowledge = knowledgeCrud.update;
export const deleteKnowledge = knowledgeCrud.remove;

const chunkText = chunkKnowledgeText;
export const addManualSource=catchAsync(async(req,res)=>{
  const {title,domain="organizations",content}=req.body;
  if(typeof title !== "string" || typeof content !== "string" || !title.trim() || !content.trim())throw new AppError(400,"Source title and content are required");
  if(content.length>200000)throw new AppError(400,"Manual source content must be at most 200000 characters");
  if(!DOMAINS.some(item=>item.key===domain))throw new AppError(400,"Unknown knowledge domain");
  const chunks=chunkText(content);
  const source=await NvKnowledgeSource.create({name:title.trim(),type:"other",domain,status:"processing",addedBy:req.user._id});
  try{
    await NvKnowledge.insertMany(chunks.map((text,index)=>({domain,title:`${title.trim()} · part ${index+1}`,content:text,source_id:source._id,sourceType:"manual",status:"live",addedBy:req.user._id})));
    source.status="synced";source.itemCount=chunks.length;source.lastSyncAt=new Date();await source.save();
  }catch(error){await NvKnowledge.deleteMany({source_id:source._id});source.status="failed";source.error=error.message;await source.save();throw error;}
  await logAudit(req,{action:"Manual knowledge source added",category:"ai",entityType:"NvKnowledgeSource",entityId:source._id,entityName:source.name,meta:{domain,items:chunks.length}});
  created(res,source,"Source content indexed for Kora");
});

export const addUrlSource = catchAsync(async (req, res) => {
  const { title, domain = "organizations", url } = req.body;
  if (typeof title !== "string" || !title.trim()) throw new AppError(400, "Source title is required");
  if (!DOMAINS.some(item => item.key === domain)) throw new AppError(400, "Unknown knowledge domain");
  const extracted = await fetchKnowledgeUrl(url), chunks = chunkText(extracted.content);
  const source = await NvKnowledgeSource.create({ name: title.trim(), type: "website", domain, sourceUrl: extracted.url, status: "processing", addedBy: req.user._id });
  try {
    await NvKnowledge.insertMany(chunks.map((content, index) => ({ domain, title: `${title.trim()} · part ${index + 1}`, content, source_id: source._id, sourceType: "import", status: "live", addedBy: req.user._id })));
    source.itemCount = chunks.length; source.status = "synced"; source.lastSyncAt = new Date(); await source.save();
  } catch (error) { await NvKnowledge.deleteMany({ source_id: source._id }); source.status = "failed"; source.error = error.message; await source.save(); throw error; }
  await logAudit(req, { action: "URL knowledge source imported", category: "ai", entityType: "NvKnowledgeSource", entityId: source._id, entityName: source.name });
  created(res, source, "URL source indexed for Kora");
});

/** Import bounded text, PDF and DOCX documents into the selected knowledge domain. */
export const importKnowledge = catchAsync(async (req,res) => {
  const file=req.file;if(!file)throw new AppError(400,"file is required");
  documentFormat(file);
  const domain=req.body.domain||"organizations";
  if(!DOMAINS.some(item=>item.key===domain))throw new AppError(400,"Unknown knowledge domain");
  const source=await NvKnowledgeSource.create({name:req.body.title?.trim()||file.originalname,type:"file",domain,status:"processing",file:{mime:file.mimetype,sizeBytes:file.size},addedBy:req.user._id});
  try {
    const text=await extractDocumentText(file);
    const chunks=chunkText(text);
    const upload=await uploadOnCloudinary(file.buffer,{resource_type:"raw",folder:"novya/brain",public_id:Date.now()+"_"+file.originalname.replace(/[^\w.-]/g,"_")});
    if(!upload?.secure_url)throw new AppError(502,"Source document upload failed");
    source.file.url=upload.secure_url;
    await NvKnowledge.insertMany(chunks.map((content,index)=>({domain,title:source.name+" ? part "+(index+1),content,source_id:source._id,sourceType:"import",status:"live",addedBy:req.user._id})));
    source.itemCount=chunks.length;source.status="synced";source.lastSyncAt=new Date();await source.save();
  } catch(error){
    await NvKnowledge.deleteMany({source_id:source._id});source.status="failed";source.error=error.message;await source.save();throw error;
  }
  await logAudit(req,{action:"Knowledge document imported",category:"ai",entityType:"NvKnowledgeSource",entityId:source._id,entityName:source.name,meta:{domain,items:source.itemCount}});
  created(res,source,"Imported "+source.itemCount+" knowledge items");
});

export const listKnowledgeSources = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["name", "domain"]) };
  if (req.query.status) filter.status = req.query.status;
  if (req.query.domain) filter.domain = req.query.domain;
  const { data, meta } = await paginate(NvKnowledgeSource, filter, req.query);
  ok(res, data, "Sources fetched", { meta });
});

/** POST /novya/kora/brain/suggestions/review { ids:[], decision:"approve|reject" } */
export const reviewSuggestions = catchAsync(async (req, res) => {
  const { ids = [], decision } = req.body;
  if(!["approve","reject"].includes(decision))throw new AppError(400,"Decision must be approve or reject");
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
  const days = Math.min(Math.max(Number(req.query.days) || 90, 1), 365);
  const since = daysAgo(days);
  const models = [
    ["conversation", NvConversation, { owner_id: req.user._id }], ["action", NvAction, {}],
    ["investigation", NvInvestigation, {}], ["case", NvCase, {}], ["knowledge", NvKnowledge, {}],
  ];
  const { page, limit, skip } = parsePaging(req.query);
  const counts = {}, today = new Date(); today.setHours(0, 0, 0, 0);
  let eventsToday = 0;
  const batches = await Promise.all(models.map(async ([type, Model, scope]) => {
    const filter = { ...scope, updatedAt: { $gte: since }, ...searchFilter(req.query.q, ["title"]) };
    const [total, daily] = await Promise.all([Model.countDocuments(filter), Model.countDocuments({ ...filter, updatedAt: { $gte: today } })]);
    counts[type] = total; eventsToday += daily;
    if (req.query.type && req.query.type !== type) return [];
    const data = await Model.find(filter).sort({ updatedAt: req.query.sortDir === "asc" ? 1 : -1 }).limit(skip + limit).select("title kind status updatedAt subjectName owner_id addedBy").lean();
    return data.map(row => ({ ...row, type, href: `/kora/${type === "conversation" ? "conversations" : type === "knowledge" ? "knowledge" : `${type}s`}/${row._id}` }));
  }));
  const rows = batches.flat().sort((a, b) => (req.query.sortDir === "asc" ? 1 : -1) * (new Date(a.updatedAt) - new Date(b.updatedAt)));
  const total = req.query.type ? counts[req.query.type] || 0 : Object.values(counts).reduce((sum, n) => sum + n, 0);
  ok(res, rows.slice(skip, skip + limit), "History fetched", { meta: { total, page, pages: Math.ceil(total / limit) || 1, counts, eventsToday } });
});

/** Dashboard counts and review queues are independent of the current list page. */
export const workspaceSummary = catchAsync(async (req, res) => {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const month = new Date(today.getFullYear(), today.getMonth(), 1);
  const [investigations, actions, completedThisMonth, completedToday, queue] = await Promise.all([
    NvInvestigation.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    NvAction.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]),
    NvInvestigation.countDocuments({ status: "completed", updatedAt: { $gte: month } }),
    NvAction.countDocuments({ status: "executed", executedAt: { $gte: today } }),
    NvAction.find({ status: "pending_approval" }).sort({ createdAt: -1 }).limit(5).select("title subjectName requestedBy approval_id description").lean(),
  ]);
  let signals = [];
  try { await assertPermission(req.user, "devops.read"); signals = await NvIncident.find({ status: { $ne: "resolved" } }).sort({ createdAt: -1 }).limit(4).select("title severity status").lean(); }
  catch (error) { if (error.statusCode !== 403) throw error; }
  ok(res, { investigations: { ...Object.fromEntries(investigations.map(row => [row._id, row.n])), completedThisMonth }, actions: { ...Object.fromEntries(actions.map(row => [row._id, row.n])), completedToday }, queue, signals }, "Kora workspace summary");
});

export const actionsSummary = catchAsync(async (req, res) => {
  const rows = await NvAction.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]);
  ok(res, Object.fromEntries(rows.map((r) => [r._id, r.n])), "Action summary");
});
