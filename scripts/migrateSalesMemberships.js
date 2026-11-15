import "dotenv/config";
import mongoose from "mongoose";
import User from "../model/user.model.js";
import { NvRole, NvTeamMember } from "../model/novyaTeam.model.js";
import { roleCatalog } from "../utils/novyaRoleCatalog.js";
// Default is a read-only dry run. This creates missing memberships only, never changes existing roles.
const apply = process.argv.includes("--apply");
try {
  await mongoose.connect(process.env.MONGO_DB_URL);
  const users = await User.find({
    role: "sale_partner",
    isBlocked: { $ne: true },
  })
    .select("name email")
    .lean();
  const missing = [];
  for (const u of users)
    if (!(await NvTeamMember.exists({ user_id: u._id }))) missing.push(u);
  if (apply) {
    let role = await NvRole.findOne({ slug: "sales_partner" });
    if (!role)
      role = await NvRole.create({
        ...roleCatalog.sales_partner,
        slug: "sales_partner",
        isSystem: true,
      });
    for (const u of missing)
      await NvTeamMember.create({
        member_code: `SAL-${u._id}`,
        user_id: u._id,
        name: u.name,
        email: u.email,
        role_id: role._id,
        status: "active",
        lifecycle: [
          { stage: "Legacy Sales membership migrated", date: new Date() },
        ],
      });
  }
  console.log(
    JSON.stringify({
      mode: apply ? "applied" : "dry-run",
      legacyAccounts: users.length,
      missingMemberships: missing.length,
    }),
  );
} finally {
  await mongoose.disconnect();
}
