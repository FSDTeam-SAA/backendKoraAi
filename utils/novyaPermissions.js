import AppError from "../errors/AppError.js";
import catchAsync from "./catchAsync.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";

/**
 * Fine-grained permission guard on top of isAdmin.
 * - Admin users WITHOUT a Team record are denied, except the bootstrap ids in NOVYA_BOOTSTRAP_ADMIN_IDS.
 * - Admin users WITH a Team record need the permission (or "*") through their NvRole.
 * Example: router.post("/payouts/:id/schedule", requirePermission("finance.payouts.manage"), ...)
 */
export const assertPermission = async (user, ...perms) => {
  const m = await NvTeamMember.findOne({ user_id: user._id }).populate("role_id", "permissions").lean();
  if (!m) {
    const bootstrap = (process.env.NOVYA_BOOTSTRAP_ADMIN_IDS || "").split(",").map(s => s.trim()).filter(Boolean);
    if (bootstrap.includes(String(user._id))) return;
    throw new AppError(403, "This admin account has no staff role yet. Ask a Platform Admin to add you in Team.");
  }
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

/** Effective permission set of a staff user (role + overrides); bootstrap admins hold "*". */
export const permissionsOf = async (user) => {
  const m = await NvTeamMember.findOne({ user_id: user._id }).populate("role_id", "permissions").lean();
  if (!m) {
    const bootstrap = (process.env.NOVYA_BOOTSTRAP_ADMIN_IDS || "").split(",").map(s => s.trim()).filter(Boolean);
    return new Set(bootstrap.includes(String(user._id)) ? ["*"] : []);
  }
  return new Set([...(m.role_id?.permissions || []), ...(m.access?.permissionsOverride || [])]);
};
const covers = (have, p) => {
  if (have.has("*")) return true;
  if (p === "*") return false;
  if (p.endsWith(".*")) return have.has(p);
  return have.has(p) || have.has(`${p.split(".")[0]}.*`);
};
/**
 * No privilege escalation: a staff user may only grant (through a role, an override or an
 * assignment) permissions they hold themselves.
 */
export const assertCanGrant = async (user, permissions = []) => {
  const list = [].concat(permissions || []).map(String).filter(Boolean);
  if (!list.length) return;
  const have = await permissionsOf(user);
  const missing = list.filter((p) => !covers(have, p));
  if (missing.length) throw new AppError(403, `You cannot grant permissions you do not hold: ${missing.slice(0, 5).join(", ")}`);
};
