import { model, oid, Mixed } from '../utils/novyaModel.js';

// Business-owner preferences are isolated from the platform administrator's NvSettings singleton.
export const OwnerSettings = model('OwnerSettings', {
  owner_id: oid('User', { required: true, unique: true }),
  sections: { type: Mixed, default: {} },
  revision: { type: Number, default: 1 },
});
export const OwnerSettingsAudit = model('OwnerSettingsAudit', {
  owner_id: oid('User', { required: true, index: true }),
  action: { type: String, required: true }, section: String, detail: String,
}, { indexes: [[{ owner_id: 1, createdAt: -1 }]] });
export const OwnerPrivacyRequest = model('OwnerPrivacyRequest', {
  owner_id: oid('User', { required: true, index: true }),
  kind: { type: String, enum: ['export', 'erasure', 'rectification', 'restriction'], required: true },
  subjectName: { type: String, required: true }, subjectEmail: String, note: String,
  status: { type: String, enum: ['received', 'in_progress', 'completed', 'rejected'], default: 'received' },
  dueAt: Date, completedAt: Date,
});
export const OwnerCustomField = model('OwnerCustomField', {
  owner_id: oid('User', { required: true, index: true }),
  label: { type: String, required: true }, key: { type: String, required: true },
  entity: { type: String, enum: ['customer', 'appointment', 'team'], required: true },
  kind: { type: String, enum: ['text', 'number', 'date', 'checkbox', 'select'], default: 'text' },
  options: [String], required: { type: Boolean, default: false }, archived: { type: Boolean, default: false },
}, { indexes: [[{ owner_id: 1, entity: 1, key: 1 }, { unique: true }]] });
export const OwnerCustomFieldValues = model('OwnerCustomFieldValues', {
  owner_id: oid('User', { required: true, index: true }),
  entity: { type: String, enum: ['customer', 'appointment', 'team'], required: true },
  record_id: { type: String, required: true }, values: { type: Mixed, default: {} },
  revision: { type: Number, default: 1 },
}, { indexes: [[{ owner_id: 1, entity: 1, record_id: 1 }, { unique: true }]] });
export const OwnerDataJob = model('OwnerDataJob', {
  owner_id: oid('User', { required: true, index: true }),
  filename: String, kind: { type: String, enum: ['import', 'export'], required: true },
  status: { type: String, enum: ['validated', 'processing', 'completed', 'invalid', 'failed'], required: true },
  rows: { type: [Mixed], select: false }, issues: [Mixed], mapping: Mixed,
  total: Number, imported: { type: Number, default: 0 }, completedAt: Date,
});
