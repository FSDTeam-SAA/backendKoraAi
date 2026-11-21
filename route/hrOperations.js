import express from "express";
import { NvWorkflowRun, NvApproval } from "../model/novyaOps.model.js";
import { NvLearningAssignment } from "../model/novyaLearn.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";
import { NvPeopleAssignment } from "../model/hrExperience.model.js";
import {
  NvPeopleCoverage,
  NvPeopleCoaching,
} from "../model/hrLeadership.model.js";
import { peopleIds } from "../utils/hrScope.js";
import { genCode, assertId, logAudit } from "../utils/novyaHelpers.js";
import { text, validDate, pick } from "../utils/salesExperience.js";
import { teamOnly } from "./staffExperienceCore.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
const r = express.Router(),
  w = catchAsync,
  ok = (res, data) => res.json({ success: true, data });
const templates = [
  [
    "hr_onboarding",
    "Prepare onboarding",
    "Confirm employment, documents, learning and access dependencies.",
  ],
  [
    "hr_offboarding",
    "Start offboarding",
    "Coordinate handover, equipment and verified IAM revocation.",
  ],
  [
    "hr_employment",
    "Employment change",
    "Review terms and effective dates before independent approval.",
  ],
  [
    "hr_role_change",
    "Request role approval",
    "Review business role changes without granting platform access.",
  ],
  [
    "hr_absence",
    "Absence coordination",
    "Validate policy, coverage and independent leave decision.",
  ],
  [
    "hr_review",
    "Start people review",
    "Prepare cycle, participants, evidence and review milestones.",
  ],
  [
    "hr_learning",
    "Learning follow-up",
    "Coordinate approved learning and due-date reminders.",
  ],
  [
    "hr_access",
    "Request access review",
    "Provide business context to the Admin / Security owner.",
  ],
  [
    "hr_document",
    "Request document",
    "Coordinate canonical Office evidence and signatures.",
  ],
].map(([key, name, description]) => ({ key, name, description }));
r.get(
  "/people-workflows",
  w(async (req, res) =>
    ok(res, {
      templates,
      runs: await NvWorkflowRun.find({
        initiatedBy: req.user._id,
        template_key: { $in: templates.map((t) => t.key) },
      })
        .populate("approval_id", "status")
        .sort({ createdAt: -1 })
        .limit(200)
        .lean(),
    }),
  ),
);
r.post(
  "/people-workflows",
  w(async (req, res) => {
    const t = templates.find((t) => t.key === req.body.template_key);
    if (!t) throw new AppError(400, "Unknown people workflow");
    assertId(req.body.member_id);
    const purpose = text(req.body.purpose, "Purpose", 200);
    const scoped = {
      ...req,
      headers: { ...req.headers, "x-people-purpose": purpose },
    };
    if (
      !(await peopleIds(scoped, "member", "employment")).some(
        (id) => String(id) === req.body.member_id,
      )
    )
      throw new AppError(404, "Member outside your current assignment");
    const f = await NvWorkflowRun.create({
      run_code: genCode("HRW"),
      template_key: t.key,
      name: t.name,
      initiatedBy: req.user._id,
      input: {
        member_id: req.body.member_id,
        purpose,
        description: text(req.body.description, "Required outcome", 4000),
        templateVersion: 1,
      },
      status: "draft",
    });
    await logAudit(req, {
      action: "People workflow drafted",
      entityType: "NvWorkflowRun",
      entityId: f._id,
    });
    ok(res, f);
  }),
);
r.post(
  "/people-workflows/:id/submit",
  w(async (req, res) => {
    assertId(req.params.id);
    const f = await NvWorkflowRun.findOne({
      _id: req.params.id,
      initiatedBy: req.user._id,
      template_key: { $in: templates.map((t) => t.key) },
    });
    if (!f || f.status !== "draft")
      throw new AppError(409, "Workflow is no longer a draft");
    const scoped = {
      ...req,
      headers: { ...req.headers, "x-people-purpose": f.input.purpose },
    };
    if (
      !(await peopleIds(scoped, "member", "employment")).some(
        (id) => String(id) === String(f.input.member_id),
      )
    )
      throw new AppError(404, "Workflow assignment expired");
    const a = await NvApproval.create({
      apr_code: genCode("APR"),
      type: "workflow",
      title: f.name,
      requestedBy_id: req.user._id,
      requesterName: req.user.name,
      entityType: "NvWorkflowRun",
      entity_id: f._id,
      run_id: f._id,
      description:
        "People process proposal. Domain-owner execution and evidence remain required.",
      risk: { level: "high" },
    });
    const claimed = await NvWorkflowRun.findOneAndUpdate(
      { _id: f._id, status: "draft" },
      {
        $set: {
          status: "awaiting_approval",
          approval_id: a._id,
          currentStep: 2,
        },
      },
      { returnDocument: "after" },
    );
    if (!claimed) {
      await NvApproval.deleteOne({ _id: a._id });
      throw new AppError(409, "Workflow changed; refresh");
    }
    await logAudit(req, {
      action: "People workflow submitted",
      entityType: "NvWorkflowRun",
      entityId: f._id,
    });
    ok(res, claimed);
  }),
);
r.get(
  "/learning/team",
  w(async (req, res) => {
    if (!req.staffPerms.has("learn.oversight"))
      throw new AppError(403, "HR Learning Oversight required");
    const ids = await peopleIds(
      {
        ...req,
        headers: { ...req.headers, "x-people-purpose": "learning_compliance" },
      },
      "member",
      "learning",
    );
    const members = await NvTeamMember.find({ _id: { $in: ids } })
      .select("user_id name")
      .lean();
    const rows = await NvLearningAssignment.find({
      learner_id: { $in: members.map((m) => m.user_id).filter(Boolean) },
    })
      .select(
        "learner_id course_id required dueAt state completedAt certificate_id",
      )
      .populate("course_id", "title")
      .populate("certificate_id", "issuedAt expiresAt revokedAt")
      .limit(1000)
      .lean();
    ok(
      res,
      rows.map((row) => ({
        ...row,
        learner: {
          _id: row.learner_id,
          name:
            members.find((m) => String(m.user_id) === String(row.learner_id))
              ?.name || "Learner",
        },
      })),
    );
  }),
);
r.get(
  "/team/coverage",
  w(async (req, res) => {
    teamOnly(req, "Head of People");
    ok(
      res,
      await NvPeopleCoverage.find({ owner_id: req.user._id })
        .populate("primary_id", "name")
        .populate("backup_id", "name")
        .lean(),
    );
  }),
);
r.post(
  "/team/coverage",
  w(async (req, res) => {
    teamOnly(req, "Head of People");
    for (const key of ["primary_id", "backup_id"])
      if (
        req.body[key] &&
        !req.teamMembers.some((m) => String(m.user_id) === req.body[key])
      )
        throw new AppError(400, "Coverage owners must be direct HR reports");
    assertId(req.body.primary_id);
    if (req.body.primary_id === req.body.backup_id)
      throw new AppError(400, "Backup must be independent");
    validDate(req.body.startsAt);
    validDate(req.body.endsAt);
    if (
      !req.body.startsAt ||
      !req.body.endsAt ||
      new Date(req.body.endsAt) <= new Date(req.body.startsAt)
    )
      throw new AppError(400, "Ordered coverage dates required");
    if (
      await NvPeopleCoverage.exists({
        owner_id: req.user._id,
        name: req.body.name,
        startsAt: { $lt: new Date(req.body.endsAt) },
        endsAt: { $gt: new Date(req.body.startsAt) },
      })
    )
      throw new AppError(409, "Coverage overlaps an existing assignment");
    const c = await NvPeopleCoverage.create({
      ...pick(req.body, ["primary_id", "startsAt", "endsAt"]),
      backup_id: req.body.backup_id || null,
      name: text(req.body.name, "Workstream", 100),
      owner_id: req.user._id,
    });
    await logAudit(req, {
      action: "HR coverage assigned",
      entityType: "NvPeopleCoverage",
      entityId: c._id,
    });
    ok(res, c);
  }),
);
r.get(
  "/team/coaching",
  w(async (req, res) => {
    teamOnly(req, "Head of People");
    ok(
      res,
      await NvPeopleCoaching.find({
        owner_id: req.user._id,
        member_id: { $in: req.teamMembers.map((m) => m._id) },
      })
        .populate("member_id", "name")
        .lean(),
    );
  }),
);
r.post(
  "/team/coaching",
  w(async (req, res) => {
    teamOnly(req, "Head of People");
    if (!req.teamMembers.some((m) => String(m._id) === req.body.member_id))
      throw new AppError(404, "Direct HR report not found");
    validDate(req.body.dueAt);
    const c = await NvPeopleCoaching.create({
      owner_id: req.user._id,
      member_id: req.body.member_id,
      goal: text(req.body.goal, "Coaching goal", 1000),
      evidenceRef: text(req.body.evidenceRef, "Evidence reference", 300),
      dueAt: req.body.dueAt || undefined,
    });
    await logAudit(req, {
      action: "HR coaching goal recorded",
      entityType: "NvPeopleCoaching",
      entityId: c._id,
    });
    ok(res, c);
  }),
);
r.patch(
  "/team/coaching/:id",
  w(async (req, res) => {
    teamOnly(req, "Head of People");
    assertId(req.params.id);
    if (!["open", "completed"].includes(req.body.status))
      throw new AppError(400, "Invalid status");
    const c = await NvPeopleCoaching.findOneAndUpdate(
      {
        _id: req.params.id,
        owner_id: req.user._id,
        member_id: { $in: req.teamMembers.map((m) => m._id) },
      },
      { $set: { status: req.body.status } },
      { returnDocument: "after" },
    );
    if (!c) throw new AppError(404, "Coaching goal not found");
    ok(res, c);
  }),
);
export default r;
