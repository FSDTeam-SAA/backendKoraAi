import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, daysAgo } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { askKora } from "../utils/novyaKoraAI.js";
import { NvService, NvIncident, NvTrace, NvEnvironment, NvRelease, NvDeployment, NvCodeReview } from "../model/novyaDevops.model.js";
import { NvLiveEvent } from "../model/novyaLive.model.js";
import { pushLiveEvent } from "./novyaLive.controller.js";

// ═════════ Services / System Health ═════════
const serviceCrud = makeCrud(NvService, { label: "Service", searchFields: ["name", "provider"], filterFields: ["status", "kind", "provider"], beforeCreate: (b) => { if (typeof b.name !== "string" || !b.name.trim()) throw new AppError(400, "Service name is required"); return { ...b, slug: b.slug || b.name.trim().toLowerCase().replace(/\W+/g, "-") }; } });
export const serviceList = serviceCrud.list; export const serviceCreate = serviceCrud.create; export const serviceUpdate = serviceCrud.update; export const serviceDelete = serviceCrud.remove; export const serviceGet = serviceCrud.get;

/** POST /devops/services/:id/status — set/ingest status; creates a live alert on degradation */
export const serviceSetStatus = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const s = await NvService.findById(req.params.id);
  if (!s) throw new AppError(404, "Service not found");
  const prev = s.status;
  ["status", "latencyMs", "errorRate", "uptime30d", "version"].forEach((k) => req.body[k] !== undefined && (s[k] = req.body[k]));
  s.lastCheckAt = new Date();
  s.samples.push({ at:s.lastCheckAt,latencyMs:s.latencyMs,errorRate:s.errorRate });
  if (s.samples.length > 120) s.samples = s.samples.slice(-120);
  await s.save();
  if (prev !== s.status && s.status !== "operational") await pushLiveEvent({ kind: "alert", text: `${s.name} ${s.status}${s.latencyMs ? ` · ${s.latencyMs} ms` : ""}`, status: "review", meta: { service: s.slug } });
  ok(res, s, "Service status updated");
});
export const testFailover = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const s = await NvService.findById(req.params.id);
  if (!s) throw new AppError(404, "Service not found");
  if (!s.failover?.enabled) throw new AppError(400, "Failover is not configured for this service");
  throw new AppError(503,"Failover needs a configured provider adapter and observed result; recording a timestamp is not a test");
  await logAudit(req, { action: "Failover test recorded", category: "system", entityType: "NvService", entityId: s._id, entityName: s.name });
  ok(res, { tested: true, target: s.failover.target, at: s.failover.lastTestedAt }, "Failover test recorded");
});
export const systemHealth = catchAsync(async (req, res) => {
  const [services, incidents, deploys] = await Promise.all([NvService.find().sort({ name: 1 }).lean(), NvIncident.find({ status: { $ne: "resolved" } }).sort({ startedAt: -1 }).lean(), NvDeployment.find().sort({ createdAt: -1 }).limit(5).populate("environment_id", "name").lean()]);
  const worst = !services.length ? "no telemetry" : services.some((s) => s.status === "outage") ? "outage" : services.some((s) => s.status === "degraded") ? "degraded" : "operational";
  const measured = services.filter(s => s.lastCheckAt && Number.isFinite(s.uptime30d));
  const pulse = services.flatMap(s => (s.samples || []).map(p => ({ ...p, service:s.name }))).filter(p=>p.at>=new Date(Date.now()-3600000)).sort((a,b)=>new Date(a.at)-new Date(b.at));
  ok(res, { status: worst, services, pulse, openIncidents: incidents, recentDeployments: deploys, avgUptime: measured.length ? Math.round((measured.reduce((s, x) => s + x.uptime30d, 0) / measured.length) * 100) / 100 : null }, "System health");
});

// ═════════ Incidents ═════════
const incidentCrud = makeCrud(NvIncident, { label: "Incident", searchFields: ["title", "inc_code"], filterFields: ["status", "severity"], codeField: "inc_code", codePrefix: "INC", populate: [{ path: "services", select: "name status" }, { path: "commander_id", select: "name" }],
  beforeCreate: (b, req) => ({ ...b, commander_id: b.commander_id || req.user._id, timeline: [{ text: "Incident opened", by: req.user.name, kind: "opened" }] }), afterCreate: (d) => pushLiveEvent({ kind: "alert", text: `${d.inc_code}: ${d.title}`, status: "review", ref: { model: "NvIncident", id: d._id } }) });
export const incidentList = incidentCrud.list; export const incidentGet = incidentCrud.get; export const incidentCreate = incidentCrud.create; export const incidentUpdate = incidentCrud.update;
export const incidentUpdateStatus = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const i = await NvIncident.findById(req.params.id);
  if (!i) throw new AppError(404, "Incident not found");
  const { status, text } = req.body;
  if (status) { i.status = status; if (status === "resolved") i.resolvedAt = new Date(); }
  i.timeline.push({ text: text || `Status: ${status}`, by: req.user.name, kind: status || "update" });
  if (req.body.rootCause) i.rootCause = req.body.rootCause;
  await i.save();
  ok(res, i, "Incident updated");
});
export const incidentPostmortem = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const i = await NvIncident.findById(req.params.id).lean();
  if (!i) throw new AppError(404, "Incident not found");
  if (req.body.generate) { const r = await askKora({ prompt: "Draft a blameless postmortem: summary, timeline highlights, root cause, follow-up actions (bullets).", context: JSON.stringify({ title: i.title, severity: i.severity, impact: i.impact, rootCause: i.rootCause, timeline: i.timeline }) }); return ok(res, { draft: r.text }, "Postmortem draft"); }
  const upd = await NvIncident.findByIdAndUpdate(req.params.id, { postmortem: { summary: req.body.summary, actions: req.body.actions || [], publishedAt: new Date() } }, { returnDocument: 'after' });
  ok(res, upd, "Postmortem saved");
});

// ═════════ Traces / observability ═════════
export const traceList = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["trace_id", "name", "rootService"]) }; ["status", "environment", "org_id", "hostService"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const { data, meta } = await paginate(NvTrace, filter, req.query, { sortBy: "startedAt", select: "-spans -logs", populate: [{ path: "org_id", select: "name" }] });
  ok(res, data, "Traces", { meta });
});
export const traceGet = catchAsync(async (req, res) => {
  const t = await NvTrace.findOne({ $or: [{ trace_id: req.params.id }, ...(/^[a-f\d]{24}$/i.test(req.params.id) ? [{ _id: req.params.id }] : [])] }).populate("org_id", "name org_code").populate("incident_id", "inc_code title");
  if (!t) throw new AppError(404, "Trace not found");
  const critical = [...t.spans].sort((a, b) => b.durationMs - a.durationMs)[0];
  ok(res, { ...t.toObject(), criticalPath: critical ? `${critical.service} · ${critical.operation} (${critical.durationMs} ms)` : null }, "Trace");
});
/** POST /devops/traces — ingestion endpoint for the platform's tracing pipeline (also used for tests) */
export const traceIngest = catchAsync(async (req, res) => {
  if (typeof req.body.name !== "string" || !req.body.name.trim()) throw new AppError(400, "Trace name is required");
  const t = await NvTrace.create({ ...req.body, trace_id: req.body.trace_id || `trace_${genCode("T").slice(2).toLowerCase()}`, status: req.body.status || (req.body.spans?.some((s) => s.status === "error") ? "error" : "ok") });
  created(res, t, "Trace ingested");
});
export const traceLinkIncident = catchAsync(async (req, res) => {
  assertId(req.body.incident_id, "incident_id");
  const t = await NvTrace.findOneAndUpdate({ trace_id: req.params.id }, { incident_id: req.body.incident_id }, { returnDocument: 'after' });
  if (!t) throw new AppError(404, "Trace not found");
  await NvIncident.findByIdAndUpdate(req.body.incident_id, { $addToSet: { trace_ids: t.trace_id } });
  ok(res, t, "Trace linked");
});
export const observabilityOverview = catchAsync(async (req, res) => {
  const since = daysAgo(1);
  const [total, errors, slow, p] = await Promise.all([NvTrace.countDocuments({ startedAt: { $gte: since } }), NvTrace.countDocuments({ startedAt: { $gte: since }, status: "error" }), NvTrace.countDocuments({ startedAt: { $gte: since }, status: "slow" }), NvTrace.find({ startedAt: { $gte: since } }).select("durationMs").sort({ durationMs: 1 }).lean()]);
  const pct = (q) => p.length ? p[Math.min(p.length - 1, Math.floor(q * p.length))].durationMs : 0;
  ok(res, { traces24h: total, errors, slow, errorRatePct: total ? Math.round((errors / total) * 1000) / 10 : 0, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99) }, "Observability overview");
});

// ═════════ Environments, releases, deployments ═════════
const envCrud = makeCrud(NvEnvironment, { label: "Environment", searchFields: ["name"], populate: [{ path: "currentRelease_id", select: "version" }] });
export const envList = envCrud.list; export const envCreate = envCrud.create; export const envUpdate = envCrud.update;
export const envGet = envCrud.get;
/** Variables: only key names + metadata are stored; secret values live in your secret manager */
export const envSetVariable = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { key, isSecret = true, storedIn = "vault" } = req.body;
  if (!key) throw new AppError(400, "key is required");
  const e = await NvEnvironment.findById(req.params.id);
  if (!e) throw new AppError(404, "Environment not found");
  if (e.protected && req.user.role !== "admin") throw new AppError(403, "Protected environment");
  const v = e.variables.find((x) => x.key === key);
  if (v) Object.assign(v, { isSecret, storedIn, updatedAt: new Date(), updatedBy: req.user._id }); else e.variables.push({ key, isSecret, storedIn, updatedAt: new Date(), updatedBy: req.user._id });
  await e.save();
  await logAudit(req, { action: "Environment variable registered", category: "system", entityType: "NvEnvironment", entityId: e._id, entityName: `${e.name}:${key}` });
  ok(res, e.variables, "Variable saved");
});
const releaseCrud = makeCrud(NvRelease, { label: "Release", searchFields: ["version", "title"], filterFields: ["status"], beforeCreate: (b, req) => ({ ...b, createdBy: req.user._id }) });
export const releaseList = releaseCrud.list; export const releaseGet = releaseCrud.get; export const releaseCreate = releaseCrud.create; export const releaseUpdate = releaseCrud.update;
const deployCrud = makeCrud(NvDeployment, { label: "Deployment", filterFields: ["status", "environment_id", "release_id"], populate: [{ path: "environment_id", select: "name slug" }, { path: "release_id", select: "version title" }], audit: false });
export const deployList = deployCrud.list; export const deployGet = deployCrud.get;
/** POST /devops/deployments { release_id, environment_id } — records a deployment run (hook your CI/CD to call /status) */
export const deployCreate = catchAsync(async (req, res) => {
  const { release_id, environment_id, commit } = req.body;
  assertId(release_id, "release_id"); assertId(environment_id, "environment_id");
  const [rel, env, review] = await Promise.all([NvRelease.findById(release_id), NvEnvironment.findById(environment_id), NvCodeReview.findOne({ readyToDeploy: false, status: { $in: ["changes_requested"] } })]);
  if (!rel || !env) throw new AppError(404, "Release or environment not found");
  if(env.protected){
    const approval=await import('../model/novyaOps.model.js').then(m=>m.NvApproval.findOne({_id:req.body.approval_id,status:'approved',requestedBy_id:{$ne:req.user._id}}));
    if(!approval||approval.executor?.kind!=='deploy_release'||String(approval.executor.params?.release_id)!==String(rel._id)||String(approval.executor.params?.environment_id)!==String(env._id)||approval.executor.params?.commit!==(commit||rel.commit))throw new AppError(403,'Exact artifact, environment and independent deployment approval required');
  }
  const d = await NvDeployment.create({ deploy_code: genCode("DEP"), release_id, environment_id, version: rel.version, commit: commit || rel.commit, status: "queued", deployedBy: req.user._id, steps: ["Build", "Test", "Deploy", "Smoke test"].map((name) => ({ name })), startedAt: new Date() });
  await logAudit(req, { action: `Deployment ${rel.version} → ${env.name}`, category: "system", entityType: "NvDeployment", entityId: d._id, entityName: d.deploy_code });
  created(res, d, "Deployment queued");
});
export const deployUpdateStatus = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const d = await NvDeployment.findById(req.params.id);
  if (!d) throw new AppError(404, "Deployment not found");
  const { status, step, stepStatus, log } = req.body;
  if (step) { const s = d.steps.find((x) => x.name === step); if (s) { s.status = stepStatus || "done"; s.at = new Date(); } }
  if (log) d.log.push(log);
  if (status) { d.status = status; if (["succeeded", "failed", "rolled_back"].includes(status)) d.finishedAt = new Date(); }
  await d.save();
  if (d.status === "succeeded") { await NvEnvironment.findByIdAndUpdate(d.environment_id, { currentRelease_id: d.release_id }); /* Release completion requires separate rollout verification. */ await pushLiveEvent({ kind: "team", text: `Deployment completed · ${d.version}`, status: "completed" }); }
  if (d.status === "failed") await pushLiveEvent({ kind: "alert", text: `Deployment failed · ${d.version}`, status: "review" });
  ok(res, d, "Deployment updated");
});
export const deployRollback = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const d = await NvDeployment.findById(req.params.id);
  if (!d) throw new AppError(404, "Deployment not found");
  const prev = await NvDeployment.findOne({ environment_id: d.environment_id, status: "succeeded", _id: { $ne: d._id }, createdAt: { $lt: d.createdAt } }).sort({ createdAt: -1 });
  if (!prev) throw new AppError(400, "No previous successful deployment to roll back to");
  const rb = await NvDeployment.create({ deploy_code: genCode("DEP"), release_id: prev.release_id, environment_id: d.environment_id, version: prev.version, status: "queued", trigger: "rollback", rollbackOf: d._id, deployedBy: req.user._id, startedAt: new Date(), steps: ["Deploy", "Smoke test"].map((name) => ({ name })) });
  // Original deployment remains unchanged until signed rollback success is observed.
  await logAudit(req, { action: `Rollback to ${prev.version}`, category: "system", entityType: "NvDeployment", entityId: rb._id, entityName: rb.deploy_code });
  created(res, rb, "Rollback queued");
});

// ═════════ Code studio / review ═════════
const reviewCrud = makeCrud(NvCodeReview, { label: "Code review", searchFields: ["title", "repo", "branch"], filterFields: ["status", "repo"] });
export const reviewList = reviewCrud.list; export const reviewGet = reviewCrud.get; export const reviewCreate = reviewCrud.create; export const reviewUpdate = reviewCrud.update;
export const reviewAi = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const r = await NvCodeReview.findById(req.params.id);
  if (!r) throw new AppError(404, "Review not found");
  const out = await askKora({ prompt: "Summarize risk of this change in 4 lines and whether it is ready to deploy.", context: JSON.stringify({ title: r.title, checks: r.checks, tests: r.tests, findings: r.findings }) });
  r.aiSummary = out.text;
  r.readyToDeploy = r.tests.failed === 0 && !r.findings.some((f) => f.severity === "high") && r.checks.every((c) => ["passed", "success"].includes(c.status));
  await r.save();
  ok(res, r, "Review analysed");
});
export const devopsOverview = catchAsync(async (req, res) => {
  const [inc, svc, dep, rel] = await Promise.all([NvIncident.countDocuments({ status: { $ne: "resolved" } }), NvService.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]), NvDeployment.aggregate([{ $match: { createdAt: { $gte: daysAgo(30) } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]), NvRelease.findOne({ status: "released" }).sort({ releasedAt: -1 }).select("version releasedAt").lean()]);
  const d = Object.fromEntries(dep.map((x) => [x._id, x.n]));
  ok(res, { openIncidents: inc, services: Object.fromEntries(svc.map((x) => [x._id, x.n])), deployments30d: d, deploySuccessPct: (d.succeeded || 0) + (d.failed || 0) ? Math.round(((d.succeeded || 0) / ((d.succeeded || 0) + (d.failed || 0))) * 1000) / 10 : 100, latestRelease: rel }, "DevOps overview");
});
