import { NvSalesAccrual } from "../model/salesExperience.model.js";
import { NvOrganization } from "../model/novyaOrg.model.js";
import Lead from "../model/lead.model.js";
import Earning from "../model/earning.model.js";

// Preserve the existing approved plan commission calculation. The Sales ledger adds
// attribution and source evidence; it does not approve compensation or settle funds.
export async function recordSubscriptionAccrual(
  subscription,
  invoice,
  earning,
) {
  const organization = subscription.org_id
    ? await NvOrganization.findById(subscription.org_id).select("_id")
    : await NvOrganization.findOne({ owner_id: subscription.owner_id }).select(
        "_id",
      );
  const lead = organization
    ? await Lead.findOne({
        converted_to_org_id: organization._id,
        owner_id: earning.partner_id,
      }).select("_id")
    : null;
  return NvSalesAccrual.findOneAndUpdate(
    { sourceEvent: `stripe:invoice:${invoice.id}` },
    {
      $setOnInsert: {
        partner_id: earning.partner_id,
        org_id: organization?._id,
        lead_id: lead?._id,
        basis: invoice.amount_paid / 100,
        amount: earning.commission,
        currency: String(invoice.currency || "eur").toUpperCase(),
        status: "validated",
        evidence: {
          stripeInvoiceId: invoice.id,
          earning_id: String(earning._id),
          plan_id: String(subscription.plan_id._id),
          planVersion_id: subscription.planVersion_id
            ? String(subscription.planVersion_id)
            : undefined,
          policy: "subscription_plan_partner_commission",
          planCommission: subscription.plan_id.partnerCommission,
          invoicePaidAt: invoice.status_transitions?.paid_at
            ? new Date(invoice.status_transitions.paid_at * 1000)
            : undefined,
        },
      },
    },
    { upsert: true, returnDocument: "after" },
  );
}
export async function commissionSettlementView(accruals) {
  const ids = accruals.map((a) => a.evidence?.earning_id).filter(Boolean);
  const earnings = ids.length
    ? await Earning.find({ _id: { $in: ids } })
        .select("_id status paidAt")
        .lean()
    : [];
  const byId = new Map(earnings.map((e) => [String(e._id), e]));
  return accruals.map((a) => {
    const source = byId.get(String(a.evidence?.earning_id));
    return source?.status === "paid"
      ? { ...a, status: "paid", paidAt: source.paidAt }
      : source?.status === "cancelled"
        ? { ...a, status: "cancelled" }
        : a;
  });
}
