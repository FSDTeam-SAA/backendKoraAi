import { model, oid, Mixed } from '../utils/novyaModel.js';

// Drafts and published desired configuration are separate. A publish is not a
// claim that a third-party phone/WhatsApp provider has applied the configuration.
export const BusinessSupporter = model('NvBusinessSupporter', {
  org_id: oid('NvOrganization', { required: true }),
  channel: { type: String, enum: ['phone', 'whatsapp'], required: true },
  revision: { type: Number, default: 1 },
  draft: { type: Mixed, required: true },
  published: Mixed,
  publishedAt: Date,
  publishedBy: oid('User'),
  updatedBy: oid('User'),
}, { indexes: [[{ org_id: 1, channel: 1 }, { unique: true }]] });
