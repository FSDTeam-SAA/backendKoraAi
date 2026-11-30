import { sanitizeWebsiteHtml } from '../utils/websiteContent.js';
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import Customer from "../model/customer.model.js";
import { uploadOnCloudinary } from "../utils/commonMethod.js";
import { assertId, genCode, ok, created, paginate, searchFilter, logAudit, daysAgo } from "../utils/novyaHelpers.js";
import { makeCrud } from "../utils/novyaCrud.js";
import { askKora, askKoraJSON } from "../utils/novyaKoraAI.js";
import * as W from "../model/novyaWorkspace.model.js";
import { NvTask } from "../model/novyaOps.model.js";
import { crypto_ } from "../utils/novyaSecurity.js";

// Generated / pasted HTML is untrusted: strip scripts, inline handlers and javascript: URLs before storing.
export const sanitizeHtml = sanitizeWebsiteHtml;
const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

// ═════════ Website ═════════
const siteCrud = makeCrud(W.NvWebsite, { label: "Website", searchFields: ["name", "domain"], filterFields: ["status", "org_id"], select: "-versions", beforeCreate: (b, req) => ({ ...b, lastEditedBy: req.user._id }) });
export const siteList = siteCrud.list; export const siteGet = siteCrud.get; export const siteCreate = siteCrud.create; export const siteUpdate = siteCrud.update; export const siteDelete = siteCrud.remove;

export const siteOverview = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const s = await W.NvWebsite.findById(req.params.id).select("-versions").lean();
  if (!s) throw new AppError(404, "Website not found");
  const [pages, services, products, orders, posts, domains] = await Promise.all([W.NvSitePage.countDocuments({ website_id: s._id }), W.NvSiteService.countDocuments({ website_id: s._id }), W.NvSiteProduct.countDocuments({ website_id: s._id }), W.NvSiteOrder.countDocuments({ website_id: s._id }), W.NvBlogPost.countDocuments({ website_id: s._id }), W.NvDomain.find({ website_id: s._id }).lean()]);
  ok(res, { website: s, counts: { pages, services, products, orders, posts }, domains }, "Website overview");
});

/** POST /workspace/websites/:id/generate { prompt, pageTitle?, slug? } — Kora builds a page ("Initial prompt" → "Kora working" → preview) */
export const generatePage = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const site = await W.NvWebsite.findById(req.params.id);
  if (!site) throw new AppError(404, "Website not found");
  if (!req.body.prompt) throw new AppError(400, "prompt is required");
  const brand = site.brandKit_id ? await W.NvBrandKit.findById(site.brandKit_id).lean() : null;
  const json = await askKoraJSON({
    system: "You are a senior web designer. Produce a single responsive page: semantic HTML (no <script>, no external JS) and a CSS string. Use only the supplied brand tokens.",
    prompt: `Create a page for: ${req.body.prompt}\nReturn JSON {"title":string,"slug":string,"html":string,"css":string,"seoTitle":string,"seoDescription":string}`,
    context: JSON.stringify({ siteName: site.name, brand: brand ? { colors: brand.colors, typography: brand.typography, voice: brand.voice } : null }),
  });
  if (!json?.html) throw new AppError(503, "Kora could not generate the page — please retry");
  const slug = slugify(req.body.slug || json.slug || json.title || "page");
  const page = await W.NvSitePage.findOneAndUpdate({ website_id: site._id, slug }, { title: req.body.pageTitle || json.title || "New page", html: sanitizeHtml(json.html), css: String(json.css || "").replace(/<\/?style>/gi, ""), seo: { title: json.seoTitle, description: json.seoDescription }, generatedByKora: true, prompt: req.body.prompt, status: "draft" }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
  created(res, page, "Page generated");
});

const pageCrud = makeCrud(W.NvSitePage, { label: "Page", searchFields: ["title", "slug"], filterFields: ["website_id", "status"], defaultSort: "navOrder",
  beforeCreate: (b) => ({ ...b, slug: slugify(b.slug || b.title), html: sanitizeHtml(b.html) }),
  beforeUpdate: (b, doc, req) => { if (b.html !== undefined) { b.html = sanitizeHtml(b.html); if (b.html !== doc.html) doc.versions.push({ version: doc.versions.length + 1, html: doc.html, css: doc.css, by: req.user._id }); } return b; } });
export const pageList = pageCrud.list; export const pageGet = pageCrud.get; export const pageCreate = pageCrud.create; export const pageUpdate = pageCrud.update; export const pageDelete = pageCrud.remove;
export const pageRestoreVersion = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const p = await W.NvSitePage.findById(req.params.id);
  const v = p?.versions.find((x) => x.version === Number(req.params.version));
  if (!v) throw new AppError(404, "Version not found");
  p.versions.push({ version: p.versions.length + 1, html: p.html, css: p.css, by: req.user._id }); p.html = v.html; p.css = v.css; await p.save();
  ok(res, p, "Version restored");
});
/** POST /workspace/websites/:id/publish — snapshots every page, marks website + pages published */
export const sitePublish = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const site = await W.NvWebsite.findById(req.params.id);
  if (!site) throw new AppError(404, "Website not found");
  const pages = await W.NvSitePage.find({ website_id: site._id }).lean();
  if (!pages.length) throw new AppError(400, "Add at least one page before publishing");
  const version = (site.versions.length || 0) + 1;
  site.versions.push({ version, note: req.body.note, snapshot: pages.map((p) => ({ slug: p.slug, title: p.title, html: p.html, css: p.css, seo: p.seo })), createdBy: req.user._id });
  site.set({ status: "published", publishedVersion: version, publishedAt: new Date(), lastEditedBy: req.user._id });
  await site.save();
  await W.NvSitePage.updateMany({ website_id: site._id }, { status: "published" });
  await logAudit(req, { action: `Website published v${version}`, category: "config", entityType: "NvWebsite", entityId: site._id, entityName: site.name });
  ok(res, { version, publishedAt: site.publishedAt }, "Website published");
});
export const siteVersions = catchAsync(async (req, res) => { assertId(req.params.id); const s = await W.NvWebsite.findById(req.params.id).select("versions.version versions.note versions.at publishedVersion").lean(); if (!s) throw new AppError(404, "Website not found"); ok(res, { published: s.publishedVersion, versions: s.versions }, "Versions"); });
export const siteRollback = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const s = await W.NvWebsite.findById(req.params.id);
  const v = s?.versions.find((x) => x.version === Number(req.params.version));
  if (!v) throw new AppError(404, "Version not found");
  for (const p of v.snapshot) await W.NvSitePage.findOneAndUpdate({ website_id: s._id, slug: p.slug }, { title: p.title, html: p.html, css: p.css, seo: p.seo, status: "published" }, { upsert: true });
  s.publishedVersion = v.version; s.publishedAt = new Date(); await s.save();
  ok(res, { restored: v.version }, "Rolled back");
});
/** Basic on-page SEO audit */
export const seoAudit = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const pages = await W.NvSitePage.find({ website_id: req.params.id }).lean();
  const audit = pages.map((p) => { const issues = []; if (!p.seo?.title) issues.push("Missing SEO title"); else if (p.seo.title.length > 60) issues.push("SEO title longer than 60 chars"); if (!p.seo?.description) issues.push("Missing meta description"); else if (p.seo.description.length > 160) issues.push("Meta description longer than 160 chars"); if (!/<h1[\s>]/i.test(p.html)) issues.push("No H1 heading"); if ((p.html.match(/<img(?![^>]*alt=)/gi) || []).length) issues.push("Images without alt text"); return { page: p.title, slug: p.slug, score: Math.max(0, 100 - issues.length * 20), issues }; });
  ok(res, { average: audit.length ? Math.round(audit.reduce((s, a) => s + a.score, 0) / audit.length) : 0, pages: audit }, "SEO audit");
});

export const serviceCrud = makeCrud(W.NvSiteService, { label: "Service", searchFields: ["name"], filterFields: ["website_id", "active"] });
export const productCrud = makeCrud(W.NvSiteProduct, { label: "Product", searchFields: ["name", "sku"], filterFields: ["website_id", "active"] });
export const orderCrud = makeCrud(W.NvSiteOrder, { label: "Order", searchFields: ["order_code", "customer.name", "customer.email"], filterFields: ["website_id", "status"], codeField: "order_code", codePrefix: "ORD",
  beforeCreate: async (b) => {
    assertId(b.website_id, "website_id");
    if (!(await W.NvWebsite.exists({ _id: b.website_id }))) throw new AppError(404, "Website not found");
    if (!Array.isArray(b.items) || !b.items.length || b.items.some((i) => !(Number(i?.qty) > 0) || !(Number(i?.unitPrice) >= 0))) throw new AppError(400, "At least one item with a positive quantity and a valid unit price is required");
    return { ...b, total: b.items.reduce((s, i) => s + Number(i.qty) * Number(i.unitPrice), 0) };
  } });
export const blogCrud = makeCrud(W.NvBlogPost, { label: "Blog post", searchFields: ["title", "tags"], filterFields: ["website_id", "status"], beforeCreate: (b, req) => ({ ...b, author_id: req.user._id, slug: b.slug || slugify(b.title), body: sanitizeHtml(b.body) }), beforeUpdate: (b, d) => { if (b.body !== undefined) b.body = sanitizeHtml(b.body); if (b.status === "published" && d.status !== "published") b.publishedAt = new Date(); return b; } });
export const blogDraft = catchAsync(async (req, res) => {
  const { topic, website_id } = req.body;
  if (!topic) throw new AppError(400, "topic is required");
  const r = await askKora({ prompt: `Write a blog article (HTML paragraphs and h2 headings only) about: ${topic}. Keep claims general and avoid statistics you cannot support.` });
  created(res, await W.NvBlogPost.create({ website_id, title: topic, slug: slugify(topic), body: sanitizeHtml(r.text), aiDrafted: true, author_id: req.user._id }), "Draft created");
});
export const redirectCrud = makeCrud(W.NvRedirect, { label: "Redirect", searchFields: ["from", "to"], filterFields: ["website_id"] });

// Domains: DNS verification token flow (records are instructions; real DNS check plugs in at verifyDomain)
export const domainCrud = makeCrud(W.NvDomain, { label: "Domain", searchFields: ["domain"], filterFields: ["website_id", "status"],
  beforeCreate: (b) => { const token = `novya-verify-${genCode("D").slice(2)}`; return { ...b, verificationToken: token, dnsRecords: [{ type: "TXT", host: `_novya.${b.domain}`, value: token }, { type: "CNAME", host: `www.${b.domain}`, value: "sites.novya.app" }] }; } });
export const verifyDomain = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const d = await W.NvDomain.findById(req.params.id);
  if (!d) throw new AppError(404, "Domain not found");
  const { resolveTxt } = await import("dns/promises");
  let ok_ = false;
  try { const recs = (await resolveTxt(`_novya.${d.domain}`)).flat(); ok_ = recs.includes(d.verificationToken); } catch { ok_ = false; }
  d.status = ok_ ? "verified" : "pending"; d.dnsRecords.forEach((r) => r.type === "TXT" && (r.ok = ok_)); if (ok_) d.verifiedAt = new Date();
  await d.save();
  ok(res, d, ok_ ? "Domain verified" : "TXT record not found yet — DNS can take a while to propagate");
});

// ═════════ Automations ═════════
const autoCrud = makeCrud(W.NvAutomation, { label: "Automation", searchFields: ["name"], filterFields: ["status", "org_id"], beforeCreate: (b, req) => ({ ...b, createdBy: req.user._id }), beforeUpdate: (b, d) => (b.steps ? { ...b, version: d.version + 1 } : b) });
export const autoList = autoCrud.list; export const autoGet = autoCrud.get; export const autoCreate = autoCrud.create; export const autoUpdate = autoCrud.update; export const autoDelete = autoCrud.remove;
export const autoOverview = catchAsync(async (req, res) => {
  const [byStatus, runs] = await Promise.all([W.NvAutomation.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]), W.NvAutomationRun.aggregate([{ $match: { startedAt: { $gte: daysAgo(7) } } }, { $group: { _id: "$status", n: { $sum: 1 } } }])]);
  ok(res, { byStatus: Object.fromEntries(byStatus.map((s) => [s._id, s.n])), runs7d: Object.fromEntries(runs.map((s) => [s._id, s.n])) }, "Automations overview");
});
const STEP_HANDLERS = {
  log: async (step) => ({ logged: step.config?.message || "" }),
  create_task: async (step, ctx) => { const t = await NvTask.create({ task_code: genCode("TSK"), title: step.config?.title || "Automation task", description: step.config?.description, assignee_id: step.config?.assignee_id, source: "workflow", priority: step.config?.priority || "medium", org_id: ctx.automation.org_id }); return { task: t.task_code }; },
  kora_prompt: async (step, ctx) => { const r = await askKora({ prompt: step.config?.prompt || "", context: JSON.stringify(ctx.trigger || {}) }); return { text: r.text }; },
};
/** POST /workspace/automations/:id/run — executes supported steps in order (log, create_task, kora_prompt); other types are recorded as skipped, never silently executed */
export const autoRun = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const a = await W.NvAutomation.findById(req.params.id);
  if (!a) throw new AppError(404, "Automation not found");
  if (a.status === "paused" && !req.body.force) throw new AppError(400, "Automation is paused");
  const run = await W.NvAutomationRun.create({ automation_id: a._id, trigger: req.body.trigger || { manual: true } });
  let failed = false;
  for (const step of a.steps) {
    const h = STEP_HANDLERS[step.type];
    if (!h) { run.stepLogs.push({stepId:step.id,status:"error",error:"Unsupported runner step; use the governed business automation runtime",at:new Date()});failed=true;break; }
    try { run.stepLogs.push({ stepId: step.id, status: "ok", output: await h(step, { automation: a, trigger: run.trigger }), at: new Date() }); }
    catch (e) { run.stepLogs.push({ stepId: step.id, status: "error", error: e.message, at: new Date() }); failed = true; break; }
  }
  run.status = failed ? "failed" : "succeeded"; run.finishedAt = new Date(); await run.save();
  a.runCount += 1; if (failed) a.failureCount += 1; a.lastRunAt = new Date(); await a.save();
  ok(res, run, `Run ${run.status}`);
});
export const autoRuns = catchAsync(async (req, res) => { const filter = req.params.id ? { automation_id: req.params.id } : {}; if (req.query.status) filter.status = req.query.status; const { data, meta } = await paginate(W.NvAutomationRun, filter, req.query, { sortBy: "startedAt", populate: [{ path: "automation_id", select: "name" }] }); ok(res, data, "Runs", { meta }); });
export const autoToggle = catchAsync(async (req, res) => { assertId(req.params.id); const a = await W.NvAutomation.findById(req.params.id); if (!a) throw new AppError(404, "Automation not found"); a.status = a.status === "active" ? "paused" : "active"; await a.save(); ok(res, a, `Automation ${a.status}`); });

// ═════════ Media ═════════
const typeFromMime = (m = "") => (m.startsWith("image/") ? "image" : m.startsWith("video/") ? "video" : m.startsWith("audio/") ? "audio" : m.includes("font") ? "font" : /pdf|word|sheet|presentation|text/.test(m) ? "document" : "other");
const ALLOWED = /^(image\/(png|jpe?g|webp|gif|svg\+xml)|video\/(mp4|webm)|audio\/|application\/(pdf|msword|vnd\.|font)|font\/|text\/(plain|csv))/;
/** POST /workspace/media/upload (multipart: file) */
export const uploadAsset = catchAsync(async (req, res) => {
  const f = req.file;
  if (!f) throw new AppError(400, "file is required");
  if (!ALLOWED.test(f.mimetype)) throw new AppError(415, "Unsupported file type");
  if (f.size > 50 * 1024 * 1024) throw new AppError(413, "File too large (max 50 MB)");
  const checksum = crypto_.sha256(f.buffer);
  const dup = await W.NvAsset.findOne({ checksum }).select("name file.url").lean();
  if (dup && req.query.allowDuplicate !== "true") return ok(res, { duplicateOf: dup }, "Duplicate detected — pass allowDuplicate=true to upload anyway");
  const up = await uploadOnCloudinary(f.buffer, { resource_type: "auto", folder: "novya/media" });
  created(res, await W.NvAsset.create({ name: req.body.name || f.originalname, type: typeFromMime(f.mimetype), file: { url: up.secure_url, public_id: up.public_id, mime: f.mimetype, sizeBytes: f.size, width: up.width, height: up.height }, folder: req.body.folder || "/", tags: req.body.tags ? [].concat(req.body.tags) : [], checksum, uploadedBy: req.user._id }), "Asset uploaded");
});
export const replaceAsset = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const a = await W.NvAsset.findById(req.params.id);
  if (!a) throw new AppError(404, "Asset not found");
  if (!req.file || !ALLOWED.test(req.file.mimetype)) throw new AppError(400, "A valid file is required");
  const up = await uploadOnCloudinary(req.file.buffer, { resource_type: "auto", folder: "novya/media" });
  a.versions.push({ url: a.file.url, public_id: a.file.public_id, by: req.user._id, note: req.body.note });
  a.file = { url: up.secure_url, public_id: up.public_id, mime: req.file.mimetype, sizeBytes: req.file.size, width: up.width, height: up.height }; a.checksum = crypto_.sha256(req.file.buffer);
  await a.save();
  ok(res, a, "Asset replaced (previous version kept)");
});
const assetCrud = makeCrud(W.NvAsset, { label: "Asset", searchFields: ["name", "tags"], filterFields: ["type", "folder", "source"], allowed: ["name", "tags", "folder", "collection_ids", "usage"] });
export const assetList = assetCrud.list; export const assetGet = assetCrud.get; export const assetUpdate = assetCrud.update; export const assetDelete = assetCrud.remove;
const collectionCrud = makeCrud(W.NvCollection, { label: "Collection", searchFields: ["name"], populate: [{ path: "assets", select: "name type file.url" }], beforeCreate: (b, req) => ({ ...b, createdBy: req.user._id }) });
export const collectionList = collectionCrud.list; export const collectionGet = collectionCrud.get; export const collectionCreate = collectionCrud.create; export const collectionUpdate = collectionCrud.update; export const collectionDelete = collectionCrud.remove;
export const collectionAddAssets = catchAsync(async (req, res) => { assertId(req.params.id); const ids = req.body.asset_ids || []; const c = await W.NvCollection.findByIdAndUpdate(req.params.id, { $addToSet: { assets: { $each: ids } } }, { returnDocument: 'after' }); if (!c) throw new AppError(404, "Collection not found"); await W.NvAsset.updateMany({ _id: { $in: ids } }, { $addToSet: { collection_ids: c._id } }); ok(res, c, "Assets added"); });
const kitCrud = makeCrud(W.NvBrandKit, { label: "Brand kit", searchFields: ["name"], beforeUpdate: async (b, d) => { if (b.isDefault) await W.NvBrandKit.updateMany({ _id: { $ne: d._id } }, { isDefault: false }); return b; } });
export const kitList = kitCrud.list; export const kitGet = kitCrud.get; export const kitCreate = kitCrud.create; export const kitUpdate = kitCrud.update; export const kitDelete = kitCrud.remove;
export const storageOverview = catchAsync(async (req, res) => {
  const [byType, total, dups] = await Promise.all([W.NvAsset.aggregate([{ $group: { _id: "$type", n: { $sum: 1 }, bytes: { $sum: "$file.sizeBytes" } } }]), W.NvAsset.aggregate([{ $group: { _id: null, bytes: { $sum: "$file.sizeBytes" }, n: { $sum: 1 } } }]), W.NvAsset.aggregate([{ $match: { checksum: { $ne: null } } }, { $group: { _id: "$checksum", n: { $sum: 1 }, ids: { $push: "$_id" }, bytes: { $first: "$file.sizeBytes" } } }, { $match: { n: { $gt: 1 } } }])]);
  ok(res, { totalBytes: total[0]?.bytes || 0, assets: total[0]?.n || 0, byType, duplicates: { groups: dups.length, reclaimableBytes: dups.reduce((s, d) => s + d.bytes * (d.n - 1), 0), items: dups.slice(0, 50) } }, "Storage");
});

// ═════════ Marketing ═════════
const AUD_FIELDS = { status: "status", tags: "tags", totalSpend: "totalSpend", totalAppointments: "totalAppointments", lastAppointment: "lastAppointment" };
const buildAudienceQuery = (filters = []) => { const q = {}; for (const f of filters) { const field = AUD_FIELDS[f.field]; if (!field) throw new AppError(400, `Unsupported audience field: ${f.field}`); const v = f.value; const ops = { eq: v, gt: { $gt: v }, lt: { $lt: v }, gte: { $gte: v }, lte: { $lte: v }, in: { $in: [].concat(v) } }; if (!(f.op in ops)) throw new AppError(400, `Unsupported operator: ${f.op}`); q[field] = ops[f.op || "eq"]; } return q; };
const audCrud = makeCrud(W.NvAudience, { label: "Audience", searchFields: ["name"], beforeCreate: (b) => { buildAudienceQuery(b.filters); return b; }, beforeUpdate: (b) => { if (b.filters) buildAudienceQuery(b.filters); return b; } });
export const audList = audCrud.list; export const audGet = audCrud.get; export const audCreate = audCrud.create; export const audUpdate = audCrud.update; export const audDelete = audCrud.remove;
export const audCompute = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const a = await W.NvAudience.findById(req.params.id);
  if (!a) throw new AppError(404, "Audience not found");
  const q = buildAudienceQuery(a.filters);
  const [size, email, phone] = await Promise.all([Customer.countDocuments(q), Customer.countDocuments({ ...q, email: { $nin: ["", null] } }), Customer.countDocuments({ ...q, phone: { $nin: ["", null] } })]);
  a.size = size; a.reachability = { email, whatsapp: phone, sms: phone }; a.lastComputedAt = new Date(); a.history.push({ size }); await a.save();
  ok(res, a, "Audience computed");
});
const campCrud = makeCrud(W.NvCampaign, { label: "Campaign", searchFields: ["name", "camp_code"], filterFields: ["status", "objective"], codeField: "camp_code", codePrefix: "CMP", populate: [{ path: "audience_id", select: "name size" }], beforeCreate: (b, req) => ({ ...b, owner_id: req.user._id }) });
export const campList = campCrud.list; export const campGet = campCrud.get; export const campCreate = campCrud.create; export const campUpdate = campCrud.update; export const campDelete = campCrud.remove;
export const campSetStatus = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const c = await W.NvCampaign.findById(req.params.id);
  if (!c) throw new AppError(404, "Campaign not found");
  const next = req.body.status; const allowed = { draft: ["pending_approval", "scheduled"], pending_approval: ["scheduled", "draft"], scheduled: ["running", "paused", "draft"], running: ["paused", "completed"], paused: ["running", "completed"], completed: [] };
  if (!allowed[c.status]?.includes(next)) throw new AppError(400, `Cannot move campaign from ${c.status} to ${next}`);
  if (["scheduled", "running"].includes(next) && !(c.content?.length && c.audience_id)) throw new AppError(400, "Campaign needs content and an audience before it can be scheduled");
  c.status = next; await c.save(); ok(res, c, `Campaign ${next}`);
});
export const campPerformance = catchAsync(async (req, res) => { assertId(req.params.id); const c = await W.NvCampaign.findById(req.params.id).select("name performance budget").lean(); if (!c) throw new AppError(404, "Campaign not found"); const p = c.performance; ok(res, { ...c, ctrPct: p.impressions ? Math.round((p.clicks / p.impressions) * 10000) / 100 : 0, conversionPct: p.clicks ? Math.round((p.conversions / p.clicks) * 10000) / 100 : 0, cpa: p.conversions ? Math.round((c.budget.spent / p.conversions) * 100) / 100 : null, roas: c.budget.spent ? Math.round((p.revenue / c.budget.spent) * 100) / 100 : null }, "Performance"); });
export const campCopyDraft = catchAsync(async (req, res) => { const { brief, channel = "email" } = req.body; if (!brief) throw new AppError(400, "brief is required"); const j = await askKoraJSON({ prompt: `Write 3 ${channel} variants for this campaign brief. JSON {"variants":[{"headline":string,"copy":string}]}`, context: brief }); ok(res, j || { variants: [] }, j ? "Copy drafted" : "Kora unavailable"); });
export const trendCrud = makeCrud(W.NvTrendWatch, { label: "Trend watch", searchFields: ["name"], filterFields: ["kind", "following"] });
export const socialAccountCrud = makeCrud(W.NvSocialAccount, { label: "Social account", filterFields: ["platform", "status"], allowed: ["platform", "handle", "status", "followers", "connectedAt", "tokenRef"] });
export const socialPostCrud = makeCrud(W.NvSocialPost, { label: "Social post", searchFields: ["content"], filterFields: ["status", "campaign_id"], populate: [{ path: "account_ids", select: "platform handle" }], defaultSort: "scheduledAt", beforeCreate: (b, req) => ({ ...b, createdBy: req.user._id, status: b.scheduledAt ? "scheduled" : "draft" }) });
export const socialCalendar = catchAsync(async (req, res) => { const from = req.query.from ? new Date(req.query.from) : new Date(); const to = req.query.to ? new Date(req.query.to) : new Date(Date.now() + 30 * 86400000); ok(res, await W.NvSocialPost.find({ scheduledAt: { $gte: from, $lte: to } }).sort({ scheduledAt: 1 }).populate("account_ids", "platform handle"), "Social calendar"); });
const emailCrud = makeCrud(W.NvEmailCampaign, { label: "Email campaign", searchFields: ["name", "subject"], filterFields: ["status", "kind"], populate: [{ path: "audience_id", select: "name size" }], beforeCreate: (b) => ({ ...b, html: sanitizeHtml(b.html) }), beforeUpdate: (b) => (b.html !== undefined ? { ...b, html: sanitizeHtml(b.html) } : b) });
export const emailList = emailCrud.list; export const emailGet = emailCrud.get; export const emailCreate = emailCrud.create; export const emailUpdate = emailCrud.update; export const emailDelete = emailCrud.remove;
export const emailStats = catchAsync(async (req, res) => { assertId(req.params.id); const e = await W.NvEmailCampaign.findById(req.params.id).lean(); if (!e) throw new AppError(404, "Email campaign not found"); const s = e.stats; const pc = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0); ok(res, { ...s, deliveryPct: pc(s.delivered, s.sent), openPct: pc(s.opened, s.delivered), clickPct: pc(s.clicked, s.delivered), bouncePct: pc(s.bounced, s.sent) }, "Email stats"); });
export const marketingOverview = catchAsync(async (req, res) => {
  const [camps, spend, email, social, perf] = await Promise.all([W.NvCampaign.aggregate([{ $group: { _id: "$status", n: { $sum: 1 } } }]), W.NvCampaign.aggregate([{ $group: { _id: null, spent: { $sum: "$budget.spent" }, budget: { $sum: "$budget.total" } } }]), W.NvEmailCampaign.aggregate([{ $group: { _id: null, sent: { $sum: "$stats.sent" }, opened: { $sum: "$stats.opened" } } }]), W.NvSocialPost.countDocuments({ status: "scheduled" }), W.NvCampaign.aggregate([{ $group: { _id: null, impressions: { $sum: "$performance.impressions" }, clicks: { $sum: "$performance.clicks" }, conversions: { $sum: "$performance.conversions" }, revenue: { $sum: "$performance.revenue" } } }])]);
  ok(res, { campaigns: Object.fromEntries(camps.map((c) => [c._id, c.n])), budget: spend[0] || { spent: 0, budget: 0 }, email: email[0] || { sent: 0, opened: 0 }, scheduledSocialPosts: social, performance: perf[0] || {} }, "Marketing overview");
});

// ═════════ Office (docs, sheets, presentations) ═════════
const officeCrud = makeCrud(W.NvOfficeDoc, { label: "Document", searchFields: ["title"], filterFields: ["kind", "status", "folder"], scope: (req) => ({ $or: [{ owner_id: req.user._id }, { "sharedWith.user_id": req.user._id }] }),
  beforeCreate: (b, req) => ({ ...b, owner_id: req.user._id, lastEditedBy: req.user._id }),
  beforeUpdate: (b, doc, req) => { if (b.content !== undefined) { doc.versions.push({ version: doc.versions.length + 1, content: doc.content, by: req.user._id }); if (doc.versions.length > 30) doc.versions.shift(); } b.lastEditedBy = req.user._id; return b; } });
export const docList = officeCrud.list; export const docGet = officeCrud.get; export const docCreate = officeCrud.create; export const docUpdate = officeCrud.update; export const docDelete = officeCrud.remove;
export const docVersions = catchAsync(async (req, res) => { assertId(req.params.id); const d = await W.NvOfficeDoc.findOne({ _id: req.params.id, owner_id: req.user._id }).select("versions.version versions.at versions.by").lean(); if (!d) throw new AppError(404, "Document not found"); ok(res, d.versions, "Versions"); });
export const docShare = catchAsync(async (req, res) => { assertId(req.params.id); const d = await W.NvOfficeDoc.findOneAndUpdate({ _id: req.params.id, owner_id: req.user._id }, { sharedWith: req.body.sharedWith || [] }, { returnDocument: 'after' }); if (!d) throw new AppError(404, "Document not found"); ok(res, d, "Sharing updated"); });
export const docGenerate = catchAsync(async (req, res) => {
  const { kind = "doc", prompt } = req.body;
  if (!prompt) throw new AppError(400, "prompt is required");
  const shape = kind === "sheet" ? '{"title":string,"content":{"columns":[string],"rows":[[any]]}}' : kind === "presentation" ? '{"title":string,"content":{"slides":[{"title":string,"bullets":[string],"notes":string}]}}' : '{"title":string,"content":{"markdown":string}}';
  const j = await askKoraJSON({ prompt: `Create a ${kind}. Request: ${prompt}\nReturn JSON ${shape}` });
  if (!j?.content) throw new AppError(503, "Kora could not generate the document");
  created(res, await W.NvOfficeDoc.create({ kind, title: j.title || prompt.slice(0, 60), content: j.content, owner_id: req.user._id, lastEditedBy: req.user._id, generatedByKora: true }), "Document generated");
});


