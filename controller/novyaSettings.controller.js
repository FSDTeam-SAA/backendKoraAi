import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, daysAgo, dateRange, snapshot } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { crypto_ } from "../utils/novyaSecurity.js";
import { NvSettings, NvApiKey, NvWebhook, NvIntegration, NvPrivacyRequest, NvAudit } from "../model/novyaSettings.model.js";
import { NvConversation } from "../model/novyaKora.model.js";

import { mergeSettings, validateSettings } from "../utils/novyaSettings.js";
import { newId } from "../utils/pg/ids.js";

const SECTIONS = ["general", "company", "branding", "security", "notifications", "kora", "data", "advanced"];
const getDoc = async () => (await NvSettings.findOne({ key: "global" })) || (await NvSettings.create({ key: "global" }));
// Nested arrays saved before a field existed come back missing; the bridge also gives them no sub-document helpers.
const list = (owner, key) => (Array.isArray(owner[key]) ? owner[key] : (owner[key] = []));
const sub = (arr, id) => arr.find((x) => x && String(x._id) === String(id)) ?? null;
const drop = (arr, el) => arr.splice(arr.indexOf(el), 1);

export const getSettings = catchAsync(async (req, res) => ok(res, await getDoc(), "Settings"));
export const getSection = catchAsync(async (req, res) => {
  if (!SECTIONS.includes(req.params.section)) throw new AppError(404, "Unknown settings section");
  const d = await getDoc();
  ok(res, d[req.params.section], "Settings section");
});

/** PUT /settings/:section — deep-merges the provided keys; every change is audited with before/after */
export const updateSection = catchAsync(async (req, res) => {
  const { section } = req.params;
  if (!SECTIONS.includes(section)) throw new AppError(404, "Unknown settings section");
  const d = await getDoc();
  const before = snapshot(d)[section];
  const body = mergeSettings({}, req.body);
  if (section === "branding") delete body.domains; // domains are managed through the domains endpoints
  if (section === "security" && d.security.mfaRequired && body.mfaRequired === false && req.query.confirm !== "true") throw new AppError(400, "Disabling MFA requires ?confirm=true");
  if (section === "kora" && body.dataPolicy?.trainOnData === true) throw new AppError(400, "Training on customer data cannot be enabled from the console");
  const merged = mergeSettings(before, body);
  validateSettings(section, merged);
  d.set(section, merged);
  d.lastUpdatedBy = req.user._id;
  await d.save();
  await logAudit(req, { action: `Settings updated: ${section}`, category: section === "security" ? "security" : section === "kora" ? "ai" : "config", entityType: "NvSettings", entityId: d._id, entityName: section, before, after: snapshot(d)[section] });
  ok(res, d[section], "Settings saved");
});
export const resetSection = catchAsync(async (req, res) => {
  const { section } = req.params;
  if (!SECTIONS.includes(section)) throw new AppError(404, "Unknown settings section");
  const d = await getDoc();
  const before = snapshot(d)[section];
  const defaults = snapshot(new NvSettings({ key: "global" }))[section];
  if (section === "branding") defaults.domains = before.domains;
  if (section === "security" && d.security.mfaRequired && req.query.confirm !== "true") throw new AppError(400, "Disabling MFA requires ?confirm=true");
  d.set(section, defaults); d.lastUpdatedBy = req.user._id; await d.save();
  await logAudit(req, { action: `Settings reset to default: ${section}`, category: "config", entityType: "NvSettings", entityName: section, before, after: snapshot(d)[section] });
  ok(res, d[section], "Section reset to defaults");
});

// ═════════ Kora & AI defaults — model routes and budgets ═════════
export const koraRouting = catchAsync(async (req, res) => {
  const d = await getDoc(); const k = d.kora; const routes = list(k, "modelRoutes"); k.policies ??= {};
  const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
  const usedMsgs = await NvConversation.aggregate([{ $match: { updatedAt: { $gte: monthStart } } }, { $project: { n: { $size: "$messages" } } }, { $group: { _id: null, n: { $sum: "$n" } } }]);
  const spent = Number(k.monthlyBudgetUsedEur ?? 0) || (usedMsgs[0]?.n || 0) * (k.policies.perRequestBudgetEur ? Math.min(k.policies.perRequestBudgetEur, 0.02) : 0.01); // estimate until provider usage is wired in
  ok(res, { routes, policies: k.policies, budget: { monthlyEur: k.monthlyBudgetEur, estimatedUsedEur: Math.round(spent * 100) / 100, usedPct: k.monthlyBudgetEur ? Math.round((spent / k.monthlyBudgetEur) * 100) : 0, estimate: true }, warnings: [...(routes.some((r) => r.status !== "healthy") ? ["A model route is degraded or restricted"] : []), ...(spent / (k.monthlyBudgetEur || 1) > 0.8 ? ["Budget above 80%"] : [])] }, "Model routing & budgets");
});
export const addRoute = catchAsync(async (req, res) => {
  const { workload, route, model } = req.body;
  if (!workload || !route) throw new AppError(400, "workload and route are required");
  const d = await getDoc();
  list(d.kora, "modelRoutes").push({ _id: newId(), workload, route, model, region: req.body.region || "EU", status: req.body.status || "healthy", fallbackModel: req.body.fallbackModel });
  await d.save();
  await logAudit(req, { action: "Model route added", category: "ai", entityType: "NvSettings", entityName: workload, after: req.body });
  created(res, d.kora.modelRoutes, "Route added");
});
export const updateRoute = catchAsync(async (req, res) => {
  const d = await getDoc();
  const r = sub(list(d.kora, "modelRoutes"), req.params.routeId);
  if (!r) throw new AppError(404, "Route not found");
  Object.assign(r, req.body); await d.save();
  await logAudit(req, { action: "Model route updated", category: "ai", entityType: "NvSettings", entityName: r.workload, after: req.body });
  ok(res, d.kora.modelRoutes, "Route updated");
});
export const deleteRoute = catchAsync(async (req, res) => {
  const d = await getDoc();
  const r = sub(list(d.kora, "modelRoutes"), req.params.routeId);
  if (!r) throw new AppError(404, "Route not found");
  drop(d.kora.modelRoutes, r); await d.save(); ok(res, d.kora.modelRoutes, "Route removed");
});

// ═════════ Branding domains ═════════
export const addBrandDomain = catchAsync(async (req, res) => {
  const domain = String(req.body.domain || "").toLowerCase().trim();
  if (!/^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain)) throw new AppError(400, "Invalid domain");
  const d = await getDoc();
  if (list(d.branding, "domains").some((x) => x.domain === domain)) throw new AppError(409, "Domain already added");
  const token = `novya-verify-${crypto_.randomToken(12)}`;
  d.branding.domains.push({ _id: newId(), domain, verified: false, verificationToken: token, dnsRecords: [{ type: "TXT", host: `_novya.${domain}`, value: token }] });
  await d.save();
  created(res, d.branding.domains.at(-1), "Domain added — add the TXT record, then verify");
});
export const verifyBrandDomain = catchAsync(async (req, res) => {
  const d = await getDoc();
  const dm = sub(list(d.branding, "domains"), req.params.domainId);
  if (!dm) throw new AppError(404, "Domain not found");
  const { resolveTxt } = await import("dns/promises");
  let good = false;
  try { good = (await resolveTxt(`_novya.${dm.domain}`)).flat().includes(dm.verificationToken); } catch { good = false; }
  dm.verified = good; if (good) dm.verifiedAt = new Date();
  await d.save();
  ok(res, dm, good ? "Domain verified" : "TXT record not found yet");
});
export const removeBrandDomain = catchAsync(async (req, res) => { const d = await getDoc(); const dm = sub(list(d.branding, "domains"), req.params.domainId); if (!dm) throw new AppError(404, "Domain not found"); drop(d.branding.domains, dm); await d.save(); ok(res, d.branding.domains, "Domain removed"); });

// ═════════ API keys (hash only; shown once) ═════════
export const apiKeyList = catchAsync(async (req, res) => { const { data, meta } = await paginate(NvApiKey, req.query.status ? { status: req.query.status } : {}, req.query); ok(res, data, "API keys", { meta }); });
export const apiKeyCreate = catchAsync(async (req, res) => {
  if (!req.body.name) throw new AppError(400, "name is required");
  if (!Array.isArray(req.body.scopes) || !req.body.scopes.length || req.body.scopes.some(scope => typeof scope !== "string" || !/^(?:\*|[a-z][a-z0-9_.:*]*)$/.test(scope))) throw new AppError(400, "At least one valid API scope is required");
  if (req.body.expiresAt && (!Number.isFinite(new Date(req.body.expiresAt).getTime()) || new Date(req.body.expiresAt) <= new Date())) throw new AppError(400, "API key expiry must be in the future");
  const raw = `nvy_${crypto_.randomToken(32)}`;
  const k = await NvApiKey.create({ name: req.body.name, prefix: raw.slice(0, 12), hash: crypto_.sha256(raw), scopes: req.body.scopes || [], expiresAt: req.body.expiresAt, createdBy: req.user._id });
  await logAudit(req, { action: "API key created", category: "security", entityType: "NvApiKey", entityId: k._id, entityName: k.name, meta: { scopes: k.scopes } });
  created(res, { id: k._id, name: k.name, prefix: k.prefix, scopes: k.scopes, expiresAt: k.expiresAt, key: raw, notice: "Copy this key now — it will never be shown again." }, "API key created");
});
export const apiKeyRevoke = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const k = await NvApiKey.findByIdAndUpdate(req.params.id, { status: "revoked", revokedAt: new Date() }, { returnDocument: 'after' });
  if (!k) throw new AppError(404, "API key not found");
  await logAudit(req, { action: "API key revoked", category: "security", entityType: "NvApiKey", entityId: k._id, entityName: k.name });
  ok(res, k, "API key revoked");
});
/** Use as middleware on machine-to-machine routes: Authorization: Bearer nvy_... */
export const verifyApiKey = (scope) => catchAsync(async (req, res, next) => {
  const raw = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!raw.startsWith("nvy_")) throw new AppError(401, "API key required");
  const k = await NvApiKey.findOne({ hash: crypto_.sha256(raw), status: "active" }).select("+hash");
  if (!k || (k.expiresAt && k.expiresAt < new Date())) throw new AppError(401, "Invalid or expired API key");
  if (scope && !k.scopes.includes(scope) && !k.scopes.includes("*")) throw new AppError(403, "Insufficient API key scope");
  k.lastUsedAt = new Date(); await k.save(); req.apiKey = k; next();
});

// ═════════ Webhooks ═════════
const isPublicUrl = (u) => { try { const x = new URL(u); if (x.protocol !== "https:") return false; const h = x.hostname; return !(h === "localhost" || /^(127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h.endsWith(".internal") || h.endsWith(".local")); } catch { return false; } };
export const webhookCrud = makeCrud(NvWebhook, { label: "Webhook", searchFields: ["name", "url"], filterFields: ["status"], allowed: ["name", "url", "events", "status"],
  beforeCreate: (b, req) => { if (!isPublicUrl(b.url)) throw new AppError(400, "Webhook URL must be a public https URL"); return { ...b, secret: crypto_.randomToken(24), createdBy: req.user._id }; },
  beforeUpdate: (b) => { if (b.url && !isPublicUrl(b.url)) throw new AppError(400, "Webhook URL must be a public https URL"); return b; } });
export const webhookTest = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const w = await NvWebhook.findById(req.params.id).select("+secret");
  if (!w) throw new AppError(404, "Webhook not found");
  if (!isPublicUrl(w.url)) throw new AppError(400, "Webhook URL is not allowed");
  const body = JSON.stringify({ event: "webhook.test", at: new Date().toISOString() });
  const t0 = Date.now(); let statusCode = 0; let okk = false;
  try { const r = await fetch(w.url, { method: "POST", headers: { "Content-Type": "application/json", "X-Novya-Signature": crypto_.hmac(w.secret, body) }, body, signal: AbortSignal.timeout(8000), redirect: "manual" }); statusCode = r.status; okk = r.ok; } catch { okk = false; }
  w.deliveries.push({ at: new Date(), event: "webhook.test", statusCode, ok: okk, durationMs: Date.now() - t0 }); if (w.deliveries.length > 50) w.deliveries.shift();
  w.lastDeliveryAt = new Date(); w.lastStatusCode = statusCode; w.failureCount = okk ? 0 : w.failureCount + 1; w.status = w.failureCount >= 5 ? "failing" : w.status; await w.save();
  ok(res, { ok: okk, statusCode, durationMs: Date.now() - t0 }, okk ? "Delivered" : "Delivery failed");
});
export const webhookRotateSecret = catchAsync(async (req, res) => { assertId(req.params.id); const secret = crypto_.randomToken(24); const w = await NvWebhook.findByIdAndUpdate(req.params.id, { secret }, { returnDocument: 'after' }); if (!w) throw new AppError(404, "Webhook not found"); await logAudit(req, { action: "Webhook secret rotated", category: "security", entityType: "NvWebhook", entityId: w._id, entityName: w.name }); ok(res, { secret, notice: "Shown once" }, "Secret rotated"); });

// ═════════ Integrations ═════════
export const integrationList = catchAsync(async (req, res) => { const filter = { ...searchFilter(req.query.q, ["name", "provider"]) }; ["category", "status"].forEach((k) => req.query[k] && (filter[k] = req.query[k])); const { data, meta } = await paginate(NvIntegration, filter, req.query, { sortBy: "name", sortDir: "asc" }); ok(res, data, "Integrations", { meta }); });
export const integrationGet = catchAsync(async (req, res) => { const i = await NvIntegration.findOne({ provider: req.params.provider }); if (!i) throw new AppError(404, "Integration not found"); ok(res, i, "Integration"); });
export const integrationUpsert = catchAsync(async (req, res) => {
  if(!/^[a-z][a-z0-9_-]*$/i.test(req.params.provider))throw new AppError(400,"Use a valid provider key");
  const body = Object.fromEntries(Object.entries(req.body).filter(([key])=>["name","category","status","region","config","secretRef","failover"].includes(key))); // secrets never stored — reference them via secretRef (env var / vault name)
  if (body.status === "connected") body.connectedAt = new Date();
  const i = await NvIntegration.findOneAndUpdate({ provider: req.params.provider }, { $set: body }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true,runValidators:true });
  await logAudit(req, { action: `Integration ${i.status}: ${i.provider}`, category: "config", entityType: "NvIntegration", entityId: i._id, entityName: i.provider });
  ok(res, i, "Integration saved");
});
export const integrationDisconnect = catchAsync(async (req, res) => { const i = await NvIntegration.findOneAndUpdate({ provider: req.params.provider }, { status: "disconnected" }, { returnDocument: 'after' }); if (!i) throw new AppError(404, "Integration not found"); await logAudit(req, { action: `Integration disconnected: ${i.provider}`, category: "config", entityType: "NvIntegration", entityId: i._id, entityName: i.provider }); ok(res, i, "Integration disconnected"); });

// ═════════ Data & privacy ═════════
export const privacyList = catchAsync(async (req, res) => { const filter = { ...searchFilter(req.query.q, ["request_code", "subjectName", "subjectRef"]) }; ["status", "kind"].forEach((k) => req.query[k] && (filter[k] = req.query[k])); const { data, meta } = await paginate(NvPrivacyRequest, filter, req.query, { sortBy: "dueAt", sortDir: "asc" }); ok(res, data, "Privacy requests", { meta }); });
export const privacyCreate = catchAsync(async (req, res) => {
  if (!req.body.kind || !String(req.body.subjectName || "").trim()) throw new AppError(400, "Request type and subject name are required");
  const { kind, subjectName, subjectType, subjectRef, note, org_id } = req.body;
  if (org_id) assertId(org_id, "org_id");
  const request = await NvPrivacyRequest.create({ kind, subjectName: subjectName.trim(), subjectType, subjectRef, note, org_id, request_code: genCode("DSR"), dueAt: new Date(Date.now() + 30 * 86400000), handledBy: req.user._id });
  await logAudit(req, { action: "Privacy request created", category: "data", entityType: "NvPrivacyRequest", entityId: request._id, entityName: request.request_code });
  created(res, request, "Privacy request logged (30-day deadline)");
});
export const privacyUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id);
  if (!["received", "in_progress", "completed", "rejected"].includes(req.body.status)) throw new AppError(400, "Invalid privacy request status");
  const patch = { status: req.body.status, handledBy: req.user._id, completedAt: req.body.status === "completed" ? new Date() : null };
  if (req.body.note !== undefined) patch.note = req.body.note;
  const r = await NvPrivacyRequest.findByIdAndUpdate(req.params.id, patch, { returnDocument: 'after', runValidators: true });
  if (!r) throw new AppError(404, "Request not found");
  await logAudit(req, { action: `Privacy request ${r.status}`, category: "data", entityType: "NvPrivacyRequest", entityId: r._id, entityName: r.request_code });
  ok(res, r, "Privacy request updated");
});
export const privacyGet = catchAsync(async (req,res) => {
  assertId(req.params.id);const request=await NvPrivacyRequest.findById(req.params.id).lean();
  if (!request) throw new AppError(404,"Privacy request not found");
  ok(res,request,"Privacy request");
});

// ═════════ Audit & compliance ═════════
export const auditList = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["action", "entityName", "actorName"]) }; ["category", "actor_id", "entityType"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  const dr = dateRange(req.query.from, req.query.to); if (dr) filter.createdAt = dr;
  const { data, meta } = await paginate(NvAudit, filter, req.query, { select: "-userAgent" });
  ok(res, data, "Audit log", { meta });
});
export const auditGet = catchAsync(async (req, res) => { assertId(req.params.id); const a = await NvAudit.findById(req.params.id).lean(); if (!a) throw new AppError(404, "Audit entry not found"); ok(res, a, "Audit entry"); });
export const auditExport = catchAsync(async (req, res) => {
  const filter = {}; const dr = dateRange(req.query.from || daysAgo(30), req.query.to); if (dr) filter.createdAt = dr; if (req.query.category) filter.category = req.query.category;
  const rows = await NvAudit.find(filter).sort({ createdAt: -1 }).limit(10000).lean();
  const esc = (v) => { let s = String(v ?? ""); if (/^[=+\-@]/.test(s)) s = `'${s}`; return `"${s.replace(/"/g, '""')}"`; }; // CSV-injection safe
  const csv = ["time,actor,category,action,entity,ip", ...rows.map((r) => [r.createdAt.toISOString(), r.actorName, r.category, r.action, r.entityName, r.ip].map(esc).join(","))].join("\n");
  await logAudit(req, { action: "Audit log exported", category: "data", meta: { rows: rows.length } });
  res.setHeader("Content-Type", "text/csv"); res.setHeader("Content-Disposition", `attachment; filename="novya-audit-${Date.now()}.csv"`); res.send(csv);
});
export const complianceOverview = catchAsync(async (req, res) => {
  const d = await getDoc();
  const [byCat, openPrivacy, overduePrivacy, keys] = await Promise.all([NvAudit.aggregate([{ $match: { createdAt: { $gte: daysAgo(30) } } }, { $group: { _id: "$category", n: { $sum: 1 } } }]), NvPrivacyRequest.countDocuments({ status: { $in: ["received", "in_progress"] } }), NvPrivacyRequest.countDocuments({ status: { $in: ["received", "in_progress"] }, dueAt: { $lt: new Date() } }), NvApiKey.countDocuments({ status: "active" })]);
  ok(res, { auditEvents30d: byCat, privacy: { open: openPrivacy, overdue: overduePrivacy }, controls: { mfaRequired: d.security.mfaRequired, ipAllowlist: (d.security?.ipAllowlist?.length ?? 0) > 0, providerLogging: d.kora?.policies?.providerLogging, euOnlySensitive: d.kora?.policies?.sensitiveDataEuOnly, activeApiKeys: keys } }, "Compliance overview");
});
