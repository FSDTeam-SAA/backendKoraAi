import { sendEmail, invitationEmailTemplate } from "./sendEmail.js";

export const INVITATION_DAYS = 7;

const dashboardUrl = () =>
  (process.env.BO_DASHBOARD_URL || "http://localhost:3002").replace(/\/+$/, "");

// Public, non-secret view of an account's invitation state for staff dashboards.
export const invitationStatus = (user) => {
  const inv = user?.invitation;
  if (!inv?.sentAt) return { state: "none" };
  if (inv.acceptedAt) return { state: "accepted", sentAt: inv.sentAt, acceptedAt: inv.acceptedAt };
  if (inv.expiresAt && new Date(inv.expiresAt) <= new Date())
    return { state: "expired", sentAt: inv.sentAt, expiresAt: inv.expiresAt };
  return { state: "pending", sentAt: inv.sentAt, expiresAt: inv.expiresAt };
};

/**
 * Issues a new one-time setup link for a business owner account (invalidating any
 * earlier link), saves it, and emails it. Never throws on delivery failure: the
 * account stays valid and staff can resend.
 */
export async function sendOwnerInvitation(user, { businessName, invitedBy } = {}) {
  const token = user.issueInvitation(INVITATION_DAYS);
  await user.save();
  const link = `${dashboardUrl()}/accept-invite?token=${encodeURIComponent(token)}`;
  try {
    await sendEmail(
      user.email,
      "Set up your NOVYA business account",
      invitationEmailTemplate({
        name: user.name,
        businessName: businessName || user.businessName,
        invitedBy,
        link,
        days: INVITATION_DAYS,
      }),
    );
    return {
      status: "sent",
      message: `Invitation sent to ${user.email}. The setup link expires in ${INVITATION_DAYS} days.`,
      ...invitationStatus(user),
    };
  } catch {
    return {
      status: "failed",
      message:
        "Account created, but the invitation email could not be delivered. Check SMTP configuration and resend the invitation.",
      ...invitationStatus(user),
    };
  }
}
