import { model, oid } from '../utils/novyaModel.js';
export const BusinessHelpFeedback = model('BusinessHelpFeedback', {
  owner_id: oid('User', { required: true }), articleKey: { type: String, required: true }, helpful: { type: Boolean, required: true },
}, { indexes: [[{ owner_id: 1, articleKey: 1 }, { unique: true }]] });
export const BusinessSupportAttachment = model('BusinessSupportAttachment', {
  ticket_id: oid('SupportTicket', { required: true }), owner_id: oid('User', { required: true }),
  name: String, mime: String, bytes: Number, content: { type: Buffer, select: false },
});
