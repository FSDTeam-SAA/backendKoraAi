import express from "express";
import {
  NvTeamMember,
  NvCandidate,
  NvTimeOff,
} from "../model/novyaTeam.model.js";
import { NvPeopleRequest } from "../model/hrExperience.model.js";
import { NvApproval } from "../model/novyaOps.model.js";
import { peopleIds } from "../utils/hrScope.js";
import { decideApproval } from "../utils/novyaApprovals.js";
import { requireFreshAuth } from "../middleware/freshAuth.js";
import { genCode, assertId, logAudit } from "../utils/novyaHelpers.js";
import { text, validDate } from "../utils/salesExperience.js";
import { teamOnly } from "./staffExperienceCore.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../errors/AppError.js";
const r = express.Router(),
  w = catchAsync,
  ok = (res, data) => res.json({ success: true, data });
const capability = (req, permission) => {
  if (!req.staffPerms.has(permission))
    throw new AppError(403, permission + " capability required");
};
r.post(
  "/people",
  w(async (req, res) => {
    capability(req, "people.create");
    const b = req.body;
    const email = text(b.email, "Work email", 200).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new AppError(400, "Valid work email required");
    if (await NvTeamMember.exists({ email }))
      throw new AppError(409, "A member with this email already exists");
    validDate(b.startDate);
    const m = await NvTeamMember.create({
      member_code: genCode("MEM"),
      name: text(b.name, "Full name", 150),
      email,
      title: text(b.title, "Job title", 150),
      status: "invited",
      employment: {
        hrOwner: String(req.user._id),
        startDate: b.startDate || undefined,
        workModel: ["Remote", "Hybrid", "On-site"].includes(b.workModel)
          ? b.workModel
          : "Remote",
      },
      lifecycle: [
        {
          stage: "Workforce record prepared",
          date: new Date(),
          note: "No login identity or privileged access has been created",
        },
      ],
    });
    await logAudit(req, {
      action: "Workforce record prepared without login provisioning",
      entityType: "NvTeamMember",
      entityId: m._id,
    });
    ok(res, { _id: m._id, name: m.name, email: m.email, status: m.status });
  }),
);
r.post(
  "/candidates/:id/stage",
  requireFreshAuth,
  w(async (req, res) => {
    capability(req, "people.recruiting.decide");
    assertId(req.params.id);
    const reason = text(req.body.reason, "Panel decision evidence", 2000),
      next = req.body.stage;
    const transitions = {
      applied: ["screen", "rejected"],
      screen: ["interview", "rejected"],
      interview: ["offer", "rejected"],
      offer: ["rejected"],
    };
    if (!transitions[req.body.expectedStage]?.includes(next))
      throw new AppError(
        409,
        "Invalid stage transition; accepted offers require verified conversion",
      );
    const c = await NvCandidate.findOneAndUpdate(
      {
        _id: {
          $eq: req.params.id,
          $in: await peopleIds(req, "candidate", "recruiting"),
        },
        stage: req.body.expectedStage,
      },
      {
        $set: { stage: next },
        $push: { notes: { text: reason, by: req.user.name } },
      },
      { returnDocument: "after" },
    ).select("_id stage");
    if (!c) throw new AppError(409, "Candidate changed or assignment expired");
    await logAudit(req, {
      action: "Human recruiting stage decision recorded",
      entityType: "NvCandidate",
      entityId: c._id,
      meta: { stage: next },
    });
    ok(res, c);
  }),
);
r.get(
  "/team/approvals",
  w(async (req, res) => {
    teamOnly(req, "Head of People");
    capability(req, "people.requests.review");
    const rows = await NvPeopleRequest.find({
      owner_id: { $in: req.teamIds },
      status: "pending",
    })
      .populate("member_id", "name")
      .populate("approval_id", "status")
      .limit(200)
      .lean();
    const scoped = {
      ...req,
      headers: { ...req.headers, "x-people-purpose": "people_operations" },
    };
    const employment = await peopleIds(scoped, "member", "employment"),
      compensation = await peopleIds(scoped, "member", "compensation");
    ok(
      res,
      rows.filter((row) =>
        (row.kind === "compensation" ? compensation : employment).some(
          (id) => String(id) === String(row.member_id?._id),
        ),
      ),
    );
  }),
);
r.post(
  "/team/approvals/:id/decision",
  requireFreshAuth,
  w(async (req, res) => {
    teamOnly(req, "Head of People");
    capability(req, "people.requests.decide");
    assertId(req.params.id);
    const proposal = await NvPeopleRequest.findOne({
      _id: req.params.id,
      owner_id: { $in: req.teamIds },
    });
    if (!proposal) throw new AppError(404, "Proposal not found");
    if (String(proposal.owner_id) === String(req.user._id))
      throw new AppError(403, "Independent reviewer required");
    if (proposal.kind === "access")
      throw new AppError(403, "Admin / Security must decide access requests");
    const scoped = {
      ...req,
      headers: { ...req.headers, "x-people-purpose": "people_operations" },
    };
    if (
      !(
        await peopleIds(
          scoped,
          "member",
          proposal.kind === "compensation" ? "compensation" : "employment",
        )
      ).some((id) => String(id) === String(proposal.member_id))
    )
      throw new AppError(404, "Proposal outside delegated field scope");
    const member = await NvTeamMember.findById(proposal.member_id).select(
      "user_id",
    );
    if (String(member?.user_id) === String(req.user._id))
      throw new AppError(
        403,
        "Self-related changes require an independent reviewer",
      );
    const a = await NvApproval.findById(proposal.approval_id);
    if (!a) throw new AppError(409, "Canonical approval missing");
    await decideApproval(a, {
      decision: req.body.decision,
      note: text(req.body.note, "Decision evidence", 2000),
      user: req.user,
      req,
      executeNow: false,
    });
    await logAudit(req, {
      action:
        "Delegated people proposal reviewed; domain execution remains required",
      entityType: "NvPeopleRequest",
      entityId: proposal._id,
    });
    ok(res, {
      _id: proposal._id,
      approval_id: a._id,
      status: a.status,
      executed: false,
    });
  }),
);
export default r;
