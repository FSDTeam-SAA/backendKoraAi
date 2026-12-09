import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, daysAgo } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { NvApproval, NvTask, NvWorkflowTemplate, NvWorkflowRun } from "../model/novyaOps.model.js";
import { createApproval, decideApproval } from "../utils/novyaApprovals.js";
import { getExecutor, previewExecutor } from "../utils/novyaExecutors.js";
import { askKora } from "../utils/novyaKoraAI.js";
import { workflowCatalog, builtInWorkflow } from "../utils/novyaWorkflowCatalog.js";
import { canManageTeamTasks, validateTask, validateAssignee } from "../utils/novyaTasks.js";
import { assertPermission } from "../utils/novyaPermissions.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";

// ═════════ Approvals ═════════
export const listApprovals = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["title", "entityName", "apr_code", "requesterName"]) };
  ["status", "type", "priority", "source"].forEach((k) => req.query[k] && (filter[k] = req.query[k].includes(",") ? { $in: req.query[k].split(",") } : req.query[k]));
  if (req.query.tab === "approved") filter.status = { $in: ["approved", "executed"] };
  const { data, meta } = await paginate(NvApproval, filter, req.query, { sortBy: req.query.sortBy || "createdAt" });
  const [pending, approved, rejected] = await Promise.all([NvApproval.countDocuments({ status: "pending" }), NvApproval.countDocuments({ status: { $in: ["approved", "executed"] } }), NvApproval.countDocuments({ status: "rejected" })]);
  ok(res, data, "Approvals fetched", { meta: { ...meta, tabs: { pending, approved, rejected } } });
});

export const approvalOverview = catchAsync(async (req, res) => {
  const [byPriority, byType, recent, decided, todayCount] = await Promise.all([
    NvApproval.aggregate([{ $match: { status: "pending" } }, { $group: { _id: "$priority", n: { $sum: 1 } } }]),
    NvApproval.aggregate([{ $match: { status: "pending" } }, { $group: { _id: "$type", n: { $sum: 1 } } }]),
    // decision.at lives inside a JSON column that Postgres cannot sort on: take the latest updated, order in JS
    NvApproval.find({ status: { $ne: "pending" } }).sort({ updatedAt: -1 }).limit(50).lean()
      .then((rows) => rows.sort((a, b) => new Date(b.decision?.at || b.updatedAt) - new Date(a.decision?.at || a.updatedAt)).slice(0, 5)),
    NvApproval.find({ "decision.at": { $gte: daysAgo(30) } }).select("status decision.at createdAt").lean(),
    NvApproval.countDocuments({ createdAt: { $gte: new Date(new Date().setHours(0, 0, 0, 0)) } }),
  ]);
  const approved = decided.filter((d) => ["approved", "executed"].includes(d.status)).length;
  const avgMs = decided.length ? decided.reduce((s, d) => s + (new Date(d.decision?.at) - new Date(d.createdAt)), 0) / decided.length : 0;
  ok(res, { byPriority, byType, recent, approvalRatePct: decided.length ? Math.round((approved / decided.length) * 1000) / 10 : 0, avgResponseHours: decided.length ? Math.round((avgMs / 3600000) * 10) / 10 : null, requestsToday: todayCount }, "Approval overview");
});

export const getApproval = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const a = await NvApproval.findById(req.params.id).populate("org_id", "name org_code").populate("requestedBy_id", "name email").populate("decision.by", "name");
  if (!a) throw new AppError(404, "Approval not found");
  let impact = null;
  if (a.status === "pending" && a.executor?.kind) impact = await previewExecutor(a.executor.kind, a.executor.params || {}).catch((e) => ({ error: e.message }));
  ok(res, { ...a.toObject(), impact }, "Approval fetched");
});

export const createApprovalReq = catchAsync(async (req, res) => {
  const { type, title, description, entityType, entity_id, entityName, org_id, priority, executor, dueAt } = req.body;
  if (!title) throw new AppError(400, "title is required");
  if (executor?.kind) getExecutor(executor.kind); // validates kind
  const a = await createApproval({ type, title, description, entityType, entity_id, entityName, org_id, priority, executor, dueAt, user: req.user });
  await logAudit(req, { action: "Approval requested", category: "access", entityType: "NvApproval", entityId: a._id, entityName: title });
  created(res, a, "Approval created");
});

/** POST /novya/approvals/:id/decision { decision: "approve"|"reject", note } */
export const decide = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const a = await NvApproval.findById(req.params.id);
  if (!a) throw new AppError(404, "Approval not found");
  const out = await decideApproval(a, { decision: req.body.decision, note: req.body.note, user: req.user, req });
  await logAudit(req, { action: `Approval ${out.status}`, category: "access", entityType: "NvApproval", entityId: a._id, entityName: a.title, meta: out.execution });
  ok(res, out, `Approval ${out.status}`);
});

/** POST /novya/approvals/bulk { ids:[], decision } */
export const bulkDecide = catchAsync(async (req, res) => {
  const { ids = [], decision } = req.body;
  if(!["approve","reject"].includes(decision))throw new AppError(400,"Decision must be approve or reject");
  if(!Array.isArray(ids)||!ids.length||ids.length>50)throw new AppError(400,"Select between 1 and 50 requests");
  ids.forEach(id=>assertId(id));
  const results = [];
  for (const id of ids) {
    try { const a = await NvApproval.findById(id); if (a) results.push({ id, status: (await decideApproval(a, { decision, user: req.user, req })).status }); }
    catch (e) { results.push({ id, error: e.message }); }
  }
  await logAudit(req,{action:`Bulk approval decision: ${decision}`,category:"access",entityType:"NvApproval",meta:{results}});
  ok(res, results, "Bulk decision processed");
});

/** POST /novya/approvals/:id/ask-kora { question } — Kora explains risk/impact (voice popup & chat slide-in) */
export const askKoraAboutApproval = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const a = await NvApproval.findById(req.params.id).lean();
  if (!a) throw new AppError(404, "Approval not found");
  const impact = a.executor?.kind ? await previewExecutor(a.executor.kind, a.executor.params || {}).catch(() => null) : null;
  const r = await askKora({ prompt: req.body.question || "Summarize this request, its risk and your recommendation.", context: JSON.stringify({ approval: { title: a.title, type: a.type, priority: a.priority, risk: a.risk, entity: a.entityName }, impact }) });
  ok(res, { answer: r.text }, "Kora answered");
});

// ═════════ Tasks ═════════
const taskCrud = makeCrud(NvTask, {
  label: "Task", searchFields: ["title", "description", "task_code"], filterFields: ["status", "priority", "assignee_id", "org_id"], codeField: "task_code", codePrefix: "TSK",
  populate: [{ path: "assignee_id", select: "name email" }],
  allowed: ["title","description","status","priority","assignee_id","dueDate","labels","subtasks","links"],
  scope: req=>req.teamTaskManager?{}:{assignee_id:req.user._id},
  beforeCreate: async (b, req) => { validateTask(b); return {...b,source:"manual",assignedBy:req.user._id,assignee_id:await validateAssignee(b,req),completedAt:b.status==="done"?new Date():undefined}; },
  beforeUpdate: async (b, doc, req) => { validateTask(b); if(b.assignee_id!==undefined)await validateAssignee(b,req,doc); return b.status!==undefined?{...b,completedAt:b.status==="done"?(doc.completedAt||new Date()):null}:b; },
});
const taskHandler = handler => catchAsync(async(req,res,next)=>{req.teamTaskManager=await canManageTeamTasks(req.user);return handler(req,res,next);});
export const taskList = taskHandler(taskCrud.list); export const taskGet = taskHandler(taskCrud.get); export const taskCreate = taskCrud.create; export const taskUpdate = taskHandler(taskCrud.update); export const taskDelete = taskHandler(taskCrud.remove);

export const myTasks = catchAsync(async (req, res) => {
  const filter = { assignee_id: req.user._id, ...(req.query.status ? { status: req.query.status } : {}) };
  const { data, meta } = await paginate(NvTask, filter, { limit: 100, ...req.query }, { sortBy: "dueDate", sortDir: "asc" });
  const counts = await NvTask.aggregate([{ $match: { assignee_id: req.user._id } }, { $group: { _id: "$status", n: { $sum: 1 } } }]);
  const todayStart=new Date();todayStart.setHours(0,0,0,0);const todayEnd=new Date(todayStart);todayEnd.setDate(todayEnd.getDate()+1);
  const [dueToday,overdue]=await Promise.all([NvTask.countDocuments({assignee_id:req.user._id,status:{$ne:"done"},dueDate:{$gte:todayStart,$lt:todayEnd}}),NvTask.countDocuments({assignee_id:req.user._id,status:{$ne:"done"},dueDate:{$lt:new Date(),$ne:null}})]);
  ok(res, data, "My tasks", { meta: { ...meta, counts: Object.fromEntries(counts.map((c) => [c._id, c.n])), dueToday, overdue } });
});

export const teamTasks = catchAsync(async (req, res) => {
  await assertPermission(req.user,"tasks.team.read","tasks.team.write","team.read","team.write");
  const from = req.query.from ? new Date(req.query.from) : daysAgo(7); const to = req.query.to ? new Date(req.query.to) : new Date(Date.now() + 7 * 86400000);
  if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||to<=from||to-from>366*86400000)throw new AppError(400,"A valid team task date range is required");
  const members=await NvTeamMember.find({status:{$in:["active","invited","on_leave"]},...(req.query.department_id?{department_id:req.query.department_id}:{})}).populate("role_id","name slug").select("user_id name title role_id department_id").lean();
  const visible=members.filter(member=>req.query.view!=="leaders"||/lead|manager|head|director/i.test(`${member.title} ${member.role_id?.name??""}`));
  const filter={dueDate:{$gte:from,$lt:to}};
  if(req.query.view==="leaders"||req.query.department_id)filter.assignee_id={$in:visible.map(member=>member.user_id).filter(Boolean)};
  const rows = await NvTask.find(filter).populate("assignee_id", "name").lean();
  const by = {};
  visible.forEach(member=>{if(member.user_id)by[String(member.user_id)]=[];});
  rows.forEach((t) => { const k = String(t.assignee_id?._id||"unassigned"); (by[k] ||= []).push(t); });
  const workload = await NvTask.aggregate([{ $match: { status: { $ne: "done" } } }, { $group: { _id: "$assignee_id", open: { $sum: 1 }, overdue: { $sum: { $cond: [{ $and: [{ $ne: ["$dueDate", null] }, { $lt: ["$dueDate", new Date()] }] }, 1, 0] } } } }, { $lookup: { from: "users", localField: "_id", foreignField: "_id", as: "u" } }]);
  ok(res, { byAssignee: by, members:visible.map(member=>({user_id:member.user_id,name:member.name,title:member.title})),workload: workload.map((w) => ({ user_id: w._id, name: w.u[0]?.name || "Unassigned", open: w.open, overdue: w.overdue })) }, "Team tasks");
});

export const addTaskComment = catchAsync(async (req, res) => {
  assertId(req.params.id);
  if(!req.body.text?.trim())throw new AppError(400,"Comment text is required");
  const scope=await canManageTeamTasks(req.user)?{}:{assignee_id:req.user._id};
  const t = await NvTask.findOneAndUpdate({_id:req.params.id,...scope}, { $push: { comments: { author_id: req.user._id, authorName: req.user.name, text: req.body.text.trim() } } }, { returnDocument: 'after' });
  if (!t) throw new AppError(404, "Task not found");
  ok(res, t, "Comment added");
});

// ═════════ Workflows (guided runner) ═════════
export const listTemplates = catchAsync(async (req, res) => {
  const filter = { active: true, ...(req.query.category ? { category: req.query.category } : {}) };
  const persisted = await NvWorkflowTemplate.find().lean();
  const overridden = new Set(persisted.map(t => t.key));
  const rows = [...persisted, ...workflowCatalog.filter(t => !overridden.has(t.key))].filter(t => t.active && (!req.query.category || t.category === req.query.category)).sort((a,b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
  const grouped = rows.reduce((a, t) => ((a[t.category] ||= []).push(t), a), {});
  ok(res, { templates: rows, grouped }, "Workflow library");
});
export const templateCrud = makeCrud(NvWorkflowTemplate, { label: "Workflow template", searchFields: ["name", "key"], filterFields: ["category"] });

/** POST /novya/workflows/runs { template_key, input } → creates a draft run + impact preview (step 2: "Review impact") */
export const startRun = catchAsync(async (req, res) => {
  const { template_key, input = {}, note } = req.body;
  const persisted = await NvWorkflowTemplate.findOne({ key: template_key });
  const tpl = persisted || builtInWorkflow(template_key);
  if (tpl && !tpl.active) throw new AppError(404, "Workflow template is inactive");
  if (!tpl) throw new AppError(404, "Workflow template not found");
  const missing = (tpl.fields || []).filter((f) => f.required && (input[f.name] === undefined || input[f.name] === "")).map((f) => f.name);
  if (missing.length) throw new AppError(400, `Missing required fields: ${missing.join(", ")}`);
  const impact = await previewExecutor(tpl.executor, input);
  const run = await NvWorkflowRun.create({ run_code: genCode("RUN"), template_key, name: tpl.name, input, impact, note, status: "review", currentStep: 2, initiatedBy: req.user._id });
  created(res, run, "Workflow ready for review");
});

export const updateRun = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const run = await NvWorkflowRun.findById(req.params.id);
  if (!run) throw new AppError(404, "Run not found");
  if(String(run.initiatedBy)!==String(req.user._id))throw new AppError(403,"Only the workflow initiator can change its inputs");
  if (!["draft", "review"].includes(run.status)) throw new AppError(400, `Run is ${run.status}`);
  const tpl = await NvWorkflowTemplate.findOne({ key: run.template_key }) || builtInWorkflow(run.template_key);
  if (!tpl?.active) throw new AppError(404, "Workflow template is unavailable");
  if (req.body.input) { run.input = { ...run.input, ...req.body.input }; run.impact = await previewExecutor(tpl.executor, run.input); run.markModified("input"); }
  if (req.body.note !== undefined) run.note = req.body.note;
  const updated=await NvWorkflowRun.findOneAndUpdate({_id:run._id,initiatedBy:req.user._id,status:{$in:["draft","review"]}},{$set:{input:run.input,impact:run.impact,note:run.note}},{returnDocument: 'after'});
  if(!updated)throw new AppError(409,"This run was confirmed while you were editing");
  ok(res, updated, "Run updated (draft saved)");
});

/** POST /novya/workflows/runs/:id/confirm — step 3. Executes now, or creates an Approval when the template requires it */
export const confirmRun = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const run = await NvWorkflowRun.findById(req.params.id);
  if (!run) throw new AppError(404, "Run not found");
  if(String(run.initiatedBy)!==String(req.user._id))throw new AppError(403,"Only the workflow initiator can confirm this run");
  if (!["draft", "review"].includes(run.status)) throw new AppError(400, `Run already ${run.status}`);
  const tpl = await NvWorkflowTemplate.findOne({ key: run.template_key }) || builtInWorkflow(run.template_key);
  if (!tpl?.active) throw new AppError(404, "Workflow template is unavailable");
  const executor = { kind: tpl.executor, params: { ...run.input, reason: run.input.reason || run.note } };
  run.impact=await previewExecutor(executor.kind,executor.params);
  const claim=await NvWorkflowRun.updateOne({_id:run._id,status:{$in:["draft","review"]}},{$set:{status:"running",currentStep:3}});
  if(!claim.matchedCount)throw new AppError(409,"Another request has already confirmed this workflow");
  run.currentStep = 3;
  if (tpl.requiresApproval || getExecutor(tpl.executor).requiresApproval || getExecutor(tpl.executor).risk === "high") {
    let approval;
    try { approval = await createApproval({ type: "workflow", title: tpl.name, description: run.note, entityType: "NvWorkflowRun", entity_id: run._id, user: req.user, source: "workflow", executor, run_id: run._id, priority: getExecutor(tpl.executor).risk === "high" ? "high" : "medium" }); }
    catch(error){run.status="failed";run.error=error.message;await run.save();throw error;}
    run.status = "awaiting_approval"; run.approval_id = approval._id;
  } else {
    run.status = "running"; await run.save();
    try { run.result = await getExecutor(tpl.executor).execute(executor.params, { userId: req.user._id, req }); run.status = "completed"; run.completedAt = new Date(); }
    catch (e) { run.status = "failed"; run.error = e.message; }
  }
  await run.save();
  await logAudit(req, { action: `Workflow ${tpl.name}: ${run.status}`, category: "access", entityType: "NvWorkflowRun", entityId: run._id, entityName: tpl.name, meta: { input: run.input } });
  ok(res, run, `Workflow ${run.status}`);
});

export const cancelRun = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const current=await NvWorkflowRun.findOne({_id:req.params.id,initiatedBy:req.user._id});
  if(!current)throw new AppError(404,"Your workflow run was not found");
  if(current.status==="awaiting_approval"&&current.approval_id){
    const cancelled=await NvApproval.updateOne({_id:current.approval_id,status:"pending"},{$set:{status:"cancelled"}});
    if(!cancelled.matchedCount)throw new AppError(409,"The approval has already been decided; the run cannot be cancelled");
  }
  const run = await NvWorkflowRun.findOneAndUpdate({ _id: req.params.id,initiatedBy:req.user._id,status: { $in: ["draft", "review", "awaiting_approval"] } }, { status: "cancelled" }, { returnDocument: 'after' });
  if (!run) throw new AppError(400, "Run cannot be cancelled");
  ok(res, run, "Run cancelled");
});

export const listRuns = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["name", "run_code"]) };
  ["status", "template_key"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const { data, meta } = await paginate(NvWorkflowRun, filter, req.query);
  ok(res, data, "Workflow runs", { meta });
});
export const getRun = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const run = await NvWorkflowRun.findById(req.params.id).populate("approval_id", "apr_code status");
  if (!run) throw new AppError(404, "Run not found");
  ok(res, run, "Run fetched");
});

export const workflowInsights = catchAsync(async (req, res) => {
  const since = daysAgo(30);
  const [today, pending, runs] = await Promise.all([
    NvWorkflowRun.countDocuments({ createdAt: { $gte: new Date(new Date().setHours(0, 0, 0, 0)) } }),
    NvApproval.countDocuments({ status: "pending", type: "workflow" }),
    NvWorkflowRun.find({ createdAt: { $gte: since }, status: { $in: ["completed", "failed"] } }).select("status createdAt completedAt").lean(),
  ]);
  const okRuns = runs.filter((r) => r.status === "completed");
  const avgMs = okRuns.length ? okRuns.reduce((s, r) => s + (new Date(r.completedAt) - new Date(r.createdAt)), 0) / okRuns.length : 0;
  ok(res, { startedToday: today, pendingApprovals: pending, successRatePct: runs.length ? Math.round((okRuns.length / runs.length) * 1000) / 10 : null, avgCompletionSec: okRuns.length?Math.round(avgMs / 1000):null }, "Workflow insights");
});
