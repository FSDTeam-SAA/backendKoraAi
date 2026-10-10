import AppError from "../errors/AppError.js";
import User from "../model/user.model.js";
import { assertId } from "./novyaHelpers.js";
import { assertPermission } from "./novyaPermissions.js";

export async function canManageTeamTasks(user) {
  try { await assertPermission(user, "tasks.team.write", "team.write"); return true; }
  catch (error) { if (error.statusCode === 403) return false; throw error; }
}
export function validateTask(body) {
  if (body.title !== undefined && !String(body.title).trim()) throw new AppError(400,"Task title is required");
  if (body.dueDate && !Number.isFinite(new Date(body.dueDate).getTime())) throw new AppError(400,"Invalid task due date");
  if (body.subtasks !== undefined && (!Array.isArray(body.subtasks) || body.subtasks.length>100 || body.subtasks.some(item=>!item || typeof item.title!=="string" || !item.title.trim()))) throw new AppError(400,"Checklist items need a title, with at most 100 items");
  if (body.links !== undefined && (!Array.isArray(body.links) || body.links.some(link=>!link || !/^https?:\/\//i.test(String(link.ref))))) throw new AppError(400,"Task attachment links must use http or https");
}
export async function validateAssignee(body, req, current) {
  const target=body.assignee_id ?? current?.assignee_id ?? req.user._id;
  assertId(target,"assignee_id");
  if (String(target)!==String(req.user._id) && !await canManageTeamTasks(req.user)) throw new AppError(403,"Team task permission is required to assign another staff member");
  if (!await User.exists({_id:target,role:"admin",isBlocked:{$ne:true}})) throw new AppError(400,"Select an active internal staff account");
  return target;
}
