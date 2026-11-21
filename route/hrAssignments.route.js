import express from "express";
import { NvTeamMember } from "../model/novyaTeam.model.js";
import { NvPeopleAssignment } from "../model/hrExperience.model.js";
import { requirePermission } from "../utils/novyaPermissions.js";
import { requireFreshAuth } from "../middleware/freshAuth.js";
import { assertId, logAudit } from "../utils/novyaHelpers.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../errors/AppError.js";
const r = express.Router();
r.use(requirePermission("people.scope.administer"), requireFreshAuth);
r.get(
  "/",
  catchAsync(async (req, res) =>
    res.json({
      success: true,
      data: await NvPeopleAssignment.find({ expiresAt: { $gt: new Date() } })
        .select(
          "actor_id entityType entity_id purposes fields expiresAt grantedBy",
        )
        .limit(200)
        .lean(),
    }),
  ),
);
r.post(
  "/",
  catchAsync(async (req, res) => {
    const b = req.body;
    assertId(b.actor_id);
    assertId(b.entity_id);
    const actor = await NvTeamMember.findOne({
      user_id: b.actor_id,
      status: "active",
    }).populate("role_id", "slug");
    if (!actor || !["hr", "head_of_people"].includes(actor.role_id?.slug))
      throw new AppError(400, "Active HR recipient required");
    if (!["member", "candidate", "job"].includes(b.entityType))
      throw new AppError(400, "Invalid entity class");
    if (
      !Array.isArray(b.fields) ||
      !b.fields.length ||
      b.fields.some(
        (f) =>
          ![
            "directory",
            "employment",
            "absence",
            "performance",
            "recruiting",
            "learning",
            "compensation",
            "activity",
          ].includes(f),
      )
    )
      throw new AppError(400, "Explicit field classes required");
    if (
      !Array.isArray(b.purposes) ||
      !b.purposes.length ||
      b.purposes.some((p) => typeof p !== "string" || !/^[a-z_]{3,80}$/.test(p))
    )
      throw new AppError(400, "Explicit purposes required");
    const expiresAt = new Date(b.expiresAt);
    if (
      !Number.isFinite(+expiresAt) ||
      expiresAt <= new Date() ||
      expiresAt > Date.now() + 90 * 86400000
    )
      throw new AppError(400, "Scope must expire within 90 days");
    const d = await NvPeopleAssignment.create({
      actor_id: b.actor_id,
      entityType: b.entityType,
      entity_id: b.entity_id,
      fields: b.fields,
      purposes: b.purposes,
      expiresAt,
      grantedBy: req.user._id,
    });
    await logAudit(req, {
      action: "Purpose-bound HR assignment granted",
      category: "access",
      entityType: "NvPeopleAssignment",
      entityId: d._id,
    });
    res.json({ success: true, data: d });
  }),
);
r.delete(
  "/:id",
  catchAsync(async (req, res) => {
    assertId(req.params.id);
    const d = await NvPeopleAssignment.findByIdAndUpdate(
      req.params.id,
      { $set: { expiresAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!d) throw new AppError(404, "Assignment not found");
    await logAudit(req, {
      action: "HR assignment revoked",
      category: "access",
      entityType: "NvPeopleAssignment",
      entityId: d._id,
    });
    res.json({ success: true, data: d });
  }),
);
export default r;
