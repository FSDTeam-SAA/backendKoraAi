import AppError from "../errors/AppError.js";
import { NvApproval } from "../model/novyaOps.model.js";
import { NvAction } from "../model/novyaKora.model.js";
import { NvWorkflowRun } from "../model/novyaOps.model.js";
import { NvEscalation } from "../model/novyaSupport.model.js";
import { NvPayout,NvLeadOffer } from "../model/novyaSales.model.js";
import { NvRefund } from "../model/novyaFinance.model.js";
import { runExecutor, getExecutor, executorPermissionFor } from "./novyaExecutors.js";
import { assertPermission } from "./novyaPermissions.js";
import { NvLiveEvent } from "../model/novyaLive.model.js";
import { createNotifications } from "./notification.service.js";
import { genCode } from "./novyaHelpers.js";
import { NvTenantAccess } from "../model/novyaTenantAccess.model.js";
import { NvAccessRequest, NvDeliveryRequest, NvChangeDraft } from '../model/developerExperience.model.js';

/** Create a pending approval (optionally linked to an action / workflow run / payout...) */
export const createApproval = async ({ type = "other", title, description = "", entityType, entity_id, entityName, org_id, user, source = "user", priority = "medium", executor, action_id, run_id, risk, dueAt }) => {
  let riskLevel = risk?.level;
  if (!riskLevel && executor?.kind) riskLevel = getExecutor(executor.kind).risk;
  return NvApproval.create({
    apr_code: genCode("APR"),
    type, title, description, entityType, entity_id, entityName, org_id,
    requestedBy_id: user?._id || null,
    requesterName: user?.name || (source === "kora" ? "Kora" : "System"),
    source, priority, executor, action_id, run_id, dueAt,
    risk: { level: riskLevel || "low", notes: risk?.notes || [] },
  });
};

/** Approve (and execute) or reject. Single code path used by Approvals, Kora actions, workflows, escalations, payouts. */
export const decideApproval = async (approval, { decision, note = "", user, req, executeNow = true }) => {
  if (!["approve", "reject"].includes(decision)) throw new AppError(400, "Decision must be approve or reject");
  if (approval.status !== "pending") throw new AppError(400, `Approval already ${approval.status}`);
  if(approval.dueAt && approval.dueAt <= new Date())throw new AppError(409,'Approval expired; request a new review');
  if (decision === "approve" && String(approval.requestedBy_id?._id || approval.requestedBy_id) === String(user?._id)) throw new AppError(403, "The requester cannot approve their own action; an independent approver is required");
  if (decision === 'approve' && approval.entityType === 'NvDeliveryRequest') {
    const delivery = await NvDeliveryRequest.findOne({ _id: approval.entity_id, status: 'pending_approval' });
    if (!delivery) throw new AppError(409, 'Delivery request is no longer pending');
    if (delivery.change_id && !await NvChangeDraft.exists({ _id: delivery.change_id, revision: delivery.revision, status: 'approved', 'review.revision': delivery.revision }))
      throw new AppError(409, 'The exact change revision is no longer approved; request a new delivery review');
  }
  if (decision === 'approve' && approval.entityType === 'NvAction' && approval.action_id &&
      !await NvAction.exists({ _id: approval.action_id, status: { $in: ['draft', 'pending_approval'] } }))
    throw new AppError(409, 'The action is no longer awaiting approval');
  // The approver must hold the permission the action needs; otherwise the approval would be recorded and then fail.
  const requiredPermission = decision === "approve" && executeNow ? executorPermissionFor(approval.executor?.kind) : null;
  if (requiredPermission) {
    try { await assertPermission(user, requiredPermission); }
    catch { throw new AppError(403, `You cannot approve this request: it needs the "${requiredPermission}" permission, which your role does not have`); }
  }
  // Claim the pending decision before execution so parallel clicks cannot run an action twice.
  if (approval._id) {
    const claim = await NvApproval.updateOne({ _id:approval._id,status:"pending" }, { $set:{ status:decision === "reject" ? "rejected" : "approved",decision:{ by:user?._id,at:new Date(),note } } });
    if (!claim.matchedCount) throw new AppError(409, "Another administrator has already decided this request");
  }
  approval.decision = { by: user?._id, at: new Date(), note };

  if (decision === "reject") {
    approval.status = "rejected";
    await approval.save();
    await cascade(approval, "rejected");
    return approval;
  }

  approval.status = "approved";
  if (executeNow && approval.executor?.kind) {
    try {
      const result = await runExecutor(approval.executor.kind, approval.executor.params || {}, { userId: user?._id, req });
      approval.status = "executed";
      approval.execution = { status: "succeeded", result, at: new Date() };
    } catch (e) {
      approval.status = "failed";
      approval.execution = { status: "failed", error: e.message, at: new Date() };
    }
  }
  await approval.save();
  await cascade(approval, approval.status);

  if (approval.requestedBy_id) {
    createNotifications({ recipient: approval.requestedBy_id, sender: user?._id, type: "system", title: `Request ${approval.status}`, body: approval.title, metadata: { category: "novya_approval", approvalId: approval._id, status: approval.status } }).catch(() => {});
  }
  NvLiveEvent.create({ kind: "team", text: `${approval.title} — ${approval.status}`, orgName: approval.entityName, status: approval.status === "failed" ? "failed" : "completed" }).catch(() => {});
  return approval;
};

/** Push approval outcome to the objects that created it */
const cascade = async (a, status) => {
  if (a.entityType === 'NvDeliveryRequest' && a.entity_id) {
    await NvDeliveryRequest.updateOne({ _id: a.entity_id, status: 'pending_approval' }, { $set: { status: ['approved', 'executed'].includes(status) ? 'approved' : 'rejected' } });
    if (a.run_id) await NvWorkflowRun.updateOne({ _id: a.run_id }, { $set: { status: ['approved', 'executed'].includes(status) ? 'completed' : 'cancelled', completedAt: new Date(), 'result.message': ['approved', 'executed'].includes(status) ? 'Production approval recorded. No deployment was executed.' : 'Production request rejected.' } });
    return;
  }
  if (a.entityType === 'NvAccessRequest' && a.entity_id) {
    await NvAccessRequest.updateOne({ _id: a.entity_id, status: 'requested' }, { $set: { status: ['approved', 'executed'].includes(status) ? 'approved' : 'rejected', decision: { by: a.decision?.by, at: a.decision?.at, reason: a.decision?.note } } });
    return;
  }
  if(a.entityType==='NvLeadOffer'&&a.entity_id)await NvLeadOffer.updateOne({_id:a.entity_id,status:'pending_approval'},{$set:{status:status==='approved'||status==='executed'?'approved':'draft'}});
  const executed = status === "executed";
  if(a.entityType==="NvTenantAccess"&&a.entity_id&&status==="rejected")await NvTenantAccess.updateOne({_id:a.entity_id,status:"pending"},{$set:{status:"rejected"}});
  if (a.action_id) {
    await NvAction.findByIdAndUpdate(a.action_id, {
      status: executed ? "executed" : status === "rejected" ? "rejected" : status === "failed" ? "failed" : "approved",
      result: a.execution?.result || a.execution?.error,
      executedAt: executed ? new Date() : undefined,
    });
  }
  if (a.run_id) {
    await NvWorkflowRun.findByIdAndUpdate(a.run_id, {
      status: executed ? "completed" : status === "rejected" ? "cancelled" : status === "failed" ? "failed" : "running",
      result: a.execution?.result, error: a.execution?.error, completedAt: executed ? new Date() : undefined,
    });
  }
  if (a.type === "payout" && a.entity_id) {
    if(!executed)await NvPayout.findByIdAndUpdate(a.entity_id, { status: status === "rejected" ? "held" : status==='failed'?'failed':"approved" });
  }
  if (a.type === "billing_refund" && a.entity_id) {
    if(!executed)await NvRefund.findByIdAndUpdate(a.entity_id, { status: status === "rejected" ? "rejected" : status==='failed'?'failed':"approved" });
  }
  if (a.entityType === "NvEscalation" && a.entity_id) {
    await NvEscalation.findByIdAndUpdate(a.entity_id, {
      state: "decided",
      "decision.outcome": status === "rejected" ? "rejected" : "approved",
      "decision.by": a.decision?.by, "decision.at": new Date(), "decision.note": a.decision?.note,
    });
  }
};
