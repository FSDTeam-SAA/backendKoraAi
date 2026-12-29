import { escaped } from "../utils/salesExperience.js";
import express from "express";
import { NvTask } from "../model/novyaOps.model.js";
import { genCode, assertId } from "../utils/novyaHelpers.js";
import { pick, text, validDate } from "../utils/salesExperience.js";
import { teamOnly } from "./staffExperienceCore.js";
import { createNotifications } from "../utils/notification.service.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
const r = express.Router(),
  wrap = catchAsync,
  ok = (res, data) => res.json({ success: true, data }),
  id = String;
const rx = (s) => new RegExp(escaped(s), "i");
const dayStart = (d = new Date()) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const dayEnd = (d = new Date()) => {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
};
const lead = (req) => teamOnly(req, "Head of People");
const scopeIds = (req) => (req.isLead ? req.teamIds : [req.user._id]);
const inTeam = (req, uid) => req.teamIds.some((x) => id(x) === id(uid));
// ======================= TASKS (p34–p36, p100–p103) =======================
const TASK_OPEN = ["todo", "in_progress", "blocked", "deferred"];
r.get(
  "/tasks",
  wrap(async (req, res) => {
    const owner =
      req.query.team === "true"
        ? (lead(req), { $in: req.teamIds })
        : req.user._id;
    const visibility =
      req.query.team === "true"
        ? { $or: [{ private: { $ne: true } }, { assignee_id: req.user._id }] }
        : {};
    const q = { assignee_id: owner, ...visibility };
    const view = req.query.view;
    if (view === "today")
      Object.assign(q, {
        status: { $in: TASK_OPEN },
        dueDate: { $lte: dayEnd() },
      });
    else if (view === "upcoming")
      Object.assign(q, {
        status: { $in: TASK_OPEN },
        dueDate: { $gt: dayEnd() },
      });
    else if (view === "completed") q.status = "done";
    if (req.query.q) q.title = rx(req.query.q);
    if (req.query.member) {
      if (String(req.query.member) !== String(req.user._id)) lead(req);
      assertId(req.query.member);
      if (!inTeam(req, req.query.member))
        throw new AppError(403, "Member outside your team");
      q.assignee_id = req.query.member;
    }
    if (req.query.date) {
      validDate(req.query.date);
      q.dueDate = {
        $gte: dayStart(new Date(req.query.date)),
        $lte: dayEnd(new Date(req.query.date)),
      };
    }
    const [items, all] = await Promise.all([
      NvTask.find(q)
        .populate("assignee_id", "name")
        .populate("assignedBy", "name")
        .sort({ dueDate: 1, createdAt: -1 })
        .limit(200)
        .lean(),
      NvTask.find({ assignee_id: owner, ...visibility })
        .select("status dueDate source assignedBy completedAt")
        .lean(),
    ]);
    const now = new Date();
    ok(res, {
      items,
      stats: {
        open: all.filter((t) => TASK_OPEN.includes(t.status)).length,
        dueToday: all.filter(
          (t) =>
            TASK_OPEN.includes(t.status) &&
            t.dueDate &&
            t.dueDate >= dayStart() &&
            t.dueDate <= dayEnd(),
        ).length,
        overdue: all.filter(
          (t) =>
            TASK_OPEN.includes(t.status) && t.dueDate && t.dueDate < dayStart(),
        ).length,
        completed: all.filter(
          (t) =>
            t.status === "done" &&
            t.completedAt &&
            now - t.completedAt < 7 * 86400000,
        ).length,
      },
      sources: {
        self: all.filter(
          (t) => id(t.assignedBy) === id(req.user._id) && t.source === "manual",
        ).length,
        kora: all.filter((t) => t.source === "kora").length,
        lead: all.filter(
          (t) =>
            t.assignedBy &&
            id(t.assignedBy) !== id(req.user._id) &&
            t.source === "manual",
        ).length,
        system: all.filter((t) => ["workflow", "approval"].includes(t.source))
          .length,
      },
    });
  }),
);
r.get(
  "/tasks/week",
  wrap(async (req, res) => {
    lead(req);
    const from = req.query.from
      ? new Date(req.query.from)
      : (() => {
          const d = dayStart();
          d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
          return d;
        })();
    const to = new Date(from.getTime() + 7 * 86400000);
    const tasks = await NvTask.find({
      assignee_id: { $in: req.teamIds },
      private: { $ne: true },
      dueDate: { $gte: from, $lt: to },
    })
      .select("assignee_id dueDate status")
      .lean();
    const members = [
      { user_id: req.user._id, name: req.user.name, title: req.staff.title },
      ...req.teamMembers,
    ];
    ok(res, {
      from,
      members: members.map((m) => ({
        user_id: m.user_id,
        name: m.name,
        title: m.title || "",
        days: Array.from({ length: 7 }, (_, i) => {
          const s = new Date(from.getTime() + i * 86400000), e = new Date(s.getTime() + 86400000 - 1);
          const t = tasks.filter(
            (x) =>
              id(x.assignee_id) === id(m.user_id) &&
              x.dueDate >= s &&
              x.dueDate <= e,
          );
          return {
            date: s,
            total: t.length,
            open: t.filter((x) => TASK_OPEN.includes(x.status)).length,
            overdue: t.filter(
              (x) => TASK_OPEN.includes(x.status) && x.dueDate < dayStart(),
            ).length,
            done: t.filter((x) => x.status === "done").length,
          };
        }),
      })),
    });
  }),
);
async function taskInScope(req) {
  assertId(req.params.id);
  const t = await NvTask.findOne({
    _id: req.params.id,
    assignee_id: { $in: scopeIds(req) },
  });
  if (!t) throw new AppError(404, "Task not found");
  if (t.private && id(t.assignee_id) !== id(req.user._id))
    throw new AppError(404, "Task not found");
  return t;
}
r.get(
  "/tasks/:id",
  wrap(async (req, res) =>
    ok(
      res,
      await (
        await taskInScope(req)
      ).populate([
        { path: "assignee_id", select: "name" },
        { path: "assignedBy", select: "name" },
      ]),
    ),
  ),
);
r.post(
  "/tasks",
  wrap(async (req, res) => {
    const assignee = req.body.assignee_id || req.user._id;
    assertId(assignee);
    if (id(assignee) !== id(req.user._id)) {
      lead(req);
      if (!inTeam(req, assignee))
        throw new AppError(403, "You can only assign to your direct team");
    }
    validDate(req.body.dueDate);
    const t = await NvTask.create({
      task_code: genCode("TSK"),
      title: text(req.body.title, "Task title", 200),
      description: String(req.body.description || "").slice(0, 4000),
      priority: ["low", "medium", "high", "urgent"].includes(req.body.priority)
        ? req.body.priority
        : "medium",
      dueDate: req.body.dueDate || undefined,
      assignee_id: assignee,
      assignedBy: req.user._id,
      source: req.body.source === "kora" ? "kora" : "manual",
      private: Boolean(req.body.private),
      labels: Array.isArray(req.body.labels)
        ? req.body.labels.slice(0, 8).map(String)
        : [],
      subtasks: Array.isArray(req.body.checklist)
        ? req.body.checklist
            .filter(Boolean)
            .slice(0, 20)
            .map((s) => ({ title: String(s).slice(0, 200) }))
        : [],
      links: Array.isArray(req.body.links)
        ? req.body.links
            .slice(0, 5)
            .map((l) => ({
              type: String(l.type),
              ref: String(l.ref),
              label: String(l.label || "").slice(0, 120),
            }))
        : [],
      history: [
        { status: "todo", by: req.user._id, at: new Date(), reason: "Created" },
      ],
    });
    if (id(assignee) !== id(req.user._id))
      await createNotifications({ recipient: assignee, sender: req.user._id, type: "system", title: "New task assigned", body: t.title, link: "/tasks" });
    ok(res, t);
  }),
);
r.patch(
  "/tasks/:id",
  wrap(async (req, res) => {
    const t = await taskInScope(req);
    const b = pick(req.body, [
      "title",
      "description",
      "priority",
      "dueDate",
      "status",
      "completionEvidence",
    ]);
    if (
      b.status &&
      ![
        "todo",
        "in_progress",
        "blocked",
        "deferred",
        "done",
        "cancelled",
      ].includes(b.status)
    )
      throw new AppError(400, "Invalid task status");
    if (b.status === "deferred" && !b.dueDate)
      throw new AppError(400, "Deferring needs a new due date");
    if (b.dueDate) validDate(b.dueDate);
    if (b.status && b.status !== t.status) {
      t.history.push({
        status: b.status,
        dueDate: b.dueDate,
        by: req.user._id,
        at: new Date(),
        reason: String(req.body.reason || "").slice(0, 300),
      });
      if (b.status === "done") t.completedAt = new Date();
    }
    if (Array.isArray(req.body.subtasks))
      t.subtasks = req.body.subtasks
        .slice(0, 20)
        .map((s) => ({
          title: String(s.title).slice(0, 200),
          done: Boolean(s.done),
        }));
    if (req.body.comment)
      t.comments.push({
        author_id: req.user._id,
        authorName: req.user.name,
        text: String(req.body.comment).slice(0, 2000),
      });
    if (
      req.body.assignee_id &&
      id(req.body.assignee_id) !== id(t.assignee_id)
    ) {
      lead(req);
      if (!inTeam(req, req.body.assignee_id))
        throw new AppError(403, "Reassign only within your team");
      t.history.push({
        status: t.status,
        by: req.user._id,
        at: new Date(),
        reason: `Reassigned: ${String(req.body.reason || "").slice(0, 200)}`,
      });
      t.assignee_id = req.body.assignee_id;
    }
    t.set(b);
    await t.save();
    ok(res, t);
  }),
);

export default r;
