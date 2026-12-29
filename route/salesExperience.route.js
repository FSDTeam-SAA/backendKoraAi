import express from "express";
import mongoose from "mongoose";
import crypto from "node:crypto";
import path from "node:path";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import Lead from "../model/lead.model.js";
import Territory from "../model/territory.model.js";
import User from "../model/user.model.js";
import Earning from "../model/earning.model.js";
import { NvTeamMember } from "../model/novyaTeam.model.js";
import { NvOrganization, NvContract } from "../model/novyaOrg.model.js";
import { NvTask, NvApproval, NvWorkflowRun } from "../model/novyaOps.model.js";
import {
  NvLeadOffer,
  NvLeadActivity,
  NvPayout,
  NvCommissionRule,
} from "../model/novyaSales.model.js";
import { NvConversation, NvFolder } from "../model/novyaKora.model.js";
import {
  NvOfficeDoc,
  NvAsset,
  NvCollection,
  NvBrandKit,
} from "../model/novyaWorkspace.model.js";
import { NvArticle } from "../model/novyaSupport.model.js";
import { NvCalendarEvent } from "../model/novyaCalendar.model.js";
import Inbox from "../model/inbox.model.js";
import {
  NvSalesPreferences,
  NvPersonalMemory,
  NvSalesRequest,
  NvSalesAccrual,
  NvAuthSession,
} from "../model/salesExperience.model.js";
import { staffContext } from "../utils/novyaStaffScope.js";
import { genCode, assertId, logAudit } from "../utils/novyaHelpers.js";
import { askKora } from "../utils/novyaKoraAI.js";
import { extractDocumentText } from "../utils/novyaDocumentText.js";
import upload from "../middleware/novyaUpload.middleware.js";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import {
  salesStages,
  canonicalStage,
  validateStage,
  escaped,
  pick,
  text,
  validDate,
  assertRevision,
  workflowTemplates,
} from "../utils/salesExperience.js";
import {
  cleanOfficeContent,
  exportOfficeDocument,
  importOfficeFile,
} from "../utils/salesOffice.js";
import { fetchKnowledgeUrl } from "../utils/novyaKnowledgeUrl.js";
import { searchSalesProspects } from "../utils/salesProspects.js";
import { commissionSettlementView, paidCommissionTotal } from "../utils/salesAccrual.js";
import { sendPersonalWorkEmail } from "../controller/emailProvider.controller.js";
import { NvMembership } from "../model/novyaMembership.model.js";
import { sendOwnerInvitation, invitationStatus } from "../utils/ownerInvitation.js";

const r = express.Router(),
  ok = (res, data, meta) =>
    res.json({ success: true, data, ...(meta ? { meta } : {}) });
const wrap = (fn) => catchAsync(fn),
  own = (req) => ({ owner_id: req.user._id }),
  id = String;
const storage = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../uploads/sales-assets",
);
r.use(
  wrap(async (req, _res, next) => {
    req.staff = await staffContext(req.user);
    const permissions = new Set([
      ...(req.staff.role_id?.permissions || []),
      ...(req.staff.access?.permissionsOverride || []),
    ]);
    if (
      !["sales_partner", "sales_lead"].includes(req.staff.role_id?.slug) ||
      !permissions.has("sales.read")
    )
      throw new AppError(403, "Active Sales membership required");
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      !permissions.has("sales.write")
    )
      throw new AppError(403, "Sales write capability required");
    req.salesLead =
      req.staff.role_id.slug === "sales_lead" && permissions.has("sales.team");
    const direct = req.salesLead
      ? await NvTeamMember.find({
          manager_id: req.staff._id,
          status: { $in: ["active", "on_leave"] },
        })
          .select("user_id name email title avatar")
          .lean()
      : [];
    req.salesMembers = direct;
    req.salesIds = [
      req.user._id,
      ...direct.map((m) => m.user_id).filter(Boolean),
    ];
    next();
  }),
);
const leadScope = (req) => ({ owner_id: { $in: req.salesIds }, org_id: null });
const orgScope = (req) => ({ referredByPartner_id: { $in: req.salesIds } });
const docScope = (req) => ({
  org_id: null,
  $or: [own(req), { "sharedWith.user_id": req.user._id }],
});
const teamOnly = (req) => {
  if (!req.salesLead) throw new AppError(403, "Sales Team Lead required");
};
const visibleIds = (req) => {
  if (req.query.team === "true") {
    teamOnly(req);
    return req.salesIds;
  }
  return [req.user._id];
};
async function assignedLead(req, leadId) {
  assertId(leadId);
  const l = await Lead.findOne({ _id: leadId, ...leadScope(req) });
  if (!l) throw new AppError(404, "Assigned Lead not found");
  return l;
}
async function event(req, lead, type, message, meta) {
  return NvLeadActivity.create({
    lead_id: lead._id,
    type,
    text: message,
    actor_id: req.user._id,
    actorName: req.user.name,
    meta,
  });
}
async function document(req, write = false) {
  assertId(req.params.id);
  const d = await NvOfficeDoc.findOne({ _id: req.params.id, ...docScope(req) });
  if (!d) throw new AppError(404, "File not found");
  if (
    write &&
    id(d.owner_id) !== id(req.user._id) &&
    !d.sharedWith.some(
      (s) => id(s.user_id) === id(req.user._id) && s.permission === "edit",
    )
  )
    throw new AppError(403, "File is read only");
  return d;
}
async function assetReadScope(req) {
  const shared = await NvCollection.find({
    org_id: null,
    "members.user_id": req.user._id,
  })
    .select("assets createdBy")
    .lean();
  return {
    org_id: null,
    $or: [
      { uploadedBy: req.user._id },
      { source: "brand_kit" },
      ...shared
        .filter((c) => c.createdBy && c.assets.length)
        .map((c) => ({ _id: { $in: c.assets }, uploadedBy: c.createdBy })),
    ],
  };
}
async function asset(req, write = false) {
  assertId(req.params.id);
  const a = await NvAsset.findOne({
    _id: req.params.id,
    ...(write
      ? { org_id: null, uploadedBy: req.user._id }
      : await assetReadScope(req)),
  });
  if (!a) throw new AppError(404, "Asset not found");
  return a;
}
r.get("/context", (req, res) =>
  ok(res, {
    role: req.staff.role_id.slug,
    teamLead: req.salesLead,
    name: req.user.name,
    memberId: req.staff._id,
    permissions: req.staff.role_id.permissions,
    members: req.salesMembers,
    stages: salesStages,
  }),
);
r.get(
  "/overview",
  wrap(async (req, res) => {
    const [
      leads,
      organizations,
      tasks,
      territories,
      accruals,
      payouts,
      activity,
    ] = await Promise.all([
      Lead.find({ ...leadScope(req), owner_id: { $in: visibleIds(req) } })
        .sort({ updatedAt: -1 })
        .limit(500)
        .lean(),
      NvOrganization.find({ referredByPartner_id: { $in: visibleIds(req) } })
        .select(
          "name status org_code mrr planSlug onboarding.progress referredByPartner_id",
        )
        .limit(100)
        .lean(),
      NvTask.find({
        assignee_id: req.user._id,
        status: { $nin: ["done", "cancelled"] },
      })
        .sort({ dueDate: 1 })
        .limit(20)
        .lean(),
      Territory.find({
        $or: [
          { assigned_partner_id: { $in: visibleIds(req) } },
          { delegated_lead_id: req.user._id },
        ],
      }).lean(),
      NvSalesAccrual.find({ partner_id: { $in: visibleIds(req) } })
        .sort({ createdAt: -1 })
        .limit(200)
        .lean(),
      NvPayout.find({ partner_id: { $in: visibleIds(req) } })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean(),
      NvLeadActivity.find({
        lead_id: {
          $in: await Lead.find({
            ...leadScope(req),
            owner_id: { $in: visibleIds(req) },
          }).distinct("_id"),
        },
      })
        .sort({ createdAt: -1 })
        .limit(30)
        .lean(),
    ]);
    ok(res, {
      leads,
      organizations,
      tasks,
      territories,
      accruals: await commissionSettlementView(accruals),
      paidTotal: await paidCommissionTotal(visibleIds(req)),
      payouts,
      activity,
      refreshedAt: new Date(),
      scope: req.query.team === "true" ? "Direct team" : "Assigned portfolio",
    });
  }),
);
r.get(
  "/leads",
  wrap(async (req, res) => {
    const q = { ...leadScope(req), owner_id: { $in: visibleIds(req) } };
    if (req.query.search)
      q.$or = ["name", "company", "email"].map((k) => ({
        [k]: { $regex: escaped(req.query.search), $options: "i" },
      }));
    if (req.query.stage)
      q.status =
        req.query.stage === "offer"
          ? { $in: ["offer", "proposal"] }
          : req.query.stage;
    ok(res, await Lead.find(q).sort({ updatedAt: -1 }).limit(500).lean());
  }),
);
r.get(
  "/pool",
  wrap(async (req, res) => {
    const eligible = await Territory.find({
      assigned_partner_id: req.user._id,
      status: "active",
    }).distinct("_id");
    ok(
      res,
      await Lead.find({
        org_id: null,
        owner_id: null,
        territory_id: { $in: eligible },
        status: { $in: ["new", "assigned"] },
      })
        .select("name company source territory_id estimatedValue createdAt")
        .limit(100)
        .lean(),
    );
  }),
);
r.post(
  "/prospects/search",
  wrap(async (req, res) => {
    assertId(req.body.territory_id);
    // Same territories the Lead Generator lists: the team's (for a Team Lead) and delegated ones.
    const territory = await Territory.findOne({
      _id: req.body.territory_id,
      $or: [{ assigned_partner_id: { $in: req.salesIds } }, { delegated_lead_id: req.user._id }],
      status: "active",
    }).lean();
    if (!territory) throw new AppError(403, "Choose your assigned territory");
    ok(
      res,
      await searchSalesProspects({
        businessType: text(req.body.businessType, "Business type", 100),
        territory,
        count: req.body.count,
      }),
    );
  }),
);
r.post(
  "/pool/:id/claim",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const session = await mongoose.startSession();
    let claimed;
    try {
      await session.withTransaction(async () => {
        const candidate = await Lead.findOne({
          _id: req.params.id,
          org_id: null,
          owner_id: null,
          status: { $in: ["new", "assigned"] },
        }).session(session);
        if (!candidate) throw new AppError(409, "Lead is no longer available");
        const territory = await Territory.findOne({
          _id: candidate.territory_id,
          assigned_partner_id: req.user._id,
          status: "active",
        }).session(session);
        if (!territory)
          throw new AppError(403, "Lead is outside your assigned territory");
        const load = await Lead.countDocuments({
          owner_id: req.user._id,
          territory_id: territory._id,
          status: { $nin: ["won", "lost", "disqualified"] },
        }).session(session);
        if (load >= territory.capacity)
          throw new AppError(409, "Territory capacity reached");
        const guard = await Territory.updateOne(
          { _id: territory._id, __v: territory.__v },
          { $inc: { __v: 1 } },
          { session },
        );
        if (!guard.modifiedCount)
          throw new AppError(409, "Territory capacity changed");
        claimed = await Lead.findOneAndUpdate(
          { _id: candidate._id, owner_id: null },
          {
            $set: {
              owner_id: req.user._id,
              status: "assigned",
              assignedAt: new Date(),
            },
            $push: {
              assignmentHistory: {
                by: req.user._id,
                to: req.user._id,
                reason: "Eligible shared-pool claim",
                at: new Date(),
              },
            },
          },
          { session, returnDocument: "after" },
        );
        if (!claimed) throw new AppError(409, "Lead already claimed");
        await NvLeadActivity.create(
          [
            {
              lead_id: claimed._id,
              type: "system",
              text: "Shared-pool Lead claimed",
              actor_id: req.user._id,
            },
          ],
          { session },
        );
      });
    } finally {
      await session.endSession();
    }
    ok(res, claimed);
  }),
);
r.post(
  "/leads",
  wrap(async (req, res) => {
    const b = pick(req.body, [
      "name",
      "company",
      "email",
      "phone",
      "website",
      "source",
      "estimatedValue",
      "notes",
      "nextStep",
      "nextActionAt",
      "consentSource",
      "territory_id",
    ]);
    b.name = text(b.name, "Lead name", 200);
    validDate(b.nextActionAt);
    // Leads captured from the Lead Generator keep the territory they were found in.
    if (b.territory_id) {
      assertId(b.territory_id);
      if (!(await Territory.exists({ _id: b.territory_id, $or: [{ assigned_partner_id: { $in: req.salesIds } }, { delegated_lead_id: req.user._id }] })))
        throw new AppError(403, "Choose your assigned territory");
    }
    if (b.email) {
      b.email = b.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email))
        throw new AppError(400, "Enter a valid email");
      if (await Lead.exists({ email: b.email, org_id: null }))
        throw new AppError(409, "A Lead with this email already exists");
    }
    if (
      b.estimatedValue !== undefined &&
      (!Number.isFinite(Number(b.estimatedValue)) ||
        Number(b.estimatedValue) < 0)
    )
      throw new AppError(400, "Invalid estimated value");
    const l = await Lead.create({
      ...b,
      owner_id: req.user._id,
      status: "new",
      org_id: null,
    });
    await event(req, l, "system", "Lead captured");
    ok(res, l);
  }),
);
r.get(
  "/leads/:id",
  wrap(async (req, res) => {
    const lead = await assignedLead(req, req.params.id);
    const [offers, activity] = await Promise.all([
      NvLeadOffer.find({ lead_id: lead._id }).sort({ createdAt: -1 }).lean(),
      NvLeadActivity.find({ lead_id: lead._id })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    ]);
    ok(res, { lead, offers, activity });
  }),
);
r.patch(
  "/leads/:id",
  wrap(async (req, res) => {
    const l = await assignedLead(req, req.params.id);
    const b = pick(req.body, [
      "name",
      "company",
      "email",
      "phone",
      "notes",
      "nextStep",
      "nextActionAt",
      "estimatedValue",
      "consentSource",
    ]);
    if (b.name !== undefined) text(b.name, "Name", 200);
    validDate(b.nextActionAt);
    // Same email rules as capture: valid format and no second Lead with that email.
    if (typeof b.email === "string" && b.email.trim()) {
      b.email = b.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email))
        throw new AppError(400, "Enter a valid email");
      if (b.email !== l.email && (await Lead.exists({ email: b.email, org_id: null, _id: { $ne: l._id } })))
        throw new AppError(409, "A Lead with this email already exists");
    }
    if (req.body.status)
      b.status = validateStage(l.status, req.body.status, req.body);
    if (
      b.estimatedValue !== undefined &&
      (!Number.isFinite(Number(b.estimatedValue)) ||
        Number(b.estimatedValue) < 0)
    )
      throw new AppError(400, "Invalid estimated value");
    const saved = await Lead.findOneAndUpdate(
      { _id: l._id, updatedAt: l.updatedAt },
      { $set: b },
      { returnDocument: "after", runValidators: true },
    );
    if (!saved) throw new AppError(409, "Lead changed; refresh before retry");
    await event(
      req,
      l,
      b.status ? "status_change" : "system",
      b.status ? `Stage changed to ${b.status}` : "Commercial fields updated",
      { reason: req.body.reason },
    );
    ok(res, saved);
  }),
);
r.post(
  "/leads/:id/notes",
  wrap(async (req, res) => {
    const l = await assignedLead(req, req.params.id);
    ok(res, await event(req, l, "note", text(req.body.text, "Note")));
  }),
);
r.post(
  "/leads/:id/assign",
  wrap(async (req, res) => {
    teamOnly(req);
    const l = await assignedLead(req, req.params.id),
      reason = text(req.body.reason, "Transfer reason", 1000);
    if (!req.salesIds.some((x) => id(x) === id(req.body.owner_id)))
      throw new AppError(403, "Assignee is outside your direct team");
    if (
      l.territory_id &&
      !(await Territory.exists({
        _id: l.territory_id,
        $or: [
          { delegated_lead_id: req.user._id },
          { assigned_partner_id: req.body.owner_id },
        ],
      }))
    )
      throw new AppError(403, "Territory is outside delegated scope");
    const saved = await Lead.findOneAndUpdate(
      { _id: l._id, owner_id: l.owner_id },
      {
        $set: { owner_id: req.body.owner_id, assignedAt: new Date() },
        $push: {
          assignmentHistory: {
            by: req.user._id,
            from: l.owner_id,
            to: req.body.owner_id,
            reason,
            at: new Date(),
          },
        },
      },
      { returnDocument: "after" },
    );
    if (!saved) throw new AppError(409, "Lead already reassigned");
    await event(req, l, "system", "Lead reassigned", { reason });
    ok(res, saved);
  }),
);
r.post(
  "/leads/:id/offers",
  wrap(async (req, res) => {
    const l = await assignedLead(req, req.params.id);
    const amount = Number(req.body.amount),
      discount = Number(req.body.discountPct || 0);
    if (
      !Number.isFinite(amount) ||
      amount < 0 ||
      !Number.isFinite(discount) ||
      discount < 0 ||
      discount > 100
    )
      throw new AppError(400, "Invalid offer amount or discount");
    let previous;
    if (req.body.previous_id) {
      assertId(req.body.previous_id);
      previous = await NvLeadOffer.findOne({
        _id: req.body.previous_id,
        lead_id: l._id,
      });
      if (!previous) throw new AppError(404, "Previous offer not found");
      text(req.body.revisionReason, "Revision reason", 1000);
    }
    const offer = await NvLeadOffer.create({
      lead_id: l._id,
      title: text(req.body.title, "Offer title", 200),
      amount,
      price: amount,
      discountPct: discount,
      billingCycle: req.body.billingCycle || "monthly",
      createdBy: req.user._id,
      version: (previous?.version || 0) + 1,
      previous_id: previous?._id,
      revisionReason: req.body.revisionReason,
    });
    await event(req, l, "offer", `Offer draft created: ${offer.title}`, {
      offer_id: offer._id,
      version: offer.version,
    });
    ok(res, offer);
  }),
);
r.post(
  "/leads/:id/offers/:offerId/review",
  wrap(async (req, res) => {
    const l = await assignedLead(req, req.params.id);
    assertId(req.params.offerId);
    const o = await NvLeadOffer.findOne({
      _id: req.params.offerId,
      lead_id: l._id,
      status: "draft",
    });
    if (!o) throw new AppError(409, "Only draft offers can be submitted");
    const approval = await NvApproval.create({
      apr_code: genCode("APR"),
      type: "other",
      title: `Review offer: ${o.title}`,
      entityType: "NvLeadOffer",
      entity_id: o._id,
      requestedBy_id: req.user._id,
      requesterName: req.user.name,
      description: `Amount ${o.amount}, discount ${o.discountPct}%`,
      status: "pending",
    });
    o.status = "pending_approval";
    o.approval_id = approval._id;
    await o.save();
    ok(res, o);
  }),
);
r.post(
  "/leads/:id/offers/:offerId/send",
  wrap(async (req, res) => {
    const l = await assignedLead(req, req.params.id);
    assertId(req.params.offerId);
    const operationId = text(req.body.operationId, "Operation ID", 100),
      o = await NvLeadOffer.findOne({
        _id: req.params.offerId,
        lead_id: l._id,
      });
    if (!o) throw new AppError(404, "Offer not found");
    if (o.sendOperationId === operationId && o.deliveryState === "sent")
      return ok(res, { ...o.toObject(), replayed: true });
    if (o.status !== "approved" || !o.approval_id)
      throw new AppError(
        409,
        "An independent commercial approval is required before sending",
      );
    const approval = await NvApproval.findOne({
      _id: o.approval_id,
      entity_id: o._id,
      status: { $in: ["approved", "executed"] },
    });
    if (!approval?.decision?.by || id(approval.decision.by) === id(o.createdBy))
      throw new AppError(403, "Independent approval evidence required");
    if (
      !l.email ||
      String(req.body.recipient || "").toLowerCase() !== l.email.toLowerCase()
    )
      throw new AppError(400, "Send to the assigned Lead contact email");
    const subject = text(req.body.subject, "Subject", 200),
      body = text(req.body.body, "Message", 50000);
    const claimed = await NvLeadOffer.findOneAndUpdate(
      {
        _id: o._id,
        status: "approved",
        deliveryState: { $nin: ["sending", "sent", "uncertain"] },
      },
      {
        $set: {
          deliveryState: "sending",
          sendOperationId: operationId,
          deliveryRecipient: l.email,
        },
      },
      { returnDocument: "after" },
    );
    if (!claimed)
      throw new AppError(
        409,
        "This delivery is already submitted or needs reconciliation",
      );
    let result;
    try {
      result = await sendPersonalWorkEmail({
        userId: req.user._id,
        recipient: l.email,
        subject,
        body,
      });
    } catch (error) {
      await NvLeadOffer.updateOne(
        { _id: o._id },
        { $set: { deliveryState: "uncertain" } },
      );
      throw new AppError(
        502,
        "Delivery was not confirmed. Your offer is preserved; review the provider before retrying.",
      );
    }
    await NvLeadOffer.updateOne(
      { _id: o._id },
      {
        $set: {
          status: "sent",
          sentAt: new Date(),
          deliveryState: "sent",
          deliveryReference: result.id,
        },
      },
    );
    await event(req, l, "offer", `Offer version ${o.version} sent`, {
      offer_id: o._id,
      deliveryReference: result.id,
    });
    ok(res, await NvLeadOffer.findById(o._id));
  }),
);
r.post(
  "/leads/:id/offers/:offerId/outcome",
  wrap(async (req, res) => {
    const l = await assignedLead(req, req.params.id);
    assertId(req.params.offerId);
    if (!["accepted", "declined", "expired"].includes(req.body.status))
      throw new AppError(400, "Invalid commercial outcome");
    const evidence = text(req.body.evidence, "Outcome evidence", 5000);
    const o = await NvLeadOffer.findOneAndUpdate(
      { _id: req.params.offerId, lead_id: l._id, status: "sent" },
      { $set: { status: req.body.status } },
      { returnDocument: "after" },
    );
    if (!o) throw new AppError(409, "Only a sent offer can record an outcome");
    await event(req, l, "offer", `Offer ${req.body.status}: ${evidence}`, {
      offer_id: o._id,
    });
    ok(res, o);
  }),
);
r.post(
  "/leads/:id/convert",
  wrap(async (req, res) => {
    const l = await assignedLead(req, req.params.id),
      operationId = text(req.body.operationId, "Operation ID", 100);
    if (l.converted_to_org_id) {
      if (l.conversionOperationId !== operationId)
        throw new AppError(409, "Lead already converted");
      return ok(res, { organizationId: l.converted_to_org_id, replayed: true });
    }
    if (
      !["qualified", "discovery", "offer", "proposal", "negotiation"].includes(
        l.status,
      )
    )
      throw new AppError(409, "Qualify the Lead before conversion");
    let existing;
    if (req.body.organizationId) {
      assertId(req.body.organizationId);
      existing = await NvOrganization.findOne({
        _id: req.body.organizationId,
        ...orgScope(req),
      });
      if (!existing)
        throw new AppError(404, "Authorized Organization not found");
    }
    const key = crypto
      .createHash("sha256")
      .update(
        (l.email || l.website || `${l.company}|${l.phone}`)
          .trim()
          .toLowerCase(),
      )
      .digest("hex");
    if (!existing) {
      const duplicate = await NvOrganization.findOne({ commercialKey: key });
      if (duplicate) {
        if (
          !req.salesIds.some(
            (x) => id(x) === id(duplicate.referredByPartner_id),
          )
        )
          throw new AppError(
            409,
            "An existing Organization requires an authorized ownership review",
          );
        existing = duplicate;
      }
    }
    const session = await mongoose.startSession();
    let org;
    try {
      await session.withTransaction(async () => {
        const claimed = await Lead.updateOne(
          { _id: l._id, owner_id: l.owner_id, converted_to_org_id: null },
          { $set: { conversionOperationId: operationId } },
          { session },
        );
        if (!claimed.matchedCount)
          throw new AppError(409, "Conversion or assignment changed");
        org = existing;
        if (!org)
          [org] = await NvOrganization.create(
            [
              {
                org_code: genCode("ORG"),
                commercialKey: key,
                name: l.company || l.name,
                referredByPartner_id: l.owner_id,
                contacts: [
                  {
                    name: l.name,
                    email: l.email,
                    phone: l.phone,
                    primary: true,
                  },
                ],
                status: "onboarding",
              },
            ],
            { session },
          );
        await Lead.updateOne(
          { _id: l._id },
          { $set: { status: "won", converted_to_org_id: org._id } },
          { session },
        );
        await NvLeadActivity.create(
          [
            {
              lead_id: l._id,
              type: "status_change",
              text: "Converted to canonical Organization",
              actor_id: req.user._id,
              meta: { organizationId: org._id, operationId },
            },
          ],
          { session },
        );
      });
    } finally {
      await session.endSession();
    }
    await logAudit(req, {
      action: "Sales Lead converted",
      entityType: "Lead",
      entityId: l._id,
      meta: { organizationId: org._id },
    });
    ok(res, { organizationId: org._id });
  }),
);
r.get(
  "/organizations",
  wrap(async (req, res) =>
    ok(
      res,
      await NvOrganization.find(orgScope(req))
        .select(
          "name org_code status industry country region contacts planSlug mrr billingCycle onboarding referredByPartner_id renewalDate owner_id",
        )
        .limit(300)
        .lean(),
    ),
  ),
);
r.get(
  "/organizations/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const org = await NvOrganization.findOne({
      _id: req.params.id,
      ...orgScope(req),
    })
      .select(
        "name org_code status industry contacts planSlug mrr billingCycle onboarding referredByPartner_id renewalDate owner_id createdAt",
      )
      .lean();
    if (!org) throw new AppError(404, "Commercial Organization not found");
    const [leads, contracts, accruals, owner] = await Promise.all([
      Lead.find({ ...leadScope(req), converted_to_org_id: org._id }).lean(),
      NvContract.find({ org_id: org._id })
        .select("title status signedAt startDate endDate contract_code")
        .lean(),
      NvSalesAccrual.find({
        org_id: org._id,
        partner_id: { $in: req.salesIds },
      }).lean(),
      org.owner_id
        ? User.findById(org.owner_id).select("name email phoneNumber invitation addedBy").lean()
        : null,
    ]);
    const ownerView = owner
      ? {
          _id: owner._id,
          name: owner.name,
          email: owner.email,
          phoneNumber: owner.phoneNumber,
          invitation: invitationStatus(owner),
          // Only owners this Sales team created can be (re)invited from here.
          canInvite: req.salesIds.some((x) => id(x) === id(owner.addedBy)),
        }
      : null;
    ok(res, { organization: org, owner: ownerView, leads, contracts, accruals });
  }),
);

// Sales Partner -> Business Owner: create the owner's login for a referred
// Organization. The partner never chooses or sees the password: the owner gets a
// one-time setup link by email that opens the business dashboard's accept-invite page.
async function referredOrganization(req) {
  assertId(req.params.id);
  const org = await NvOrganization.findOne({
    _id: req.params.id,
    ...orgScope(req),
  });
  if (!org) throw new AppError(404, "Commercial Organization not found");
  return org;
}
r.post(
  "/organizations/:id/owner",
  wrap(async (req, res) => {
    const org = await referredOrganization(req);
    if (org.owner_id)
      throw new AppError(409, "This Organization already has an owner account");
    const name = text(req.body.name, "Owner name", 120),
      email = text(req.body.email, "Owner email", 254).toLowerCase(),
      phoneNumber =
        req.body.phoneNumber == null || req.body.phoneNumber === ""
          ? ""
          : text(req.body.phoneNumber, "Phone number", 50);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw new AppError(400, "A valid owner email is required");
    if (await User.exists({ email }))
      throw new AppError(409, "This email is already registered");
    let owner;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        [owner] = await User.create(
          [
            {
              name,
              email,
              phoneNumber,
              businessName: org.name,
              password: crypto.randomBytes(32).toString("base64url"),
              role: "business_owner",
              addedBy: req.user._id,
              verificationInfo: { verified: true },
            },
          ],
          { session },
        );
        const claimed = await NvOrganization.updateOne(
          { _id: org._id, owner_id: null },
          { $set: { owner_id: owner._id } },
          { session },
        );
        if (!claimed.modifiedCount)
          throw new AppError(409, "This Organization already has an owner account");
        await NvMembership.findOneAndUpdate(
          { org_id: org._id, user_id: owner._id },
          { $setOnInsert: { role: "owner", status: "active", permissions: ["*"] } },
          { upsert: true, session },
        );
      });
    } finally {
      await session.endSession();
    }
    await logAudit(req, {
      action: "Business owner account created by Sales",
      category: "access",
      entityType: "NvOrganization",
      entityId: org._id,
      entityName: org.name,
      meta: { ownerId: owner._id },
    });
    const invitation = await sendOwnerInvitation(owner, {
      businessName: org.name,
      invitedBy: req.user.name,
    });
    ok(res, {
      owner: { _id: owner._id, name: owner.name, email: owner.email, phoneNumber: owner.phoneNumber },
      organizationId: org._id,
      invitation,
    });
  }),
);
r.post(
  "/organizations/:id/owner/invite",
  wrap(async (req, res) => {
    const org = await referredOrganization(req);
    if (!org.owner_id) throw new AppError(404, "Create the owner account first");
    const owner = await User.findById(org.owner_id);
    if (!owner || owner.role !== "business_owner")
      throw new AppError(404, "Owner account not found");
    // Only accounts this Sales team created; never reset a pre-existing owner.
    if (!req.salesIds.some((x) => id(x) === id(owner.addedBy)))
      throw new AppError(403, "This owner account was not created by your Sales team");
    if (owner.isBlocked) throw new AppError(409, "The owner account is blocked");
    if (owner.invitation?.acceptedAt)
      throw new AppError(409, "The owner has already set up this account");
    ok(res, {
      invitation: await sendOwnerInvitation(owner, {
        businessName: org.name,
        invitedBy: req.user.name,
      }),
    });
  }),
);
r.get(
  "/tasks",
  wrap(async (req, res) => {
    const team = req.query.team === "true";
    if (team) teamOnly(req);
    ok(
      res,
      await NvTask.find(
        team
          ? { assignee_id: { $in: req.salesIds }, private: { $ne: true } }
          : { assignee_id: req.user._id },
      )
        .sort({ dueDate: 1 })
        .limit(300)
        .lean(),
    );
  }),
);
r.post(
  "/tasks",
  wrap(async (req, res) => {
    const b = pick(req.body, [
      "title",
      "description",
      "priority",
      "dueDate",
      "private",
      "subtasks",
    ]);
    b.title = text(b.title, "Task title", 200);
    validDate(b.dueDate);
    const assignee = req.body.assignee_id || req.user._id;
    if (id(assignee) !== id(req.user._id)) {
      teamOnly(req);
      if (!req.salesIds.some((x) => id(x) === id(assignee)))
        throw new AppError(403, "Assignee outside direct team");
    }
    const links = [];
    if (req.body.lead_id) {
      const l = await assignedLead(req, req.body.lead_id);
      if (id(l.owner_id) !== id(assignee))
        throw new AppError(403, "Linked Lead must belong to the assignee");
      links.push({ type: "lead", ref: id(l._id), label: l.company || l.name });
    }
    ok(
      res,
      await NvTask.create({
        ...b,
        task_code: genCode("TSK"),
        assignee_id: assignee,
        assignedBy: req.user._id,
        source: "manual",
        links,
      }),
    );
  }),
);
r.patch(
  "/tasks/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const t = await NvTask.findOne({
      _id: req.params.id,
      $or: [
        { assignee_id: req.user._id },
        ...(req.salesLead
          ? [{ assignee_id: { $in: req.salesIds }, private: { $ne: true } }]
          : []),
      ],
    });
    if (!t) throw new AppError(404, "Task not found");
    const b = pick(req.body, [
      "title",
      "description",
      "status",
      "dueDate",
      "priority",
      "subtasks",
      "completionEvidence",
    ]);
    if (
      b.status &&
      ![
        "todo",
        "in_progress",
        "blocked",
        "deferred",
        "done",
        "cancelled",
      ].includes(b.status)
    )
      throw new AppError(400, "Invalid Task status");
    if (b.dueDate === "") b.dueDate = null; // clearing the due date
    if (b.status === "deferred" && !b.dueDate)
      throw new AppError(400, "A new due date is required");
    validDate(b.dueDate);
    t.history.push({
      status: t.status,
      dueDate: t.dueDate,
      reason: req.body.reason,
      by: req.user._id,
      at: new Date(),
    });
    t.set(b);
    t.completedAt = t.status === "done" ? new Date() : null;
    await t.save();
    ok(res, t);
  }),
);
r.get(
  "/territories",
  wrap(async (req, res) =>
    ok(
      res,
      await Territory.find({
        $or: [
          { assigned_partner_id: { $in: req.salesIds } },
          { delegated_lead_id: req.user._id },
        ],
      }).lean(),
    ),
  ),
);
r.post(
  "/territories",
  wrap(async (req, res) => {
    teamOnly(req);
    assertId(req.body.parent_id);
    const parent = await Territory.findOne({
      _id: req.body.parent_id,
      delegated_lead_id: req.user._id,
    });
    if (!parent) throw new AppError(403, "Delegated parent territory required");
    const zipCodes = Array.isArray(req.body.zipCodes)
      ? req.body.zipCodes.map(String)
      : String(req.body.zipCodes || "")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
    if (!zipCodes.length || zipCodes.some((z) => !parent.zipCodes.includes(z)))
      throw new AppError(
        400,
        "Choose postal areas inside the delegated parent",
      );
    if (
      await Territory.exists({
        parent_id: parent._id,
        zipCodes: { $in: zipCodes },
      })
    )
      throw new AppError(409, "Postal areas overlap an existing sub-territory");
    if (!req.salesIds.some((x) => id(x) === id(req.body.assigned_partner_id)))
      throw new AppError(403, "Partner outside direct team");
    ok(
      res,
      await Territory.create({
        name: text(req.body.name, "Territory name", 200),
        region: parent.region,
        parent_id: parent._id,
        delegated_lead_id: req.user._id,
        zipCodes,
        assigned_partner_id: req.body.assigned_partner_id,
        status: "active",
        capacity: req.body.capacity || 30,
        industry: req.body.industry,
      }),
    );
  }),
);
r.get(
  "/commissions",
  wrap(async (req, res) => {
    const q = { partner_id: { $in: visibleIds(req) } };
    const [accruals, payouts, legacy, rules] = await Promise.all([
      NvSalesAccrual.find(q)
        .populate("org_id", "name")
        .sort({ createdAt: -1 })
        .limit(300)
        .lean(),
      NvPayout.find(q)
        .select(
          "payout_code partner_id period gross net status scheduledFor releasedAt rule_id",
        )
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
      Earning.find(q)
        .select(
          "partner_id amount commission commissionRate status paidAt stripeInvoiceId createdAt",
        )
        .sort({ createdAt: -1 })
        .limit(300)
        .lean(),
      NvCommissionRule.find({
        "assignments.partner_id": { $in: req.salesIds },
        status: "active",
      })
        .select(
          "name basis version flatRate tiers settlement eligibility effectiveFrom",
        )
        .lean(),
    ]);
    const linked = new Set(accruals.map((a) => String(a.evidence?.earning_id)));
    ok(res, {
      accruals: await commissionSettlementView(accruals),
      payouts,
      legacy: legacy.filter((e) => !linked.has(String(e._id))),
      paidTotal: await paidCommissionTotal(visibleIds(req)),
      rules,
    });
  }),
);
r.get("/team", (req, res) => {
  teamOnly(req);
  ok(res, req.salesMembers);
});
r.get(
  "/requests",
  wrap(async (req, res) =>
    ok(
      res,
      await NvSalesRequest.find(own(req))
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    ),
  ),
);
r.post(
  "/requests",
  wrap(async (req, res) => {
    if (req.body.kind === "coaching") {
      teamOnly(req);
      if (!req.salesMembers.some((m) => id(m._id) === id(req.body.reference)))
        throw new AppError(403, "Coaching subject outside direct team");
    }
    ok(
      res,
      await NvSalesRequest.create({
        ...pick(req.body, ["kind", "description", "reference"]),
        title: text(req.body.title, "Request title", 200),
        owner_id: req.user._id,
      }),
    );
  }),
);
r.get(
  "/preferences",
  wrap(async (req, res) =>
    ok(
      res,
      (await NvSalesPreferences.findOne({ user_id: req.user._id }).lean())
        ?.preferences || {},
    ),
  ),
);
r.put(
  "/preferences",
  wrap(async (req, res) => {
    const b = pick(req.body, [
      "density",
      "defaultView",
      "focusStart",
      "focusEnd",
      "meetingBuffer",
      "language",
      "timezone",
      "koraStyle",
      "brainEnabled",
      "emailNotifications",
      "pushNotifications",
      "digest",
      "quietStart",
      "quietEnd",
      "reducedMotion",
      "highContrast",
      "textScale",
      "signature",
    ]);
    if (
      b.textScale !== undefined &&
      (!Number.isFinite(Number(b.textScale)) ||
        b.textScale < 80 ||
        b.textScale > 160)
    )
      throw new AppError(400, "Text scale must be 80-160%");
    const updates = Object.fromEntries(
      Object.entries(b).map(([k, v]) => [`preferences.${k}`, v]),
    );
    const p = await NvSalesPreferences.findOneAndUpdate(
      { user_id: req.user._id },
      { $set: updates },
      { upsert: true, returnDocument: "after" },
    );
    ok(res, p.preferences);
  }),
);
r.get(
  "/conversations",
  wrap(async (req, res) =>
    ok(
      res,
      await NvConversation.find({ ...own(req), kind: "chat" })
        .select("-messages")
        .sort({ lastMessageAt: -1 })
        .limit(100)
        .lean(),
    ),
  ),
);
r.get(
  "/conversations/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const c = await NvConversation.findOne({
      _id: req.params.id,
      ...own(req),
      kind: "chat",
    });
    if (!c) throw new AppError(404, "Conversation not found");
    ok(res, c);
  }),
);
r.patch(
  "/conversations/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    if (
      req.body.folder_id &&
      !(await NvFolder.exists({ _id: req.body.folder_id, ...own(req) }))
    )
      throw new AppError(404, "Personal folder not found");
    ok(
      res,
      await NvConversation.findOneAndUpdate(
        { _id: req.params.id, ...own(req), kind: "chat" },
        { $set: pick(req.body, ["title", "folder_id", "pinned"]) },
        { returnDocument: "after", runValidators: true },
      ),
    );
  }),
);
r.post(
  "/chat",
  wrap(async (req, res) => {
    const prompt = text(req.body.message, "Message");
    let c;
    if (req.body.conversation_id) {
      assertId(req.body.conversation_id);
      c = await NvConversation.findOne({
        _id: req.body.conversation_id,
        ...own(req),
        kind: "chat",
      });
      if (!c) throw new AppError(404, "Conversation not found");
    } else
      c = new NvConversation({
        conv_code: genCode("CNV"),
        owner_id: req.user._id,
        title: prompt.slice(0, 70),
      });
    const [leads, memory] = await Promise.all([
      Lead.find({ ...leadScope(req), owner_id: req.user._id })
        .select("name company status nextStep estimatedValue")
        .limit(20)
        .lean(),
      NvPersonalMemory.find({ ...own(req), status: "confirmed" })
        .select("title content")
        .limit(20)
        .lean(),
    ]);
    const pref = await NvSalesPreferences.findOne({ user_id: req.user._id });
    const result = await askKora({
      system:
        "You are Kora, NOVYA Sales assistant. Only use authorized context. Distinguish fact from inference. Give concise useful drafts. Never claim to send, execute, approve or change a record. Changes require an explicit preview and user action. Never expose private context to other users.",
      prompt,
      history: c.messages.slice(-12),
      context: JSON.stringify({
        role: req.staff.role_id.slug,
        asOf: new Date(),
        leads,
        memory: pref?.preferences?.brainEnabled === false ? [] : memory,
      }),
    });
    if (!result.ok) throw new AppError(503, result.text);
    c.messages.push(
      { role: "user", content: prompt },
      { role: "kora", content: result.text },
    );
    c.lastMessageAt = new Date();
    await c.save();
    ok(res, c);
  }),
);
r.get(
  "/folders",
  wrap(async (req, res) =>
    ok(res, await NvFolder.find({ ...own(req), archivedAt: null }).lean()),
  ),
);
r.post(
  "/folders",
  wrap(async (req, res) =>
    ok(
      res,
      await NvFolder.create({
        ...pick(req.body, ["description"]),
        name: text(req.body.name, "Folder name", 100),
        owner_id: req.user._id,
      }),
    ),
  ),
);
r.delete(
  "/folders/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const f = await NvFolder.findOneAndUpdate(
      { _id: req.params.id, ...own(req) },
      { $set: { archivedAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!f) throw new AppError(404, "Folder not found");
    await NvConversation.updateMany(
      { ...own(req), folder_id: f._id },
      { $set: { folder_id: null } },
    );
    ok(res, { archived: true });
  }),
);
r.get(
  "/memory",
  wrap(async (req, res) =>
    ok(
      res,
      await NvPersonalMemory.find({ ...own(req), status: { $ne: "removed" } })
        .sort({ updatedAt: -1 })
        .lean(),
    ),
  ),
);
r.post(
  "/memory/url",
  wrap(async (req, res) => {
    const source = await fetchKnowledgeUrl(req.body.url);
    ok(
      res,
      await NvPersonalMemory.create({
        owner_id: req.user._id,
        title: text(req.body.title || source.url, "Source title", 250),
        content: source.content,
        source: source.url,
        category: "Imported",
        status: "proposed",
      }),
    );
  }),
);
r.post(
  "/memory",
  wrap(async (req, res) =>
    ok(
      res,
      await NvPersonalMemory.create({
        owner_id: req.user._id,
        title: text(req.body.title, "Memory title", 200),
        content: text(req.body.content, "Memory content"),
        category: req.body.category,
        source: req.body.source,
        status: "confirmed",
      }),
    ),
  ),
);
r.patch(
  "/memory/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    ok(
      res,
      await NvPersonalMemory.findOneAndUpdate(
        { _id: req.params.id, ...own(req) },
        { $set: pick(req.body, ["title", "content", "status", "category"]) },
        { returnDocument: "after", runValidators: true },
      ),
    );
  }),
);
r.post(
  "/memory/import",
  upload.single("file"),
  wrap(async (req, res) => {
    if (!req.file) throw new AppError(400, "Choose a file");
    ok(
      res,
      await NvPersonalMemory.create({
        owner_id: req.user._id,
        title: req.file.originalname,
        content: await extractDocumentText(req.file),
        source: req.file.originalname,
        category: "Imported",
        status: "proposed",
      }),
    );
  }),
);
r.get(
  "/knowledge",
  wrap(async (_req, res) =>
    ok(
      res,
      await NvArticle.find({ audience: "internal", status: "published" })
        .select("title summary body category version publishedAt author_id")
        .limit(200)
        .lean(),
    ),
  ),
);
r.get("/workflows", (req, res) => ok(res, workflowTemplates));
r.get(
  "/runs",
  wrap(async (req, res) =>
    ok(
      res,
      await NvWorkflowRun.find({
        initiatedBy: req.user._id,
        template_key: { $in: workflowTemplates.map((t) => `sales:${t.key}`) },
      })
        .sort({ createdAt: -1 })
        .limit(100)
        .lean(),
    ),
  ),
);
r.post(
  "/runs",
  wrap(async (req, res) => {
    const t = workflowTemplates.find((x) => x.key === req.body.key);
    if (!t) throw new AppError(400, "Unknown Sales workflow");
    const input = pick(req.body.input || {}, t.fields);
    for (const field of t.fields)
      text(String(input[field] ?? ""), field, 10000);
    if (input.lead_id) await assignedLead(req, input.lead_id);
    ok(
      res,
      await NvWorkflowRun.create({
        run_code: genCode("RUN"),
        template_key: `sales:${t.key}`,
        name: t.name,
        initiatedBy: req.user._id,
        input,
        status: "review",
        impact: { summary: t.description },
      }),
    );
  }),
);
r.post(
  "/runs/:id/confirm",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const session = await mongoose.startSession();
    let out;
    try {
      await session.withTransaction(async () => {
        const run = await NvWorkflowRun.findOneAndUpdate(
          { _id: req.params.id, initiatedBy: req.user._id, status: "review" },
          { $set: { status: "running" } },
          { session, returnDocument: "after" },
        );
        if (!run)
          throw new AppError(409, "Run already confirmed or unavailable");
        const b = run.input,
          key = run.template_key.replace("sales:", "");
        let l;
        if (b.lead_id) {
          l = await Lead.findOne({ _id: b.lead_id, ...leadScope(req) }).session(
            session,
          );
          if (!l) throw new AppError(403, "Lead assignment changed");
        }
        if (key === "qualify_lead") {
          validateStage(l.status, "qualified");
          l.status = "qualified";
          l.notes = b.notes;
          l.nextStep = b.nextStep;
          await l.save({ session });
        }
        if (key === "follow_up") {
          validDate(b.dueDate);
          const [task] = await NvTask.create(
            [
              {
                task_code: genCode("TSK"),
                title: b.title,
                dueDate: b.dueDate,
                assignee_id: l.owner_id,
                assignedBy: req.user._id,
                source: "workflow",
                links: [{ type: "lead", ref: id(l._id), label: l.name }],
              },
            ],
            { session },
          );
          out = { taskId: task._id };
        }
        if (key === "prepare_offer") {
          const amount = Number(b.amount);
          if (!Number.isFinite(amount) || amount < 0)
            throw new AppError(400, "Invalid offer amount");
          // Same shape as an offer drafted on the Lead: price, billing cycle and the next version.
          const latest = await NvLeadOffer.findOne({ lead_id: l._id }).sort({ version: -1 }).session(session);
          const [offer] = await NvLeadOffer.create(
            [
              {
                lead_id: l._id,
                title: b.title,
                amount,
                price: amount,
                billingCycle: b.billingCycle || "monthly",
                version: (latest?.version || 0) + 1,
                status: "draft",
                createdBy: req.user._id,
              },
            ],
            { session },
          );
          out = { offerId: offer._id };
        }
        if (l)
          await NvLeadActivity.create(
            [
              {
                lead_id: l._id,
                type: key === "meeting_note" ? "meeting" : "system",
                text: key === "meeting_note" ? b.notes : run.name,
                actor_id: req.user._id,
              },
            ],
            { session },
          );
        if (["support_request", "commission_review"].includes(key))
          await NvSalesRequest.create(
            [
              {
                owner_id: req.user._id,
                kind: key === "support_request" ? "support" : "commission",
                title: b.title,
                description: b.description,
                reference: b.reference,
              },
            ],
            { session },
          );
        run.status = "completed";
        run.result = out || { recordId: l?._id };
        run.completedAt = new Date();
        await run.save({ session });
        out = run;
      });
    } finally {
      await session.endSession();
    }
    ok(res, out);
  }),
);
r.post(
  "/runs/:id/cancel",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const run = await NvWorkflowRun.findOneAndUpdate(
      { _id: req.params.id, initiatedBy: req.user._id, status: "review" },
      { $set: { status: "cancelled" } },
      { returnDocument: "after" },
    );
    if (!run)
      throw new AppError(409, "Only a pending preview can be cancelled");
    ok(res, run);
  }),
);
r.get(
  "/office",
  wrap(async (req, res) =>
    ok(
      res,
      await NvOfficeDoc.find(docScope(req))
        .sort({ updatedAt: -1 })
        .limit(200)
        .lean(),
    ),
  ),
);
r.post(
  "/office",
  wrap(async (req, res) =>
    ok(
      res,
      await NvOfficeDoc.create({
        owner_id: req.user._id,
        title: text(req.body.title, "File title", 200),
        kind: req.body.kind,
        content: cleanOfficeContent(req.body.content || {}, req.body.kind),
        status: "draft",
      }),
    ),
  ),
);
r.get(
  "/office/:id",
  wrap(async (req, res) => ok(res, await document(req))),
);
r.patch(
  "/office/:id",
  wrap(async (req, res) => {
    const d = await document(req, true);
    assertRevision(d.__v, req.body.revision);
    const content = cleanOfficeContent(req.body.content ?? d.content, d.kind);
    const saved = await NvOfficeDoc.findOneAndUpdate(
      { _id: d._id, __v: d.__v },
      {
        $set: {
          ...pick(req.body, ["title", "status"]),
          content,
          lastEditedBy: req.user._id,
        },
        $push: {
          versions: {
            version: d.__v + 1,
            content: d.content,
            at: new Date(),
            by: req.user._id,
          },
        },
        $inc: { __v: 1 },
      },
      { returnDocument: "after", runValidators: true },
    );
    if (!saved) throw new AppError(409, "File changed; refresh before saving");
    ok(res, saved);
  }),
);
r.put(
  "/office/:id/share",
  wrap(async (req, res) => {
    const d = await document(req, true);
    if (id(d.owner_id) !== id(req.user._id))
      throw new AppError(403, "Only the owner can share");
    const member = await NvTeamMember.findOne({
      email: String(req.body.email || "").toLowerCase(),
      status: "active",
    });
    if (!member?.user_id)
      throw new AppError(404, "Active staff recipient not found");
    if (!["view", "edit", "comment"].includes(req.body.permission))
      throw new AppError(400, "Invalid permission");
    const existing = d.sharedWith.find(
      (s) => id(s.user_id) === id(member.user_id),
    );
    if (existing) existing.permission = req.body.permission;
    else
      d.sharedWith.push({
        user_id: member.user_id,
        permission: req.body.permission,
      });
    await d.save();
    ok(res, d);
  }),
);
r.get(
  "/office/:id/export",
  wrap(async (req, res) => {
    const d = await document(req),
      out = await exportOfficeDocument(d);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="novya-${d._id}.${out.extension}"`,
    );
    res.type(out.mime).send(out.buffer);
  }),
);
r.post(
  "/office/import",
  upload.single("file"),
  wrap(async (req, res) => {
    if (!req.file) throw new AppError(400, "Choose a file");
    const parsed = await importOfficeFile(req.file);
    ok(
      res,
      await NvOfficeDoc.create({
        title: req.file.originalname,
        kind: parsed.kind,
        owner_id: req.user._id,
        content: cleanOfficeContent(parsed.content, parsed.kind),
        importedFrom: req.file.originalname,
      }),
    );
  }),
);
r.get(
  "/assets",
  wrap(async (req, res) =>
    ok(
      res,
      (
        await NvAsset.find(await assetReadScope(req))
          .sort({ updatedAt: -1 })
          .limit(300)
          .lean()
      ).map((a) => ({ ...a, canEdit: id(a.uploadedBy) === id(req.user._id) })),
    ),
  ),
);
r.get(
  "/assets/:id/content",
  wrap(async (req, res) => {
    const a = await asset(req);
    if (!a.file.storageKey)
      throw new AppError(404, "File content is not locally available");
    const name = path.basename(a.file.storageKey);
    if (name !== a.file.storageKey)
      throw new AppError(400, "Invalid file reference");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="asset-${a._id}"`,
    );
    res
      .type(a.file.mime || "application/octet-stream")
      .send(await readFile(path.join(storage, name)));
  }),
);
async function saveAsset(req, replacing) {
  if (!req.file) throw new AppError(400, "Choose a file");
  if (
    ![
      "image/png",
      "image/jpeg",
      "image/webp",
      "application/pdf",
      "text/plain",
      "text/csv",
    ].includes(req.file.mimetype)
  )
    throw new AppError(400, "Use PNG, JPG, WebP, PDF, TXT or CSV");
  const key = crypto.randomUUID();
  await mkdir(storage, { recursive: true });
  await writeFile(path.join(storage, key), req.file.buffer);
  const file = {
    storageKey: key,
    mime: req.file.mimetype,
    sizeBytes: req.file.size,
  };
  if (replacing) {
    const a = await asset(req, true);
    a.versions.push({
      url: a.file.storageKey,
      by: req.user._id,
      note: "Previous file",
    });
    a.file = file;
    a.checksum = crypto
      .createHash("sha256")
      .update(req.file.buffer)
      .digest("hex");
    await a.save();
    return a;
  }
  return NvAsset.create({
    name: req.file.originalname,
    type: req.file.mimetype.startsWith("image/") ? "image" : "document",
    file,
    uploadedBy: req.user._id,
    source: "upload",
    checksum: crypto.createHash("sha256").update(req.file.buffer).digest("hex"),
  });
}
r.post(
  "/assets",
  upload.single("file"),
  wrap(async (req, res) => ok(res, await saveAsset(req, false))),
);
r.post(
  "/assets/:id/replace",
  upload.single("file"),
  wrap(async (req, res) => {
    await asset(req, true);
    ok(res, await saveAsset(req, true));
  }),
);
r.patch(
  "/assets/:id",
  wrap(async (req, res) => {
    const a = await asset(req, true);
    a.set(pick(req.body, ["name", "tags", "folder"]));
    await a.save();
    ok(res, a);
  }),
);
r.get(
  "/collections",
  wrap(async (req, res) =>
    ok(
      res,
      (
        await NvCollection.find({
          org_id: null,
          $or: [
            { createdBy: req.user._id },
            { "members.user_id": req.user._id },
          ],
        }).lean()
      ).map((c) => ({ ...c, canManage: id(c.createdBy) === id(req.user._id) })),
    ),
  ),
);
r.post(
  "/collections",
  wrap(async (req, res) =>
    ok(
      res,
      await NvCollection.create({
        name: text(req.body.name, "Collection name", 200),
        description: req.body.description,
        createdBy: req.user._id,
        visibility: "private",
      }),
    ),
  ),
);
r.patch(
  "/collections/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const c = await NvCollection.findOne({
      _id: req.params.id,
      org_id: null,
      createdBy: req.user._id,
    });
    if (!c) throw new AppError(404, "Owned collection not found");
    if (req.body.assets) {
      if (!Array.isArray(req.body.assets) || req.body.assets.length > 300)
        throw new AppError(400, "Invalid assets");
      const count = await NvAsset.countDocuments({
        _id: { $in: req.body.assets },
        org_id: null,
        $or: [{ uploadedBy: req.user._id }, { source: "brand_kit" }],
      });
      if (count !== new Set(req.body.assets).size)
        throw new AppError(403, "Asset outside your library");
      c.assets = req.body.assets;
    }
    if (req.body.email) {
      const m = await NvTeamMember.findOne({
        email: String(req.body.email).toLowerCase(),
        status: "active",
      });
      if (!m) throw new AppError(404, "Active staff recipient not found");
      if (!c.members.some((x) => id(x.user_id) === id(m.user_id)))
        c.members.push({ user_id: m.user_id, permission: "view" });
    }
    if (req.body.name) c.name = text(req.body.name, "Collection name", 200);
    await c.save();
    ok(res, c);
  }),
);
r.get(
  "/brand-kits",
  wrap(async (_req, res) =>
    ok(res, await NvBrandKit.find({ org_id: null }).lean()),
  ),
);
r.get(
  "/calendar",
  wrap(async (req, res) =>
    ok(
      res,
      await NvCalendarEvent.find({
        cancelledAt: null,
        $or: [own(req), { attendees: req.user._id }],
      })
        .sort({ startsAt: 1 })
        .limit(500)
        .lean(),
    ),
  ),
);
r.post(
  "/calendar",
  wrap(async (req, res) => {
    const b = pick(req.body, [
      "title",
      "description",
      "startsAt",
      "endsAt",
      "location",
      "kind",
      "meetingUrl",
    ]);
    b.title = text(b.title, "Event title", 200);
    validDate(b.startsAt);
    validDate(b.endsAt);
    if (!b.startsAt || !b.endsAt || new Date(b.startsAt) >= new Date(b.endsAt))
      throw new AppError(400, "End time must be after start time");
    if (b.meetingUrl && !/^https?:\/\//i.test(b.meetingUrl))
      throw new AppError(400, "Meeting URL must use HTTP or HTTPS");
    ok(
      res,
      await NvCalendarEvent.create({
        ...b,
        owner_id: req.user._id,
        visibility: "private",
      }),
    );
  }),
);
r.patch(
  "/calendar/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const e = await NvCalendarEvent.findOne({
      _id: req.params.id,
      ...own(req),
    });
    if (!e) throw new AppError(404, "Owned event not found");
    const b = pick(req.body, [
      "title",
      "description",
      "startsAt",
      "endsAt",
      "location",
      "kind",
      "meetingUrl",
    ]);
    validDate(b.startsAt);
    validDate(b.endsAt);
    if (new Date(b.startsAt || e.startsAt) >= new Date(b.endsAt || e.endsAt))
      throw new AppError(400, "End time must be after start time");
    if (b.meetingUrl && !/^https?:\/\//i.test(b.meetingUrl))
      throw new AppError(400, "Invalid meeting URL");
    e.set(b);
    await e.save();
    ok(res, e);
  }),
);
r.delete(
  "/calendar/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const event = await NvCalendarEvent.findOneAndUpdate(
      { _id: req.params.id, ...own(req), cancelledAt: null },
      { $set: { cancelledAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!event) throw new AppError(404, "Owned event not found");
    await logAudit(req, {
      action: "Personal Sales event cancelled",
      entityType: "NvCalendarEvent",
      entityId: event._id,
      before: event.toObject(),
    });
    ok(res, { cancelled: true });
  }),
);
r.get(
  "/recipients",
  wrap(async (req, res) =>
    ok(
      res,
      await NvTeamMember.find({
        status: "active",
        user_id: { $nin: [req.user._id, null] },
      })
        .select("user_id name email title")
        .limit(300)
        .lean(),
    ),
  ),
);
r.get(
  "/threads",
  wrap(async (req, res) => {
    const staffIds = await NvTeamMember.find({
      status: { $in: ["active", "on_leave"] },
    }).distinct("user_id");
    ok(
      res,
      await Inbox.find({
        $and: [
          { participants: req.user._id },
          { participants: { $not: { $elemMatch: { $nin: staffIds } } } },
        ],
      })
        .populate("participants", "name email")
        .sort({ lastMessageAt: -1 })
        .limit(100)
        .lean(),
    );
  }),
);
r.post(
  "/threads",
  wrap(async (req, res) => {
    assertId(req.body.recipientId);
    if (
      !(await NvTeamMember.exists({
        user_id: req.body.recipientId,
        status: "active",
      }))
    )
      throw new AppError(404, "Active staff recipient not found");
    const content = text(req.body.content, "Message", 10000),
      participants = [req.user._id, req.body.recipientId];
    let thread = await Inbox.findOne({
      isGroup: false,
      participants: { $all: participants, $size: 2 },
    });
    if (!thread) thread = new Inbox({ participants, createdBy: req.user._id });
    thread.messages.push({
      sender_id: req.user._id,
      content,
      sentAt: new Date(),
    });
    thread.lastMessage = content;
    thread.lastMessageAt = new Date();
    await thread.save();
    ok(res, thread);
  }),
);
r.post(
  "/threads/:id/messages",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const t = await Inbox.findOne({
      _id: req.params.id,
      participants: req.user._id,
    });
    if (!t) throw new AppError(404, "Conversation not found");
    const staffIds = await NvTeamMember.find({
      user_id: { $in: t.participants },
      status: { $in: ["active", "on_leave"] },
    }).distinct("user_id");
    if (t.participants.some((p) => !staffIds.some((s) => id(s) === id(p))))
      throw new AppError(404, "Staff conversation not found");
    const content = text(req.body.content, "Message");
    t.messages.push({ sender_id: req.user._id, content, sentAt: new Date() });
    t.lastMessage = content;
    t.lastMessageAt = new Date();
    await t.save();
    ok(res, t);
  }),
);
r.get(
  "/account",
  wrap(async (req, res) =>
    ok(res, {
      _id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      phoneNumber: req.user.phoneNumber,
      profileImage: req.user.profileImage,
      mfaEnabled: !!req.user.mfa?.enabled,
      currentSession: req.auth?.sid,
      role: req.staff.role_id.slug,
    }),
  ),
);
r.patch(
  "/account",
  wrap(async (req, res) => {
    req.user.set(pick(req.body, ["name", "phoneNumber"]));
    if (req.body.name) text(req.body.name, "Name", 150);
    await req.user.save();
    ok(res, {
      name: req.user.name,
      email: req.user.email,
      phoneNumber: req.user.phoneNumber,
    });
  }),
);
r.get(
  "/sessions",
  wrap(async (req, res) =>
    ok(
      res,
      (
        await NvAuthSession.find({
          user_id: req.user._id,
          tokenVersion: req.user.tokenVersion || 0,
          revokedAt: null,
          expiresAt: { $gt: new Date() },
        })
          .select("userAgent createdAt expiresAt")
          .lean()
      ).map((s) => ({ ...s, current: id(s._id) === req.auth?.sid })),
    ),
  ),
);
r.delete(
  "/sessions/:id",
  wrap(async (req, res) => {
    assertId(req.params.id);
    const s = await NvAuthSession.findOneAndUpdate(
      { _id: req.params.id, user_id: req.user._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { returnDocument: "after" },
    );
    if (!s) throw new AppError(404, "Session not found");
    ok(res, { revoked: true, current: id(s._id) === req.auth?.sid });
  }),
);
r.get(
  "/connections",
  wrap(async (req, res) => {
    const u = await User.findById(req.user._id)
      .select(
        "emailProviders.provider emailProviders.providerEmail emailProviders.scopes emailProviders.connectedAt emailProviders.updatedAt",
      )
      .lean();
    ok(
      res,
      (u.emailProviders || []).map((p) => ({
        provider: p.provider,
        email: p.providerEmail,
        scopes: p.scopes,
        connectedAt: p.connectedAt,
        updatedAt: p.updatedAt,
      })),
    );
  }),
);
r.delete(
  "/connections/:provider",
  wrap(async (req, res) => {
    if (!["gmail", "outlook"].includes(req.params.provider))
      throw new AppError(400, "Unsupported provider");
    await User.updateOne(
      { _id: req.user._id },
      { $pull: { emailProviders: { provider: req.params.provider } } },
    );
    await logAudit(req, {
      action: "Personal email connection revoked",
      category: "security",
      entityType: "User",
      entityId: req.user._id,
      meta: { provider: req.params.provider },
    });
    ok(res, { disconnected: true });
  }),
);
export default r;
