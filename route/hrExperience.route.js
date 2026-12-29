import express from "express";
import {
  NvTeamMember,
  NvDepartment,
  NvCandidate,
  NvJobOpening,
  NvOnboarding,
  NvTimeOff,
  NvPerformanceReview,
  NvRole,
} from "../model/novyaTeam.model.js";
import { NvPeopleRequest } from "../model/hrExperience.model.js";
import { NvTask, NvApproval } from "../model/novyaOps.model.js";
import { NvCalendarEvent } from "../model/novyaCalendar.model.js";
import {
  requireStaffSlug,
  buildStaffExperienceCore,
  teamOnly,
} from "./staffExperienceCore.js";
import { peopleIds, peopleRecord } from "../utils/hrScope.js";
import { assertId, genCode, logAudit } from "../utils/novyaHelpers.js";
import { text, validDate } from "../utils/salesExperience.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../errors/AppError.js";
import { NvAudit } from "../model/novyaSettings.model.js";
import tasks from "./hrTasks.js";
import operations from "./hrOperations.js";
import decisions from "./hrDecisions.js";
import help from "./hrHelp.js";
const r = express.Router(),
  w = catchAsync,
  ok = (res, data) => res.json({ success: true, data });
const audit = (req, action, entity) =>
  logAudit(req, {
    action,
    entityType: entity.constructor?.modelName || "People",
    entityId: entity._id,
  });
r.use((req, res, next) => {
  req.body ||= {};
  next();
});
r.use(
  requireStaffSlug({
    slugs: ["hr", "head_of_people"],
    leadSlugs: ["head_of_people"],
    readPerm: "people.read",
    writePerm: "people.write",
    teamPerm: "people.team",
    label: "HR",
  }),
);
r.use(
  w(async (req, res, next) => {
    if (req.isLead) {
      const members = await NvTeamMember.find({
        _id: { $in: req.teamMembers.map((m) => m._id) },
      })
        .populate("role_id", "slug")
        .lean();
      const ids = new Set(
        members
          .filter((m) => ["hr", "head_of_people"].includes(m.role_id?.slug))
          .map((m) => String(m._id)),
      );
      req.teamMembers = req.teamMembers.filter((m) => ids.has(String(m._id)));
      req.teamIds = [
        req.user._id,
        ...req.teamMembers.map((m) => m.user_id).filter(Boolean),
      ];
    }
    next();
  }),
);
// HR never exposes or loads a personal employee-memory layer.
r.use("/memory", (req, res, next) =>
  next(new AppError(404, "HR has no personal Brain")),
);
r.use(
  buildStaffExperienceCore({
    label: "HR",
    allowMemory: false,
    koraSystem:
      "You are Kora for People Operations. Provide policy guidance and neutral drafts only. Never rank candidates, decide hiring, rejection, firing, pay, discipline, performance or leave. Never persist people records as memory. Use no unrelated employee data. Distinguish verified evidence, policy version, missing evidence and recommended next step. No action has been executed.",
  }),
);
r.use(tasks);
r.use(operations);
r.use(decisions);
r.use(help);
r.get(
  "/overview",
  w(async (req, res) => {
    const ids = await peopleIds(req);
    const [people, journeys, tasks, events, requests] = await Promise.all([
      NvTeamMember.find({ _id: { $in: ids } })
        .select("name title status")
        .lean(),
      NvOnboarding.find({
        member_id: {
          $in: await peopleIds(
            {
              ...req,
              headers: {
                ...req.headers,
                "x-people-purpose": "people_operations",
              },
            },
            "member",
            "employment",
          ),
        },
      })
        .select("member_id kind progress status")
        .populate("member_id", "name")
        .lean(),
      NvTask.find({
        assignee_id: req.user._id,
        status: { $nin: ["done", "cancelled"] },
      })
        .select("title status priority dueDate")
        .sort({ dueDate: 1 })
        .limit(10)
        .lean(),
      NvCalendarEvent.find({
        $or: [{ owner_id: req.user._id }, { attendees: req.user._id }],
        startsAt: { $gte: new Date() },
        cancelledAt: null,
      })
        .limit(6)
        .lean(),
      NvPeopleRequest.find({ owner_id: req.user._id })
        .populate("approval_id", "status")
        .limit(20)
        .lean(),
    ]);
    ok(res, {
      people,
      journeys,
      tasks,
      events,
      requests,
      refreshedAt: new Date(),
    });
  }),
);
r.get(
  "/people",
  w(async (req, res) =>
    ok(
      res,
      await NvTeamMember.find({ _id: { $in: await peopleIds(req) } })
        .select("name email title department_id status manager_id")
        .populate("department_id", "name")
        .populate("manager_id", "name")
        .sort({ name: 1 })
        .limit(200)
        .lean(),
    ),
  ),
);
r.get(
  "/people/:id",
  w(async (req, res) => {
    assertId(req.params.id);
    const section = String(req.query.section || "overview");
    const classes = {
      overview: "directory",
      team: "directory",
      employment: "employment",
      compensation: "compensation",
      activity: "activity",
      absence: "absence",
      performance: "performance",
    };
    const field = classes[section];
    if (!field) throw new AppError(404, "Unknown member section");
    const m = await peopleRecord(req, field);
    delete m.employment;
    const capabilities = [];
    for (const f of ["employment", "absence", "performance", "compensation", "activity"])
      if (
        (await peopleIds(req, "member", f)).some(
          (id) => String(id) === req.params.id,
        )
      )
        capabilities.push(f);
    m.capabilities = capabilities;
    if (section === "employment") {
      const e = await NvTeamMember.findById(m._id)
        .select(
          "employment.startDate employment.endDate employment.contractType employment.weeklyHours employment.workModel employment.location employment.nextReviewAt",
        )
        .lean();
      m.employment = e.employment;
    }
    if (section === "compensation") {
      const c = await NvTeamMember.findById(m._id)
        .select(
          "compensation.salary compensation.currency compensation.payFrequency compensation.bonusTarget compensation.effectiveFrom",
        )
        .lean();
      m.compensation = c.compensation;
    }
    if (section === "activity")
      m.activity = await NvAudit.find({
        entityType: "NvTeamMember",
        entityId: m._id,
      })
        .select("action createdAt")
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
    // Member Record tabs (spec 06 §31): leave truth without medical reason, and purpose-bound reviews.
    if (section === "absence")
      m.absences = (
        await NvTimeOff.find({ member_id: m._id })
          .select("type startDate endDate days status")
          .sort({ startDate: -1 })
          .limit(50)
          .lean()
      ).map((row) => ({ ...row, type: row.type === "sick" ? "unavailable" : row.type }));
    if (section === "performance")
      m.reviews = await NvPerformanceReview.find({ member_id: m._id })
        .select("period rating status goals.title goals.progress goals.status submittedAt")
        .sort({ createdAt: -1 })
        .limit(20)
        .lean();
    await audit(req, "Scoped people record opened", m);
    ok(res, m);
  }),
);
r.get(
  "/departments",
  w(async (req, res) => {
    const people = await NvTeamMember.find({
      _id: { $in: await peopleIds(req) },
    })
      .select("department_id")
      .lean();
    ok(
      res,
      await NvDepartment.find({
        _id: { $in: people.map((m) => m.department_id).filter(Boolean) },
      })
        .select("name description lead_id parent_id")
        .populate("lead_id", "name")
        .lean(),
    );
  }),
);
r.get(
  "/candidates",
  w(async (req, res) =>
    ok(
      res,
      await NvCandidate.find({
        _id: { $in: await peopleIds(req, "candidate", "recruiting") },
      })
        .select("name email stage source job_id updatedAt")
        .populate("job_id", "title")
        .limit(200)
        .lean(),
    ),
  ),
);
r.get(
  "/candidates/:id",
  w(async (req, res) => {
    assertId(req.params.id);
    const c = await NvCandidate.findOne({
      _id: {
        $in: await peopleIds(req, "candidate", "recruiting"),
        $eq: req.params.id,
      },
    })
      .select("-score -aiSummary")
      .populate("job_id", "title")
      .lean();
    if (!c) throw new AppError(404, "Candidate not found");
    await audit(req, "Recruiting record opened", c);
    ok(res, c);
  }),
);
r.post(
  "/candidates/:id/notes",
  w(async (req, res) => {
    assertId(req.params.id);
    const c = await NvCandidate.findOneAndUpdate(
      {
        _id: {
          $in: await peopleIds(req, "candidate", "recruiting"),
          $eq: req.params.id,
        },
      },
      {
        $push: {
          notes: { text: text(req.body.text, "Note", 2000), by: req.user.name },
        },
      },
      { returnDocument: "after" },
    ).select("_id");
    if (!c) throw new AppError(404, "Candidate not found");
    await audit(req, "Candidate note recorded", c);
    ok(res, c);
  }),
);
r.get(
  "/jobs",
  w(async (req, res) =>
    ok(
      res,
      await NvJobOpening.find({
        _id: { $in: await peopleIds(req, "job", "recruiting") },
      })
        .select("title status location department_id")
        .lean(),
    ),
  ),
);
r.get(
  "/onboarding",
  w(async (req, res) =>
    ok(
      res,
      await NvOnboarding.find({
        member_id: { $in: await peopleIds(req, "member", "employment") },
      })
        .populate("member_id", "name title")
        .limit(200)
        .lean(),
    ),
  ),
);
r.get(
  "/absences",
  w(async (req, res) => {
    const rows = await NvTimeOff.find({
      member_id: { $in: await peopleIds(req, "member", "absence") },
    })
      .select("-reason")
      .populate("member_id", "name title")
      .sort({ startDate: -1 })
      .limit(200)
      .lean();
    ok(
      res,
      rows.map((row) => ({
        ...row,
        type: row.type === "sick" ? "unavailable" : row.type,
      })),
    );
  }),
);
r.post(
  "/absences",
  w(async (req, res) => {
    assertId(req.body.member_id);
    if (
      !(await peopleIds(req, "member", "absence")).some(
        (id) => String(id) === req.body.member_id,
      )
    )
      throw new AppError(404, "Member not found");
    validDate(req.body.startDate);
    validDate(req.body.endDate);
    const start = new Date(req.body.startDate),
      end = new Date(req.body.endDate);
    if (!req.body.startDate || !req.body.endDate || end < start)
      throw new AppError(400, "Valid ordered dates required");
    if (
      !["vacation", "sick", "unpaid", "parental", "other"].includes(
        req.body.type,
      )
    )
      throw new AppError(400, "Invalid absence type");
    if (await NvTimeOff.exists({ member_id: req.body.member_id, status: { $in: ["pending", "approved"] }, startDate: { $lte: end }, endDate: { $gte: start } }))
      throw new AppError(409, "An absence already covers these dates");
    const d = await NvTimeOff.create({
      member_id: req.body.member_id,
      startDate: start,
      endDate: end,
      type: req.body.type,
      days: Math.ceil((end - start) / 86400000) + 1,
      status: "pending",
    });
    await audit(req, "Absence submitted for independent decision", d);
    ok(res, d);
  }),
);
r.get(
  "/reviews",
  w(async (req, res) =>
    ok(
      res,
      await NvPerformanceReview.find({
        member_id: { $in: await peopleIds(req, "member", "performance") },
      })
        .populate("member_id", "name title")
        .limit(200)
        .lean(),
    ),
  ),
);
r.get(
  "/roles",
  w(async (req, res) => {
    const members = await NvTeamMember.find({
      _id: { $in: await peopleIds(req) },
    })
      .select("role_id")
      .lean();
    ok(
      res,
      await NvRole.find({
        _id: { $in: members.map((m) => m.role_id).filter(Boolean) },
      })
        .select("name description")
        .lean(),
    );
  }),
);
r.get(
  "/people-requests",
  w(async (req, res) =>
    ok(
      res,
      await NvPeopleRequest.find({ owner_id: req.user._id })
        .populate("member_id", "name")
        .populate("approval_id", "status decision.at")
        .sort({ createdAt: -1 })
        .limit(200)
        .lean(),
    ),
  ),
);
r.post(
  "/people-requests",
  w(async (req, res) => {
    const title = text(req.body.title, "Title", 200),
      purpose = text(req.body.purpose, "Purpose", 200);
    assertId(req.body.member_id);
    await peopleRecord(
      { ...req, headers: { ...req.headers, "x-people-purpose": purpose } },
      "employment",
    );
    if (
      ![
        "role_change",
        "employment_change",
        "compensation",
        "access",
        "document",
        "other",
      ].includes(req.body.kind)
    )
      throw new AppError(400, "Invalid request kind");
    const d = await NvPeopleRequest.create({
      request_code: genCode("HRQ"),
      owner_id: req.user._id,
      member_id: req.body.member_id,
      title,
      purpose,
      description: text(req.body.description, "Description", 4000),
      kind: req.body.kind,
    });
    try {
      const a = await NvApproval.create({
        apr_code: genCode("APR"),
        type: req.body.kind === "access" ? "access_request" : "other",
        title,
        entityType: "NvPeopleRequest",
        entity_id: d._id,
        requestedBy_id: req.user._id,
        requesterName: req.user.name,
        description:
          "People request awaiting domain-owner review. Approval alone does not apply employment, pay or IAM changes.",
        risk: { level: "high" },
      });
      d.approval_id = a._id;
      await d.save();
    } catch (e) {
      await NvPeopleRequest.deleteOne({ _id: d._id });
      throw e;
    }
    await audit(req, "People request submitted", d);
    ok(res, d);
  }),
);
r.get(
  "/team",
  w(async (req, res) => {
    teamOnly(req, "Head of People");
    const tasks = await NvTask.find({
      assignee_id: { $in: req.teamIds },
      private: { $ne: true },
    })
      .select("title status priority dueDate assignee_id")
      .populate("assignee_id", "name")
      .limit(200)
      .lean();
    ok(res, { members: req.teamMembers, tasks });
  }),
);
r.get(
  "/search",
  w(async (req, res) => {
    const query = String(req.query.q || "")
      .toLowerCase()
      .slice(0, 80);
    if (query.length < 2) return ok(res, []);
    const rows = await NvTeamMember.find({ _id: { $in: await peopleIds(req) } })
      .select("name title")
      .limit(200)
      .lean();
    ok(
      res,
      rows
        .filter((m) => m.name.toLowerCase().includes(query))
        .map((m) => ({
          _id: m._id,
          kind: "Member",
          title: m.name,
          subtitle: m.title,
          href: "/workspace/people/" + m._id,
        })),
    );
  }),
);
export default r;
