import { model, oid } from '../utils/novyaModel.js';

export const NvTeamProject = model('NvTeamProject', {
  title: { type: String, required: true }, description: String,
  lead_id: oid('User', { index: true }), members: [oid('User')], services: [oid('NvService')],
  status: { type: String, enum: ['new', 'contacted', 'ready', 'in_progress', 'resolved'], default: 'new' },
  priority: { type: String, enum: ['low', 'medium', 'high', 'urgent'], default: 'medium' }, dueAt: Date,
});
export const NvServiceOwnership = model('NvServiceOwnership', {
  service_id: oid('NvService', { required: true, unique: true }),
  lead_id: oid('User', { index: true }), primary_id: oid('User'), secondary_ids: [oid('User')],
  onCallHours: { type: Number, default: 0, min: 0, max: 168 }, capacity: { type: Number, default: 100, min: 0, max: 100 },
  notes: String,
});
export const NvAccessRequest = model('NvAccessRequest', {
  approval_id: oid('NvApproval'),
  request_code: { type: String, unique: true }, requested_by: oid('User', { required: true, index: true }),
  service_id: oid('NvService', { required: true }), environment_id: oid('NvEnvironment', { required: true }),
  scope: { type: String, required: true }, reason: { type: String, required: true }, expiresAt: { type: Date, required: true },
  status: { type: String, enum: ['requested', 'approved', 'active', 'expired', 'revoked', 'rejected'], default: 'requested' },
  decision: { by: oid('User'), at: Date, reason: String },
});
export const NvChangeDraft = model('NvChangeDraft', {
  owner_id: oid('User', { required: true, index: true }), service_id: oid('NvService', { required: true }),
  title: { type: String, required: true }, repo: String, branch: String, purpose: String,
  files: [{ path: String, content: String, original: String }],
  revision: { type: Number, default: 1 },
  status: { type: String, enum: ['draft', 'in_review', 'changes_requested', 'approved'], default: 'draft' },
  review: { by: oid('User'), at: Date, revision: Number, note: String },
  // CI results and previews come only from configured canonical providers.
  checks: [{ name: String, status: String, source: String, revision: Number }],
  preview: { url: String, revision: Number, source: String },
});
export const NvDeliveryRequest = model('NvDeliveryRequest', {
  approval_id: oid('NvApproval'),
  request_code: { type: String, unique: true }, requested_by: oid('User', { required: true, index: true }),
  service_id: oid('NvService', { required: true }), environment_id: oid('NvEnvironment', { required: true }),
  change_id: oid('NvChangeDraft'), release_id: oid('NvRelease'), revision: Number,
  artifact: { type: String, required: true }, reason: { type: String, required: true }, rollbackPlan: { type: String, required: true },
  status: { type: String, enum: ['pending_approval', 'approved', 'rejected', 'cancelled'], default: 'pending_approval' },
});
export const NvDeveloperCoaching = model('NvDeveloperCoaching', {
  lead_id: oid('User', { required: true }), member_id: oid('User', { required: true }),
  title: { type: String, required: true }, note: String, dueAt: Date,
});
