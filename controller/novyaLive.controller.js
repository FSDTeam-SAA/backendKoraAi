import AppError from "../errors/AppError.js";
import mongoose from "mongoose";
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
    NvLiveSession.countDocuments({ $or: [{status:"needs_review"},{flagged:true,status:{$nin:["completed","failed"]}}] }),
    NvOrganization.countDocuments({ status: "active", lastActiveAt: { $gte: daysAgo(1) } }),
    NvOrganization.countDocuments({ status: { $ne: "churned" } }),
    NvLiveEvent.find(req.query.kind && req.query.kind !== "all" ? { kind: req.query.kind } : {}).sort({ at: -1 }).limit(20).populate("org_id","name").lean(),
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
  ["status", "channel", "handledBy"].forEach((k) => {
    if (req.query[k]) {
      if (!NvLiveSession.schema.path(k).enumValues.includes(req.query[k])) throw new AppError(400, `Invalid ${k}`);
      filter[k] = req.query[k];
    }
  });
  if(req.query.org_id){assertId(req.query.org_id,"organization");filter.org_id=req.query.org_id;}
  if (req.query.flagged === "true") filter.flagged = true;
  if(req.query.live === "true")filter.status={$in:["active","handoff"]};
  if(req.query.attention === "true")filter.$and=[{$or:[{status:"needs_review"},{flagged:true,status:{$nin:["completed","failed"]}}]}];
  const { data, meta } = await paginate(NvLiveSession, filter, {...req.query,sortBy:"startedAt"}, { sortBy: "startedAt", select: "session_code org_id location_id channel status handledBy startedAt durationSec flagged", populate: [{ path: "org_id", select: "name" }] });
  const [active, handoff, review] = await Promise.all([NvLiveSession.countDocuments({ status: "active" }), NvLiveSession.countDocuments({ status: "handoff" }), NvLiveSession.countDocuments({ status: "needs_review" })]);
  ok(res, data, "Sessions fetched", { meta: { ...meta, counts: { active, handoff, needsReview: review } } });
});

export const getSession = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const s = await NvLiveSession.findById(req.params.id).populate("org_id", "name org_code region").populate("agent_id", "name");
  if (!s) throw new AppError(404, "Session not found");
  const grant=await findTenantAccess(req.user,s.org_id?._id,"live.read");
  const data=s.toObject();
  if(!grant){delete data.transcript;delete data.topic;delete data.contact;delete data.outcome;delete data.intervention;delete data.intent;delete data.aiNotes;delete data.provider;}
  else await requireTenantAccess(req,s.org_id._id,"live.read");
  data.tenantAccess={allowed:!!grant,scope:grant?.scope,expiresAt:grant?.expiresAt,orgId:s.org_id?._id};
  ok(res, data, "Session fetched");
});

export const createSession = catchAsync(async (req, res) => {
  if(req.body.location_id){
    assertId(req.body.location_id,"location");assertId(req.body.org_id,"organization");
    if(!await NvOrganization.exists({_id:req.body.org_id,"locations._id":req.body.location_id}))throw new AppError(400,"Location does not belong to this organization");
  }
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
  if(["completed","failed"].includes(s.status))throw new AppError(400,"This session has already ended");
  if(typeof note!=="string"||note.trim().length<10||note.length>1000)throw new AppError(400,"A purpose between 10 and 1000 characters is required");
  await requireTenantAccess(req,s.org_id,"live.intervene");
  s.intervention = { by: req.user._id, at: new Date(), kind, note };
  if (kind === "takeover") { s.handledBy = "human"; s.agent_id = req.user._id; s.status = "handoff"; }
  if (kind === "end") { s.status = "completed"; s.endedAt = new Date(); s.durationSec = Math.round((Date.now() - s.startedAt) / 1000); }
  if (kind === "escalate") { s.flagged = true; s.status = "needs_review"; }
  s.transcript.push({ from: "system", text: `${req.user.name} ${kind}${note ? `: ${note}` : ""}` });
  await s.save();
  await pushLiveEvent({ kind: "team", text: `${req.user.name} ${kind === "join" ? "joined" : kind} a live session`, org_id: s.org_id, channel: s.channel, status: kind === "end" ? "completed" : kind === "escalate" ? "review" : kind === "takeover" ? "handoff" : "joined", ref: { model: "NvLiveSession", id: s._id } });
  getIO()?.to("novya:admin").emit("novya:live:session", {session:s._id,org_id:s.org_id,status:s.status,channel:s.channel});
  ok(res, s, "Intervention recorded");
});

export const postTranscript = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const { from = "agent", text } = req.body;
  if (typeof text!=="string"||!text.trim()||text.length>10000) throw new AppError(400, "Transcript text must be between 1 and 10000 characters");
  if (from!=="agent") throw new AppError(400, "Admin transcript entries must be from an agent");
  const session=await NvLiveSession.findById(req.params.id).select("org_id status");if(!session)throw new AppError(404,"Session not found");
  if(["completed","failed"].includes(session.status))throw new AppError(400,"This session has already ended");
  await requireTenantAccess(req,session.org_id,"live.intervene");
  const s = await NvLiveSession.findByIdAndUpdate(req.params.id, { $push: { transcript: { from, text } } }, { returnDocument: 'after' });
  if (!s) throw new AppError(404, "Session not found");
  getIO()?.to("novya:admin").emit("novya:live:transcript", { session: s._id, at: new Date() });
  ok(res, s, "Transcript updated");
});

const attentionFilter = { $or: [{ status: "needs_review" }, { flagged: true, status: { $nin: ["completed", "failed"] } }] };
export const summarizeChannels = async (channel) => {
  const month = startOfMonth(), today = new Date(new Date().setHours(0, 0, 0, 0));
  const monthly = { $gte: ["$startedAt", month] };
  const completedSample = { $and: [monthly, { $eq: ["$status", "completed"] }] };
  const attention = { $or: [{ $eq: ["$status", "needs_review"] }, { $and: [{ $eq: ["$flagged", true] }, { $not: [{ $in: ["$status", ["completed", "failed"]] }] }] }] };
  const rows = await NvLiveSession.aggregate([
    { $match: { ...(channel ? { channel } : {}), $or: [{ startedAt: { $gte: month } }, { status: { $in: ["active", "handoff", "needs_review"] } }, { flagged: true, status: { $nin: ["completed", "failed"] } }] } },
    { $group: { _id: "$channel", total: { $sum: { $cond: [monthly, 1, 0] } },
      active: { $sum: { $cond: [{ $in: ["$status", ["active", "handoff"]] }, 1, 0] } },
      today: { $sum: { $cond: [{ $gte: ["$startedAt", today] }, 1, 0] } },
      needsAttention: { $sum: { $cond: [attention, 1, 0] } },
      failed: { $sum: { $cond: [{ $and: [monthly, { $eq: ["$status", "failed"] }] }, 1, 0] } },
      avgDuration: { $avg: { $cond: [completedSample, "$durationSec", null] } },
      durationSamples: { $sum: { $cond: [completedSample, 1, 0] } },
      handoffs: { $sum: { $cond: [{ $and: [monthly, { $eq: ["$handledBy", "human"] }] }, 1, 0] } },
    } },
  ]);
  return NvLiveSession.schema.path("channel").enumValues.filter(c => !channel || c === channel).map(channel => {
    const r = rows.find(row => row._id === channel);
    return { channel, sessions: r?.total ?? 0, active: r?.active ?? 0, today: r?.today ?? 0, needsAttention: r?.needsAttention ?? 0,
      failureRatePct: r?.total ? Math.round(r.failed / r.total * 1000) / 10 : null,
      avgDurationSec: r?.avgDuration != null ? Math.round(r.avgDuration) : null, durationSamples: r?.durationSamples ?? 0,
      humanHandoffPct: r?.total ? Math.round(r.handoffs / r.total * 1000) / 10 : null };
  });
};
export const channelOverview = catchAsync(async (req, res) => {
  const channels = await summarizeChannels();
  const samples = channels.reduce((sum, c) => sum + c.durationSamples, 0);
  ok(res, { channels, totals: {
    sessions: channels.reduce((sum,c)=>sum+c.sessions,0), active: channels.reduce((sum,c)=>sum+c.active,0),
    today: channels.reduce((sum,c)=>sum+c.today,0), needsAttention: channels.reduce((sum,c)=>sum+c.needsAttention,0),
    avgDurationSec: samples ? Math.round(channels.reduce((sum,c)=>sum+(c.avgDurationSec??0)*c.durationSamples,0)/samples) : null,
  } }, "Channel overview");
});
export const channelDetail = catchAsync(async (req, res) => {
  const channel = req.params.channel;
  if (!NvLiveSession.schema.path("channel").enumValues.includes(channel)) throw new AppError(400, "Invalid channel");
  const [recent, byOrg, daily, metrics, events, attention] = await Promise.all([
    NvLiveSession.find({ channel }).sort({ startedAt: -1 }).limit(20).select("session_code org_id channel status handledBy startedAt durationSec flagged").populate("org_id", "name").lean(),
    NvLiveSession.aggregate([{ $match: { channel, startedAt: { $gte: daysAgo(30) } } }, { $group: { _id: "$org_id", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 5 }]),
    NvLiveSession.aggregate([{ $match: { channel, startedAt: { $gte: daysAgo(14) } } }, { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$startedAt" } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    summarizeChannels(channel),
    NvLiveEvent.find({ channel }).sort({at:-1}).limit(10).populate("org_id","name").lean(),
    NvLiveSession.find({ channel, ...attentionFilter }).sort({startedAt:-1}).limit(5).select("session_code org_id channel status flagged").populate("org_id","name").lean(),
  ]);
  ok(res, { channel, recent, topOrganizations: byOrg, daily, metrics: metrics[0], events, attention }, "Channel detail");
});
/** GET /novya/live/organizations â€” location/organization view */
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


/** Location context exposes only operational metadata without a tenant grant. */
export const organizationLiveDetail = catchAsync(async (req,res) => {
  assertId(req.params.id);
  const org = await NvOrganization.findById(req.params.id).select("name org_code region country locations status members").lean();
  if(!org)throw new AppError(404,"Organization not found");
  const filter={org_id:new mongoose.Types.ObjectId(req.params.id),status:{$in:["active","handoff","needs_review"]}};
  if(req.query.location_id){
    assertId(req.query.location_id,"location");
    if(!org.locations.some(location=>String(location._id)===req.query.location_id))throw new AppError(404,"Location not found in this organization");
    filter.location_id=new mongoose.Types.ObjectId(req.query.location_id);
  }
  const [sessions,grant]=await Promise.all([
    NvLiveSession.find(filter).select("session_code org_id location_id channel status handledBy startedAt durationSec flagged").populate("org_id","name").sort({startedAt:-1}).limit(100).lean(),
    findTenantAccess(req.user,org._id,"live.read"),
  ]);
  if(grant)await requireTenantAccess(req,org._id,"live.read");
  const members=grant?org.members:undefined;delete org.members;
  ok(res,{organization:org,sessions,members,tenantAccess:{allowed:!!grant,scope:grant?.scope,expiresAt:grant?.expiresAt,orgId:org._id}},"Organization live context");
});
