import AppError from "../errors/AppError.js";
import { NvPeopleAssignment } from "../model/hrExperience.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";
export async function peopleIds(req, kind = "member", field = "directory") {
  const purpose = String(req.headers["x-people-purpose"] || "directory").slice(
    0,
    200,
  );
  const grants = await NvPeopleAssignment.find({
    actor_id: req.user._id,
    entityType: kind,
    expiresAt: { $gt: new Date() },
    fields: field,
    purposes: purpose,
  })
    .select("entity_id")
    .lean();
  const ids = grants.map((g) => g.entity_id);
  if (
    kind === "member" &&
    ((field === "directory" &&
      [
        "directory",
        "people_operations",
        "recruiting",
        "absence_review",
        "performance_review",
      ].includes(purpose)) ||
      (field === "employment" && purpose === "people_operations"))
  ) {
    const assigned = await NvTeamMember.find({
      "employment.hrOwner": String(req.user._id),
    })
      .select("_id")
      .lean();
    ids.push(...assigned.map((m) => m._id));
  }
  return ids;
}
export async function peopleRecord(req, field = "directory") {
  const ids = await peopleIds(req, "member", field);
  const member = await NvTeamMember.findOne({
    _id: { $in: ids, $eq: req.params.id || req.body.member_id },
  })
    .select(
      "_id name email title department_id manager_id status employment.startDate employment.endDate employment.contractType employment.weeklyHours employment.workModel employment.location employment.nextReviewAt",
    )
    .populate("department_id", "name")
    .populate("manager_id", "name")
    .lean();
  if (!member)
    throw new AppError(
      404,
      "Record not found in your current purpose and assignment",
    );
  return member;
}
