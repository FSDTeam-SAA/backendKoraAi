import AppError from "../errors/AppError.js";
import catchAsync from "./catchAsync.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";

/**
 * Fine-grained permission guard on top of isAdmin.
 * - Admin users WITHOUT a Team record are treated as super-admins (bootstrap-safe).
 * - Admin users WITH a Team record need the permission (or "*") through their NvRole.
 * Example: router.post("/payouts/:id/schedule", requirePermission("finance.payouts.manage"), ...)
 */
export const requirePermission = (...perms) =>
  catchAsync(async (req, res, next) => {
    const m = await NvTeamMember.findOne({ user_id: req.user._id, status: { $in: ["active", "invited", "on_leave"] } }).populate("role_id", "permissions").lean();
    if (!m) return next();
    const have = new Set([...(m.role_id?.permissions || []), ...(m.access?.permissionsOverride || [])]);
    if (have.has("*") || perms.some((p) => have.has(p) || have.has(`${p.split(".")[0]}.*`))) return next();
    throw new AppError(403, `Missing permission: ${perms.join(" or ")}`);
  });
