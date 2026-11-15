import mongoose from "mongoose";
import User from "../model/user.model.js";
import { NvRole, NvTeamMember } from "../model/novyaTeam.model.js";
import { NvAudit } from "../model/novyaSettings.model.js";
import { roleCatalog } from "./novyaRoleCatalog.js";
import AppError from "../errors/AppError.js";

export async function provisionSalesPartner(
  { name, email, password },
  { apply = false } = {},
) {
  email = String(email || "")
    .trim()
    .toLowerCase();
  name = String(name || "Sales Partner").trim();
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    typeof password !== "string" ||
    password.length < 6 ||
    password.length > 128 ||
    !name
  )
    throw new AppError(
      400,
      "Name, valid email and a password of 6-128 characters are required",
    );
  const existing = await User.findOne({ email }).select("+password");
  if (
    existing &&
    (existing.role !== "sale_partner" ||
      existing.isBlocked ||
      !(await existing.comparePassword(password)))
  )
    throw new AppError(
      409,
      "The account exists with different credentials, role or access state; it was not modified",
    );
  const member = existing
    ? await NvTeamMember.findOne({ user_id: existing._id }).populate(
        "role_id",
        "slug permissions",
      )
    : null;
  if (
    member &&
    (!["active", "on_leave"].includes(member.status) ||
      member.role_id?.slug !== "sales_partner")
  )
    throw new AppError(
      409,
      "Existing staff membership differs; no access was changed",
    );
  if (member)
    return {
      status: "already_exists",
      email,
      userId: existing._id,
      memberId: member._id,
      role: "Sales Partner",
      passwordVerified: true,
    };
  const currentRole = await NvRole.findOne({ slug: "sales_partner" });
  const allowed = roleCatalog.sales_partner.permissions;
  if (
    currentRole &&
    (!allowed.every((p) => currentRole.permissions.includes(p)) ||
      currentRole.permissions.some((p) => !allowed.includes(p)))
  )
    throw new AppError(
      409,
      "The existing Sales Partner role has custom permissions; it was not changed",
    );
  if (!apply)
    return {
      status: existing ? "ready_to_add_membership" : "ready_to_create",
      email,
      role: "Sales Partner",
    };
  const session = await mongoose.startSession();
  let out;
  try {
    await session.withTransaction(async () => {
      let role = await NvRole.findOne({ slug: "sales_partner" }).session(
        session,
      );
      if (!role)
        [role] = await NvRole.create(
          [
            {
              ...roleCatalog.sales_partner,
              slug: "sales_partner",
              isSystem: true,
            },
          ],
          { session },
        );
      let user = existing;
      if (!user)
        [user] = await User.create(
          [
            {
              name,
              email,
              password,
              role: "sale_partner",
              isBlocked: false,
              verificationInfo: { verified: true },
            },
          ],
          { session },
        );
      const [staff] = await NvTeamMember.create(
        [
          {
            member_code: `SAL-${user._id}`,
            user_id: user._id,
            name: user.name,
            email,
            role_id: role._id,
            status: "active",
            lifecycle: [
              {
                stage: "User-requested Sales Partner provisioning",
                date: new Date(),
              },
            ],
          },
        ],
        { session },
      );
      await NvAudit.create(
        [
          {
            actorName: "User-authorized account provisioning",
            action: "Sales Partner account provisioned",
            category: "access",
            entityType: "NvTeamMember",
            entityId: staff._id,
            entityName: user.name,
            after: { user_id: user._id, role_id: role._id, status: "active" },
            meta: { source: "explicit_sales_partner_account_request" },
          },
        ],
        { session },
      );
      out = {
        status: existing ? "membership_created" : "created",
        email,
        userId: user._id,
        memberId: staff._id,
        role: "Sales Partner",
        verified: true,
      };
    });
    return out;
  } finally {
    await session.endSession();
  }
}
