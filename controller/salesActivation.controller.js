import User from "../model/user.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";
import catchAsync from "../utils/catchAsync.js";
import AppError from "../errors/AppError.js";
export const activateSales = catchAsync(async (req, res) => {
  const { email, temporaryPassword, password, confirmPassword } = req.body;
  if (
    typeof password !== "string" ||
    password.length < 10 ||
    password.length > 128 ||
    password !== confirmPassword
  )
    throw new AppError(
      400,
      "Matching passwords of 10-128 characters are required",
    );
  const user = await User.findOne({
    email: String(email || "")
      .trim()
      .toLowerCase(),
    isBlocked: false,
  }).select("+password");
  const member = user
    ? await NvTeamMember.findOne({
        user_id: user._id,
        status: "invited",
      }).populate("role_id", "slug")
    : null;
  if (
    !user ||
    !member ||
    !["sales_partner", "sales_lead"].includes(member.role_id?.slug) ||
    typeof temporaryPassword !== "string" ||
    !(await user.comparePassword(temporaryPassword))
  )
    throw new AppError(401, "The invitation or temporary password is invalid");
  user.password = password;
  user.verificationInfo.verified = true;
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.refreshToken = "";
  await user.save();
  member.status = "active";
  member.lifecycle.push({ stage: "Activated", date: new Date() });
  await member.save();
  res.json({ success: true, message: "Sales account activated" });
});

// Generic invited-staff activation for role dashboards (Support, Developer).
// Same rules as activateSales; `scope` limits which staff roles a dashboard may activate.
const activationScopes = {
  support: ["supporter", "support_lead"],
  developer: ["developer", "developer_lead"],
  hr: ["hr", "head_of_people"],
};
export const activateStaff = catchAsync(async (req, res) => {
  const { email, temporaryPassword, password, confirmPassword, scope } = req.body;
  const slugs = activationScopes[scope];
  if (!slugs) throw new AppError(400, "Unknown activation scope");
  if (typeof password !== "string" || password.length < 10 || password.length > 128 || password !== confirmPassword)
    throw new AppError(400, "Matching passwords of 10-128 characters are required");
  const user = await User.findOne({ email: String(email || "").trim().toLowerCase(), isBlocked: false }).select("+password");
  const member = user ? await NvTeamMember.findOne({ user_id: user._id, status: "invited" }).populate("role_id", "slug") : null;
  if (!user || !member || !slugs.includes(member.role_id?.slug) || typeof temporaryPassword !== "string" ||
    !(await user.comparePassword(temporaryPassword)))
    throw new AppError(401, "The invitation or temporary password is invalid");
  user.password = password;
  user.verificationInfo.verified = true;
  user.mustChangePassword = false;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.refreshToken = "";
  await user.save();
  member.status = "active";
  member.lifecycle.push({ stage: "Activated", date: new Date() });
  await member.save();
  res.json({ success: true, message: "Account activated" });
});
