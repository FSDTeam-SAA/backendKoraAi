import AppError from "../errors/AppError.js";
import catchAsync from "./catchAsync.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";

/**
 * Fine-grained permission guard on top of isAdmin.
 * - Admin users WITHOUT a Team record are treated as super-admins (bootstrap-safe).
 * - Admin users WITH a Team record need the permission (or "*") through their NvRole.
 * Example: router.post("/payouts/:id/schedule", requirePermission("finance.payouts.manage"), ...)
 */
export const assertPermission = async (user, ...perms) => {
  const m = await NvTeamMember.findOne({ user_id: user._id }).populate("role_id", "permissions").lean();
  if (!m) return; // Existing bootstrap administrator without an HR record.
  if (!["active", "invited", "on_leave"].includes(m.status)) throw new AppError(403, "This staff account is inactive");
  if (!perms.length) return;
  const have = new Set([...(m.role_id?.permissions || []), ...(m.access?.permissionsOverride || [])]);
  if (have.has("*") || perms.some((p) => have.has(p) || have.has(`${p.split(".")[0]}.*`))) return;
  throw new AppError(403, `Missing permission: ${perms.join(" or ")}`);
};
export const requirePermission = (...perms) => catchAsync(async (req, res, next) => {
  await assertPermission(req.user, ...perms);
  next();
});
