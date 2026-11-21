import { createApproval } from './novyaApprovals.js';
export async function linkDeveloperApproval(req, doc, { runId, actionId } = {}) {
  const delivery=doc.constructor.modelName==='NvDeliveryRequest';
  const approval=await createApproval({
    type:delivery?'other':'access_request',
    title:delivery?`Engineering delivery approval · ${doc.request_code}`:`Temporary engineering access · ${doc.request_code}`,
    description:delivery?`Artifact: ${doc.artifact}\nService: ${doc.service_id}\nEnvironment: ${doc.environment_id}\nPurpose: ${doc.reason}\nRollback: ${doc.rollbackPlan}\nThis decision records approval only; canonical CI/CD execution remains separate.`:`Service: ${doc.service_id}\nEnvironment: ${doc.environment_id}\nScope: ${doc.scope}\nPurpose: ${doc.reason}\nProvider activation remains separate.`,
    entityType:doc.constructor.modelName,entity_id:doc._id,entityName:doc.request_code,
    user:req.user,source:runId?'workflow':'user',run_id:runId,action_id:actionId,
    risk:{level:'high',notes:['Exact target and independent approval required. No provider operation is executed by this approval.']},
    dueAt:doc.expiresAt,
  });
  doc.approval_id=approval._id;await doc.save();return approval;
}
