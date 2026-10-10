import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { assertId, genCode, ok, created, paginate, searchFilter, daysAgo, startOfMonth } from "../utils/novyaHelpers.js";
import { NvLiveSession, NvLiveEvent } from "../model/novyaLive.model.js";
import { NvOrganization } from "../model/novyaOrg.model.js";
import { NvApproval } from "../model/novyaOps.model.js";
import { NvIncident } from "../model/novyaDevops.model.js";
import { getIO } from "../utils/novyaRealtime.js";
import { findTenantAccess, requireTenantAccess } from "../utils/novyaTenantAccess.js";

/** Emit a realtime event to every connected admin (room "novya:admin") and persist it */
export const pushLiveEvent = async (payload) => {
  const ev = await NvLiveEvent.create(payload);
  getIO()?.to("novya:admin").emit("novya:live:event", ev);
  return ev;
};

/** GET /novya/live/overview */
export const liveOverview = catchAsync(async (req, res) => {
  const [liveNow, handledToday, review, orgsActive, orgsTotal, events, sessions, byOrg, incidents, approvals] = await Promise.all([
    NvLiveSession.countDocuments({ status: { $in: ["active", "handoff"] } }),
    NvLiveSession.countDocuments({ startedAt: { $gte: new Date(new Date().setHours(0, 0, 0, 0)) } }),
    NvLiveSession.countDocuments({ status: "needs_review" }),
    NvOrganization.countDocuments({ status: "active", lastActiveAt: { $gte: daysAgo(1) } }),
    NvOrganization.countDocuments({ status: { $ne: "churned" } }),
    NvLiveEvent.find(req.query.kind && req.query.kind !== "all" ? { kind: req.query.kind } : {}).sort({ at: -1 }).limit(20).lean(),
    NvLiveSession.find({ status: { $in: ["active", "handoff"] }, handledBy: "kora" }).select("session_code org_id channel status handledBy startedAt").sort({ startedAt: -1 }).limit(5).populate("org_id", "name").lean(),
    NvLiveSession.aggregate([{ $match: { status: { $in: ["active", "handoff"] } } }, { $group: { _id: "$org_id", live: { $sum: 1 }, channels: { $addToSet: "$channel" } } }, { $sort: { live: -1 } }, { $limit: 5 }, { $lookup: { from: "nvorganizations", localField: "_id", foreignField: "_id", as: "org" } }]),
    NvIncident.countDocuments({ status: { $ne: "resolved" } }),
    NvApproval.countDocuments({ status: "pending" }),
  ]);
  ok(res, {
    kpis: { liveNow, handledToday, needsAttention: review + incidents + approvals, organizationsActive: orgsActive, organizationsTotal: orgsTotal },
    realtimeActivity: events,
    activeOrganizations: byOrg.map((o) => ({ org_id: o._id, name: o.org[0]?.name, live: o.live, channels: o.channels, region: o.org[0]?.region })),
    activeKoraSessions: sessions,
  }, "Live overview");
});

export const listSessions = catchAsync(async (req, res) => {
  const filter = { ...searchFilter(req.query.q, ["session_code"]) };
  ["status", "channel", "org_id", "handledBy"].forEach((k) => req.query[k] && (filter[k] = req.query[k]));
  if (req.query.flagged === "true") filter.flagged = true;
  const { data, meta } = await paginate(NvLiveSession, filter, req.query, { sortBy: "startedAt", select: "session_code org_id channel status handledBy startedAt durationSec flagged", populate: [{ path: "org_id", select: "name" }] });
  const [active, handoff, review] = await Promise.all([NvLiveSession.countDocuments({ status: "active" }), NvLiveSession.countDocuments({ status: "handoff" }), NvLiveSession.countDocuments({ status: "needs_review" })]);
  ok(res, data, "Sessions fetched", { meta: { ...meta, counts: { active, handoff, needsReview: review } } });
});

export const getSession = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const s = await NvLiveSession.findById(req.params.id).populate("org_id", "name org_code region").populate("agent_id", "name");
  if (!s) throw new AppError(404, "Session not found");
  const grant=await findTenantAccess(req.user,s.org_id?._id,"live.read");
  const data=s.toObject();
  if(!grant){delete data.transcript;delete data.topic;delete data.contact;delete data.outcome;delete data.intervention;delete data.intent;delete data.provider;}
  else await requireTenantAccess(req,s.org_id._id,"live.read");
  data.tenantAccess={allowed:!!grant,scope:grant?.scope,expiresAt:grant?.expiresAt,orgId:s.org_id?._id};
  ok(res, data, "Session fetched");
});

export const createSession = catchAsync(async (req, res) => {
  const s = await NvLiveSession.create({ session_code: genCode("LIV"), ...req.body });
  await pushLiveEvent({ kind: "ai", text: `New ${s.channel} session`, org_id: s.org_id, channel: s.channel, status: "active", ref: { model: "NvLiveSession", id: s._id } });
  getIO()?.to("novya:admin").emit("novya:live:session", {session:s._id,org_id:s.org_id,status:s.status,channel:s.channel});
  created(res, s, "Session created");
});

/** POST /novya/live/sessions/:id/intervene { kind: join|takeover|end|escalate, note } */
export const intervene = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { kind, note = "" } = req.body;
  if (!["join", "takeover", "whisper", "end", "escalate"].includes(kind)) throw new AppError(400, "Invalid intervention kind");
  const s = await NvLiveSession.findById(req.params.id);
  if (!s) throw new AppError(404, "Session not found");
  if(s.status==="completed")throw new AppError(400,"This session has already ended");
  if(note.trim().length<10)throw new AppError(400,"A purpose of at least 10 characters is required");
  await requireTenantAccess(req,s.org_id,"live.intervene");
  s.intervention = { by: req.user._id, at: new Date(), kind, note };
  if (kind === "takeover") { s.handledBy = "human"; s.agent_id = req.user._id; s.status = "handoff"; }
  if (kind === "end") { s.status = "completed"; s.endedAt = new Date(); s.durationSec = Math.round((Date.now() - s.startedAt) / 1000); }
  if (kind === "escalate") s.flagged = true;
  s.transcript.push({ from: "system", text: `${req.user.name} ${kind}${note ? `: ${note}` : ""}` });
  await s.save();
  await pushLiveEvent({ kind: "team", text: `${req.user.name} ${kind === "join" ? "joined" : kind} a live session`, org_id: s.org_id, channel: s.channel, status: kind === "join" ? "joined" : "handoff", ref: { model: "NvLiveSession", id: s._id } });
  getIO()?.to("novya:admin").emit("novya:live:session", {session:s._id,org_id:s.org_id,status:s.status,channel:s.channel});
  ok(res, s, "Intervention recorded");
});

export const postTranscript = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { from = "agent", text } = req.body;
  if (!text) throw new AppError(400, "text is required");
  const session=await NvLiveSession.findById(req.params.id).select("org_id");if(!session)throw new AppError(404,"Session not found");
  await requireTenantAccess(req,session.org_id,"live.intervene");
  const s = await NvLiveSession.findByIdAndUpdate(req.params.id, { $push: { transcript: { from, text } } }, { new: true });
  if (!s) throw new AppError(404, "Session not found");
  getIO()?.to("novya:admin").emit("novya:live:transcript", { session: s._id, at: new Date() });
  ok(res, s, "Transcript updated");
});

/** GET /novya/live/channels — channel overview (calls, WhatsApp, website chat ...) */
export const channelOverview = catchAsync(async (req, res) => {
  const since = startOfMonth();
  const rows = await NvLiveSession.aggregate([
    { $match: { startedAt: { $gte: since } } },
    { $group: { _id: "$channel", total: { $sum: 1 }, active: { $sum: { $cond: [{ $in: ["$status", ["active", "handoff"]] }, 1, 0] } }, failed: { $sum: { $cond: [{ $eq: ["$status", "failed"] }, 1, 0] } }, avgDuration: { $avg: "$durationSec" }, handoffs: { $sum: { $cond: [{ $eq: ["$handledBy", "human"] }, 1, 0] } } } },
  ]);
  const total = rows.reduce((s, r) => s + r.total, 0);
  ok(res, {
    totals: { sessions: total, active: rows.reduce((s, r) => s + r.active, 0), avgDurationSec: Math.round(rows.reduce((s, r) => s + (r.avgDuration || 0) * r.total, 0) / (total || 1)) },
    channels: NvLiveSession.schema.path("channel").enumValues.map((channel) => {
      const r = rows.find((row) => row._id === channel);
      return { channel, sessions: r?.total ?? 0, active: r?.active ?? 0,
        failureRatePct: r?.total ? Math.round((r.failed / r.total) * 1000) / 10 : null,
        avgDurationSec: r?.avgDuration != null ? Math.round(r.avgDuration) : null,
        humanHandoffPct: r?.total ? Math.round((r.handoffs / r.total) * 1000) / 10 : null };
    }),
  }, "Channel overview");
});

export const channelDetail = catchAsync(async (req, res) => {
  const channel = req.params.channel;
  if (!NvLiveSession.schema.path("channel").enumValues.includes(channel)) throw new AppError(400, "Invalid channel");
  const [recent, byOrg, daily] = await Promise.all([
    NvLiveSession.find({ channel }).sort({ startedAt: -1 }).limit(20).select("session_code org_id channel status handledBy startedAt durationSec flagged").populate("org_id", "name").lean(),
    NvLiveSession.aggregate([{ $match: { channel, startedAt: { $gte: daysAgo(30) } } }, { $group: { _id: "$org_id", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 5 }]),
    NvLiveSession.aggregate([{ $match: { channel, startedAt: { $gte: daysAgo(14) } } }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$startedAt" } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
  ]);
  ok(res, { channel, recent, topOrganizations: byOrg, daily }, "Channel detail");
});

/** GET /novya/live/organizations — location/organization view */
export const organizationsLive = catchAsync(async (req, res) => {
  const rows = await NvLiveSession.aggregate([{ $match: { status: { $in: ["active", "handoff"] } } }, { $group: { _id: "$org_id", live: { $sum: 1 } } }]);
  const orgs = await NvOrganization.find({ status: { $in: ["active", "trial", "onboarding"] } }).select("name org_code region country locations status").lean();
  const m = Object.fromEntries(rows.map((r) => [String(r._id), r.live]));
  ok(res, orgs.map((o) => ({ ...o, liveSessions: m[String(o._id)] || 0 })), "Organizations live view");
});

export const listEvents = catchAsync(async (req, res) => {
  const filter = req.query.kind ? { kind: req.query.kind } : {};
  const { data, meta } = await paginate(NvLiveEvent, filter, req.query, { sortBy: "at" });
  ok(res, data, "Events fetched", { meta });
});
