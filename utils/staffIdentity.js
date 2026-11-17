import { NvTeamMember } from "../model/novyaTeam.model.js";

/**
 * Staff accounts invited through NOVYA team management carry User.role = "admin"
 * for historical reasons. These helpers tell a real platform administrator apart
 * from a role-scoped staff member (supporter, developer, sales, HR ...).
 */
export async function staffMembershipOf(user) {
  if (!user?._id) return null;
  return NvTeamMember.findOne({ user_id: user._id })
    .populate("role_id", "slug permissions")
    .select("role_id status access")
    .lean();
}

/** true when the account has a staff role that is NOT platform administration. */
export async function isScopedStaff(user) {
  if (user?.role !== "admin") return false;
  const m = await staffMembershipOf(user);
  if (!m?.role_id) return false;
  const perms = new Set([...(m.role_id.permissions || []), ...(m.access?.permissionsOverride || [])]);
  return !perms.has("*") && !perms.has("platform.administer");
}

/** Staff role slug (e.g. "supporter") or null when the user has no staff membership. */
export async function staffSlugOf(user) {
  return (await staffMembershipOf(user))?.role_id?.slug || null;
}
