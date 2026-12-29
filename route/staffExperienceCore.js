// Shared staff-experience router factory.
// Generic, role-agnostic staff features (Assistant chat/folders/brain, Office, Media,
// Calendar, internal Inbox threads, Account/Sessions/Connections, personal preferences).
// Each role dashboard (Support, Developer, ...) mounts its own instance with its own
// role guard, then adds its domain endpoints on top.
// NOTE: /sales-experience keeps its own copy for now; it is intentionally not touched.
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import User from "../model/user.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";
import { NvConversation, NvFolder } from "../model/novyaKora.model.js";
import { NvOfficeDoc, NvAsset, NvCollection, NvBrandKit } from "../model/novyaWorkspace.model.js";
import { NvArticle } from "../model/novyaSupport.model.js";
import { NvCalendarEvent } from "../model/novyaCalendar.model.js";
import Inbox from "../model/inbox.model.js";
import { createNotifications } from "../utils/notification.service.js";
import { NvSalesPreferences as NvStaffPreferences, NvPersonalMemory, NvAuthSession, NvSalesRequest } from "../model/salesExperience.model.js";
import { staffContext } from "../utils/novyaStaffScope.js";
import { genCode, assertId, logAudit } from "../utils/novyaHelpers.js";
import { askKora } from "../utils/novyaKoraAI.js";
import { extractDocumentText } from "../utils/novyaDocumentText.js";
import { pick, text, validDate, assertRevision } from "../utils/salesExperience.js";
import { cleanOfficeContent, exportOfficeDocument, importOfficeFile } from "../utils/salesOffice.js";
import { fetchKnowledgeUrl } from "../utils/novyaKnowledgeUrl.js";
import upload from "../middleware/novyaUpload.middleware.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";

const ok = (res, data, meta) => res.json({ success: true, data, ...(meta ? { meta } : {}) });
const wrap = (fn) => catchAsync(fn);
const own = (req) => ({ owner_id: req.user._id });
const id = String;
const assetRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../uploads/staff-assets");

/** Middleware: requires an active staff membership with one of `slugs`. */
export function requireStaffSlug({ slugs, leadSlugs = [], readPerm, writePerm, teamPerm, label }) {
  return wrap(async (req, _res, next) => {
    req.staff = await staffContext(req.user);
    const perms = new Set([...(req.staff.role_id?.permissions || []), ...(req.staff.access?.permissionsOverride || [])]);
    if (!slugs.includes(req.staff.role_id?.slug) || (readPerm && !perms.has(readPerm)))
      throw new AppError(403, `Active ${label} membership required`);
    if (writePerm && !["GET", "HEAD", "OPTIONS"].includes(req.method) && !perms.has(writePerm))
      throw new AppError(403, `${label} write capability required`);
    req.staffPerms = perms;
    req.isLead = leadSlugs.includes(req.staff.role_id.slug) && (!teamPerm || perms.has(teamPerm));
    req.teamMembers = req.isLead
      ? await NvTeamMember.find({ manager_id: req.staff._id, status: { $in: ["active", "on_leave"] } })
          .select("user_id name email title avatar status")
          .lean()
      : [];
    req.teamIds = [req.user._id, ...req.teamMembers.map((m) => m.user_id).filter(Boolean)];
    next();
  });
}

/** Throws unless the caller is the team lead of this dashboard. */
export const teamOnly = (req, label = "Team Lead") => {
  if (!req.isLead) throw new AppError(403, `${label} required`);
};

/**
 * @param {object} o
 * @param {string} o.label            Human label used in errors and the Kora prompt ("Support")
 * @param {string} o.koraSystem       System prompt for personal Kora chat
 * @param {(req)=>Promise<object>} [o.chatContext]  Extra authorized context for Kora chat
 * @param {(req)=>object} [o.contextExtra]          Extra fields for GET /context
 */
export function buildStaffExperienceCore({ label, koraSystem, chatContext, contextExtra, allowMemory = true }) {
  const r = express.Router();

  const docScope = (req) => ({ org_id: null, $or: [own(req), { "sharedWith.user_id": req.user._id }] });
  async function document(req, write = false) {
    assertId(req.params.id);
    const d = await NvOfficeDoc.findOne({ _id: req.params.id, ...docScope(req) });
    if (!d) throw new AppError(404, "File not found");
    if (write && id(d.owner_id) !== id(req.user._id) &&
      !d.sharedWith.some((s) => id(s.user_id) === id(req.user._id) && s.permission === "edit"))
      throw new AppError(403, "File is read only");
    return d;
  }
  async function assetReadScope(req) {
    const shared = await NvCollection.find({ org_id: null, "members.user_id": req.user._id }).select("assets createdBy").lean();
    return {
      org_id: null,
      $or: [
        { uploadedBy: req.user._id },
        { source: "brand_kit" },
        ...shared.filter((c) => c.createdBy && c.assets.length).map((c) => ({ _id: { $in: c.assets }, uploadedBy: c.createdBy })),
      ],
    };
  }
  async function asset(req, write = false) {
    assertId(req.params.id);
    const a = await NvAsset.findOne({ _id: req.params.id, ...(write ? { org_id: null, uploadedBy: req.user._id } : await assetReadScope(req)) });
    if (!a) throw new AppError(404, "Asset not found");
    return a;
  }

  // ---------- Context ----------
  r.get("/context", wrap(async (req, res) =>
    ok(res, {
      role: req.staff.role_id.slug,
      teamLead: req.isLead,
      name: req.user.name,
      email: req.user.email,
      title: req.staff.title || "",
      memberId: req.staff._id,
      permissions: [...req.staffPerms],
      members: req.teamMembers,
      ...(contextExtra ? await contextExtra(req) : {}),
    })));

  // ---------- Preferences ----------
  r.get("/preferences", wrap(async (req, res) =>
    ok(res, (await NvStaffPreferences.findOne({ user_id: req.user._id }).lean())?.preferences || {})));
  r.put("/preferences", wrap(async (req, res) => {
    const b = pick(req.body, [
      "density", "defaultView", "focusStart", "focusEnd", "meetingBuffer", "language", "timezone", "koraStyle",
      "brainEnabled", "emailNotifications", "pushNotifications", "smsNotifications", "digest", "quietStart", "quietEnd",
      "reducedMotion", "highContrast", "textScale", "signature", "weekStart", "timeFormat", "notificationEvents",
      "workStatus", "workDefaults", "keyboardNavigation", "colorDistinction", "focusIndicators", "defaultLandingPage",
    ]);
    if (b.textScale !== undefined && (!Number.isFinite(Number(b.textScale)) || b.textScale < 80 || b.textScale > 160))
      throw new AppError(400, "Text scale must be 80-160%");
    const updates = Object.fromEntries(Object.entries(b).map(([k, v]) => [`preferences.${k}`, v]));
    const p = await NvStaffPreferences.findOneAndUpdate({ user_id: req.user._id }, { $set: updates }, { upsert: true, returnDocument: "after" });
    ok(res, p.preferences);
  }));

  // ---------- Assistant: conversations, chat, folders ----------
  r.get("/conversations", wrap(async (req, res) => {
    const q = { ...own(req), kind: "chat" };
    if (req.query.folder_id) { assertId(req.query.folder_id); q.folder_id = req.query.folder_id; }
    ok(res, await NvConversation.find(q).select("-messages").sort({ lastMessageAt: -1 }).limit(100).lean());
  }));
  r.get("/conversations/:id", wrap(async (req, res) => {
    assertId(req.params.id);
    const c = await NvConversation.findOne({ _id: req.params.id, ...own(req), kind: "chat" });
    if (!c) throw new AppError(404, "Conversation not found");
    ok(res, c);
  }));
  r.patch("/conversations/:id", wrap(async (req, res) => {
    assertId(req.params.id);
    if (req.body.folder_id && !(await NvFolder.exists({ _id: req.body.folder_id, ...own(req), archivedAt: null })))
      throw new AppError(404, "Personal folder not found");
    const c = await NvConversation.findOneAndUpdate(
      { _id: req.params.id, ...own(req), kind: "chat" },
      { $set: pick(req.body, ["title", "folder_id", "pinned"]) },
      { returnDocument: "after", runValidators: true },
    );
    if (!c) throw new AppError(404, "Conversation not found");
    ok(res, c);
  }));
  r.post("/chat", wrap(async (req, res) => {
    const prompt = text(req.body.message, "Message", 4000);
    let c;
    if (req.body.conversation_id) {
      assertId(req.body.conversation_id);
      c = await NvConversation.findOne({ _id: req.body.conversation_id, ...own(req), kind: "chat" });
      if (!c) throw new AppError(404, "Conversation not found");
    } else c = new NvConversation({ conv_code: genCode("CNV"), owner_id: req.user._id, title: prompt.slice(0, 70) });
    const [memory, pref, extra] = await Promise.all([
      allowMemory ? NvPersonalMemory.find({ ...own(req), status: "confirmed" }).select("title content").limit(20).lean() : [],
      NvStaffPreferences.findOne({ user_id: req.user._id }).lean(),
      chatContext ? chatContext(req) : {},
    ]);
    const result = await askKora({
      system: koraSystem,
      prompt,
      history: c.messages.slice(-12),
      context: JSON.stringify({
        role: req.staff.role_id.slug,
        asOf: new Date(),
        ...extra,
        memory: pref?.preferences?.brainEnabled === false ? [] : memory,
      }),
    });
    if (!result.ok) throw new AppError(503, result.text);
    c.messages.push({ role: "user", content: prompt }, { role: "kora", content: result.text });
    c.lastMessageAt = new Date();
    await c.save();
    ok(res, c);
  }));
  r.get("/folders", wrap(async (req, res) => {
    const folders = await NvFolder.find({ ...own(req), archivedAt: null }).sort({ updatedAt: -1 }).lean();
    const counts = await NvConversation.aggregate([
      { $match: { owner_id: req.user._id, kind: "chat", folder_id: { $in: folders.map((f) => f._id) } } },
      { $group: { _id: "$folder_id", n: { $sum: 1 } } },
    ]);
    ok(res, folders.map((f) => ({ ...f, conversationCount: counts.find((x) => id(x._id) === id(f._id))?.n || 0 })));
  }));
  r.post("/folders", wrap(async (req, res) =>
    ok(res, await NvFolder.create({
      description: typeof req.body.description === "string" ? req.body.description.slice(0, 500) : "",
      name: text(req.body.name, "Folder name", 100),
      owner_id: req.user._id,
    }))));
  r.patch("/folders/:id", wrap(async (req, res) => {
    assertId(req.params.id);
    const b = pick(req.body, ["name", "description", "pinned"]);
    if (b.name !== undefined) b.name = text(b.name, "Folder name", 100);
    const f = await NvFolder.findOneAndUpdate({ _id: req.params.id, ...own(req), archivedAt: null }, { $set: b }, { returnDocument: "after" });
    if (!f) throw new AppError(404, "Folder not found");
    ok(res, f);
  }));
  r.delete("/folders/:id", wrap(async (req, res) => {
    assertId(req.params.id);
    const f = await NvFolder.findOneAndUpdate({ _id: req.params.id, ...own(req) }, { $set: { archivedAt: new Date() } }, { returnDocument: "after" });
    if (!f) throw new AppError(404, "Folder not found");
    // Removing a folder never deletes conversations.
    await NvConversation.updateMany({ ...own(req), folder_id: f._id }, { $set: { folder_id: null } });
    ok(res, { archived: true });
  }));

  // ---------- Personal Brain ----------
  r.get("/memory", wrap(async (req, res) =>
    ok(res, await NvPersonalMemory.find({ ...own(req), status: { $ne: "removed" } }).sort({ updatedAt: -1 }).lean())));
  r.post("/memory", wrap(async (req, res) =>
    ok(res, await NvPersonalMemory.create({
      owner_id: req.user._id,
      title: text(req.body.title, "Memory title", 200),
      content: text(req.body.content, "Memory content"),
      category: req.body.category,
      source: req.body.source,
      status: "confirmed",
    }))));
  r.post("/memory/url", wrap(async (req, res) => {
    const source = await fetchKnowledgeUrl(req.body.url);
    ok(res, await NvPersonalMemory.create({
      owner_id: req.user._id,
      title: text(req.body.title || source.url, "Source title", 250),
      content: source.content,
      source: source.url,
      category: req.body.category || "Imported",
      status: "proposed",
    }));
  }));
  r.post("/memory/import", upload.single("file"), wrap(async (req, res) => {
    if (!req.file) throw new AppError(400, "Choose a file");
    ok(res, await NvPersonalMemory.create({
      owner_id: req.user._id,
      title: req.file.originalname,
      content: await extractDocumentText(req.file),
      source: req.file.originalname,
      category: req.body.category || "Imported",
      status: "proposed",
    }));
  }));
  r.patch("/memory/:id", wrap(async (req, res) => {
    assertId(req.params.id);
    const b = pick(req.body, ["title", "content", "status", "category"]);
    if (b.status && !["proposed", "confirmed", "removed"].includes(b.status)) throw new AppError(400, "Invalid memory status");
    const m = await NvPersonalMemory.findOneAndUpdate({ _id: req.params.id, ...own(req) }, { $set: b }, { returnDocument: "after", runValidators: true });
    if (!m) throw new AppError(404, "Memory not found");
    ok(res, m);
  }));

  // ---------- Published internal knowledge ----------
  r.get("/knowledge", wrap(async (_req, res) =>
    ok(res, await NvArticle.find({ audience: "internal", status: "published" })
      .select("title summary body category version publishedAt author_id")
      .limit(200)
      .lean())));

  // ---------- Office ----------
  r.get("/office", wrap(async (req, res) => ok(res, await NvOfficeDoc.find(docScope(req)).sort({ updatedAt: -1 }).limit(200).lean())));
  r.post("/office", wrap(async (req, res) =>
    ok(res, await NvOfficeDoc.create({
      owner_id: req.user._id,
      title: text(req.body.title, "File title", 200),
      kind: req.body.kind,
      content: cleanOfficeContent(req.body.content || {}, req.body.kind),
      status: "draft",
    }))));
  r.post("/office/import", upload.single("file"), wrap(async (req, res) => {
    if (!req.file) throw new AppError(400, "Choose a file");
    const parsed = await importOfficeFile(req.file);
    ok(res, await NvOfficeDoc.create({
      title: req.file.originalname,
      kind: parsed.kind,
      owner_id: req.user._id,
      content: cleanOfficeContent(parsed.content, parsed.kind),
      importedFrom: req.file.originalname,
    }));
  }));
  r.get("/office/:id", wrap(async (req, res) => ok(res, await document(req))));
  r.patch("/office/:id", wrap(async (req, res) => {
    const d = await document(req, true);
    assertRevision(d.__v, req.body.revision);
    const content = cleanOfficeContent(req.body.content ?? d.content, d.kind);
    const saved = await NvOfficeDoc.findOneAndUpdate(
      { _id: d._id, __v: d.__v },
      {
        $set: { ...pick(req.body, ["title", "status"]), content, lastEditedBy: req.user._id },
        $push: { versions: { version: d.__v + 1, content: d.content, at: new Date(), by: req.user._id } },
        $inc: { __v: 1 },
      },
      { returnDocument: "after", runValidators: true },
    );
    if (!saved) throw new AppError(409, "File changed; refresh before saving");
    ok(res, saved);
  }));
  r.put("/office/:id/share", wrap(async (req, res) => {
    const d = await document(req, true);
    if (id(d.owner_id) !== id(req.user._id)) throw new AppError(403, "Only the owner can share");
    const member = await NvTeamMember.findOne({ email: String(req.body.email || "").toLowerCase(), status: "active" });
    if (!member?.user_id) throw new AppError(404, "Active staff recipient not found");
    if (!["view", "edit", "comment"].includes(req.body.permission)) throw new AppError(400, "Invalid permission");
    const existing = d.sharedWith.find((s) => id(s.user_id) === id(member.user_id));
    if (existing) existing.permission = req.body.permission;
    else d.sharedWith.push({ user_id: member.user_id, permission: req.body.permission });
    await d.save();
    ok(res, d);
  }));
  r.get("/office/:id/export", wrap(async (req, res) => {
    const d = await document(req), out = await exportOfficeDocument(d);
    res.setHeader("Content-Disposition", `attachment; filename="novya-${d._id}.${out.extension}"`);
    res.type(out.mime).send(out.buffer);
  }));

  // ---------- Media ----------
  r.get("/assets", wrap(async (req, res) =>
    ok(res, (await NvAsset.find(await assetReadScope(req)).sort({ updatedAt: -1 }).limit(300).lean())
      .map((a) => ({ ...a, canEdit: id(a.uploadedBy) === id(req.user._id) })))));
  r.get("/assets/:id", wrap(async (req, res) => {
    const a = await asset(req);
    ok(res, { ...a.toObject(), canEdit: id(a.uploadedBy) === id(req.user._id) });
  }));
  r.get("/assets/:id/content", wrap(async (req, res) => {
    const a = await asset(req);
    if (!a.file?.storageKey) throw new AppError(404, "File content is not locally available");
    const name = path.basename(a.file.storageKey);
    if (name !== a.file.storageKey) throw new AppError(400, "Invalid file reference");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", `attachment; filename="asset-${a._id}"`);
    const body = await readFile(path.join(assetRoot, name)).catch((e) => {
      if (e.code === "ENOENT") throw new AppError(404, "File content is not available");
      throw e;
    });
    res.type(a.file.mime || "application/octet-stream").send(body);
  }));
  async function saveAsset(req, replacing) {
    if (!req.file) throw new AppError(400, "Choose a file");
    if (!["image/png", "image/jpeg", "image/webp", "application/pdf", "text/plain", "text/csv"].includes(req.file.mimetype))
      throw new AppError(400, "Use PNG, JPG, WebP, PDF, TXT or CSV");
    const key = crypto.randomUUID();
    await mkdir(assetRoot, { recursive: true });
    await writeFile(path.join(assetRoot, key), req.file.buffer);
    const file = { storageKey: key, mime: req.file.mimetype, sizeBytes: req.file.size };
    const checksum = crypto.createHash("sha256").update(req.file.buffer).digest("hex");
    if (replacing) {
      const a = await asset(req, true);
      a.versions.push({ url: a.file.storageKey, by: req.user._id, note: String(req.body.note || "Previous file").slice(0, 300) });
      a.file = file;
      a.checksum = checksum;
      await a.save();
      return a;
    }
    return NvAsset.create({
      name: req.file.originalname,
      type: req.file.mimetype.startsWith("image/") ? "image" : "document",
      file,
      uploadedBy: req.user._id,
      source: "upload",
      checksum,
    });
  }
  r.post("/assets", upload.single("file"), wrap(async (req, res) => ok(res, await saveAsset(req, false))));
  r.post("/assets/:id/replace", upload.single("file"), wrap(async (req, res) => {
    await asset(req, true);
    ok(res, await saveAsset(req, true));
  }));
  r.patch("/assets/:id", wrap(async (req, res) => {
    const a = await asset(req, true);
    a.set(pick(req.body, ["name", "tags", "folder"]));
    await a.save();
    ok(res, a);
  }));
  r.get("/collections", wrap(async (req, res) =>
    ok(res, (await NvCollection.find({ org_id: null, $or: [{ createdBy: req.user._id }, { "members.user_id": req.user._id }] }).lean())
      .map((c) => ({ ...c, canManage: id(c.createdBy) === id(req.user._id) })))));
  r.post("/collections", wrap(async (req, res) =>
    ok(res, await NvCollection.create({
      name: text(req.body.name, "Collection name", 200),
      description: req.body.description,
      createdBy: req.user._id,
      visibility: "private",
    }))));
  r.patch("/collections/:id", wrap(async (req, res) => {
    assertId(req.params.id);
    const c = await NvCollection.findOne({ _id: req.params.id, org_id: null, createdBy: req.user._id });
    if (!c) throw new AppError(404, "Owned collection not found");
    if (req.body.assets) {
      if (!Array.isArray(req.body.assets) || req.body.assets.length > 300) throw new AppError(400, "Invalid assets");
      const count = await NvAsset.countDocuments({
        _id: { $in: req.body.assets },
        org_id: null,
        $or: [{ uploadedBy: req.user._id }, { source: "brand_kit" }],
      });
      if (count !== new Set(req.body.assets).size) throw new AppError(403, "Asset outside your library");
      c.assets = req.body.assets;
    }
    if (req.body.email) {
      const m = await NvTeamMember.findOne({ email: String(req.body.email).toLowerCase(), status: "active" });
      if (!m) throw new AppError(404, "Active staff recipient not found");
      if (!c.members.some((x) => id(x.user_id) === id(m.user_id)))
        c.members.push({ user_id: m.user_id, permission: req.body.permission === "edit" ? "edit" : "view" });
    }
    if (req.body.name) c.name = text(req.body.name, "Collection name", 200);
    await c.save();
    ok(res, c);
  }));
  r.get("/brand-kits", wrap(async (_req, res) => ok(res, await NvBrandKit.find({ org_id: null }).lean())));

  // ---------- Calendar (personal + attending events only) ----------
  r.get("/calendar", wrap(async (req, res) => {
    const q = { cancelledAt: null, $or: [own(req), { attendees: req.user._id }] };
    if (req.query.from || req.query.to) {
      validDate(req.query.from);
      validDate(req.query.to);
      q.startsAt = {};
      if (req.query.from) q.startsAt.$gte = new Date(req.query.from);
      if (req.query.to) q.startsAt.$lte = new Date(req.query.to);
    }
    ok(res, await NvCalendarEvent.find(q).sort({ startsAt: 1 }).limit(500).lean());
  }));
  r.post("/calendar", wrap(async (req, res) => {
    const b = pick(req.body, ["title", "description", "startsAt", "endsAt", "location", "kind", "meetingUrl"]);
    b.title = text(b.title, "Event title", 200);
    validDate(b.startsAt);
    validDate(b.endsAt);
    if (!b.startsAt || !b.endsAt || new Date(b.startsAt) >= new Date(b.endsAt)) throw new AppError(400, "End time must be after start time");
    if (b.meetingUrl && !/^https?:\/\//i.test(b.meetingUrl)) throw new AppError(400, "Meeting URL must use HTTP or HTTPS");
    ok(res, await NvCalendarEvent.create({ ...b, owner_id: req.user._id, visibility: "private" }));
  }));
  r.patch("/calendar/:id", wrap(async (req, res) => {
    assertId(req.params.id);
    const e = await NvCalendarEvent.findOne({ _id: req.params.id, ...own(req) });
    if (!e) throw new AppError(404, "Owned event not found");
    const b = pick(req.body, ["title", "description", "startsAt", "endsAt", "location", "meetingUrl"]);
    validDate(b.startsAt);
    validDate(b.endsAt);
    if (new Date(b.startsAt || e.startsAt) >= new Date(b.endsAt || e.endsAt)) throw new AppError(400, "End time must be after start time");
    if (b.meetingUrl && !/^https?:\/\//i.test(b.meetingUrl)) throw new AppError(400, "Invalid meeting URL");
    e.set(b);
    await e.save();
    ok(res, e);
  }));
  r.delete("/calendar/:id", wrap(async (req, res) => {
    assertId(req.params.id);
    const event = await NvCalendarEvent.findOneAndUpdate(
      { _id: req.params.id, ...own(req), cancelledAt: null },
      { $set: { cancelledAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!event) throw new AppError(404, "Owned event not found");
    await logAudit(req, { action: `Personal ${label} event cancelled`, entityType: "NvCalendarEvent", entityId: event._id, before: event.toObject() });
    ok(res, { cancelled: true });
  }));

  // ---------- Internal Inbox (staff-only threads) ----------
  r.get("/recipients", wrap(async (req, res) =>
    ok(res, await NvTeamMember.find({ status: "active", user_id: { $nin: [req.user._id, null] } })
      .select("user_id name email title avatar")
      .limit(300)
      .lean())));
  async function staffUserIds() {
    return NvTeamMember.find({ status: { $in: ["active", "on_leave"] } }).distinct("user_id");
  }
  r.get("/threads", wrap(async (req, res) => {
    const staffIds = await staffUserIds();
    ok(res, await Inbox.find({
      $and: [{ participants: req.user._id }, { participants: { $not: { $elemMatch: { $nin: staffIds } } } }],
    })
      .populate("participants", "name email profileImage")
      .sort({ lastMessageAt: -1 })
      .limit(100)
      .lean());
  }));
  r.post("/threads", wrap(async (req, res) => {
    assertId(req.body.recipientId);
    if (!(await NvTeamMember.exists({ user_id: req.body.recipientId, status: "active" })))
      throw new AppError(404, "Active staff recipient not found");
    const content = text(req.body.content, "Message", 10000), participants = [req.user._id, req.body.recipientId];
    let thread = await Inbox.findOne({ isGroup: false, participants: { $all: participants, $size: 2 } });
    if (!thread) thread = new Inbox({ participants, createdBy: req.user._id });
    thread.messages.push({ sender_id: req.user._id, content, sentAt: new Date() });
    thread.lastMessage = content;
    thread.lastMessageAt = new Date();
    await thread.save();
    await createNotifications({ recipients: thread.participants.filter((p) => id(p) !== id(req.user._id)), sender: req.user._id, type: "message", title: `New message from ${req.user.name}`, body: content.slice(0, 200), link: "/inbox" });
    ok(res, thread);
  }));
  r.post("/threads/:id/messages", wrap(async (req, res) => {
    assertId(req.params.id);
    const t = await Inbox.findOne({ _id: req.params.id, participants: req.user._id });
    if (!t) throw new AppError(404, "Conversation not found");
    const staffIds = await NvTeamMember.find({ user_id: { $in: t.participants }, status: { $in: ["active", "on_leave"] } }).distinct("user_id");
    if (t.participants.some((p) => !staffIds.some((s) => id(s) === id(p)))) throw new AppError(404, "Staff conversation not found");
    const content = text(req.body.content, "Message");
    t.messages.push({ sender_id: req.user._id, content, sentAt: new Date() });
    t.lastMessage = content;
    t.lastMessageAt = new Date();
    await t.save();
    await createNotifications({ recipients: t.participants.filter((p) => id(p) !== id(req.user._id)), sender: req.user._id, type: "message", title: `New message from ${req.user.name}`, body: content.slice(0, 200), link: "/inbox" });
    ok(res, t);
  }));

  // ---------- Personal requests (privacy / support) ----------
  r.get("/requests", wrap(async (req, res) =>
    ok(res, await NvSalesRequest.find(own(req)).sort({ createdAt: -1 }).limit(100).lean())));
  r.post("/requests", wrap(async (req, res) => {
    if (!["support", "privacy"].includes(req.body.kind)) throw new AppError(400, "Request kind must be support or privacy");
    ok(res, await NvSalesRequest.create({
      kind: req.body.kind,
      description: String(req.body.description || "").slice(0, 4000),
      reference: String(req.body.reference || "").slice(0, 200),
      title: text(req.body.title, "Request title", 200),
      owner_id: req.user._id,
    }));
  }));

  // ---------- Account, sessions, connections ----------
  r.get("/account", wrap(async (req, res) =>
    ok(res, {
      _id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      phoneNumber: req.user.phoneNumber,
      profileImage: req.user.profileImage,
      mfaEnabled: !!req.user.mfa?.enabled,
      currentSession: req.auth?.sid,
      role: req.staff.role_id.slug,
      title: req.staff.title || "",
      location: req.staff.employment?.location || "",
      startDate: req.staff.employment?.startDate || null,
    })));
  r.patch("/account", wrap(async (req, res) => {
    if (req.body.name !== undefined) text(req.body.name, "Name", 150);
    req.user.set(pick(req.body, ["name", "phoneNumber"]));
    await req.user.save();
    ok(res, { name: req.user.name, email: req.user.email, phoneNumber: req.user.phoneNumber });
  }));
  r.get("/sessions", wrap(async (req, res) =>
    ok(res, (await NvAuthSession.find({
      user_id: req.user._id,
      tokenVersion: req.user.tokenVersion || 0,
      revokedAt: null,
      expiresAt: { $gt: new Date() },
    }).select("userAgent createdAt expiresAt").lean()).map((s) => ({ ...s, current: id(s._id) === req.auth?.sid })))));
  r.delete("/sessions/:id", wrap(async (req, res) => {
    assertId(req.params.id);
    const s = await NvAuthSession.findOneAndUpdate(
      { _id: req.params.id, user_id: req.user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!s) throw new AppError(404, "Session not found");
    ok(res, { revoked: true, current: id(s._id) === req.auth?.sid });
  }));
  r.get("/connections", wrap(async (req, res) => {
    const u = await User.findById(req.user._id)
      .select("emailProviders.provider emailProviders.providerEmail emailProviders.scopes emailProviders.connectedAt emailProviders.updatedAt")
      .lean();
    ok(res, (u?.emailProviders || []).map((p) => ({
      provider: p.provider, email: p.providerEmail, scopes: p.scopes, connectedAt: p.connectedAt, updatedAt: p.updatedAt,
    })));
  }));
  r.delete("/connections/:provider", wrap(async (req, res) => {
    if (!["gmail", "outlook"].includes(req.params.provider)) throw new AppError(400, "Unsupported provider");
    await User.updateOne({ _id: req.user._id }, { $pull: { emailProviders: { provider: req.params.provider } } });
    await logAudit(req, {
      action: "Personal email connection revoked", category: "security", entityType: "User", entityId: req.user._id,
      meta: { provider: req.params.provider },
    });
    ok(res, { disconnected: true });
  }));

  return r;
}
