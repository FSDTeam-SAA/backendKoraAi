import { model, oid } from '../utils/novyaModel.js';

export const businessKnowledgeBlocks = [
  { key: 'business', name: 'Business', description: 'Company facts, locations and operating model.', topics: ['Company Profile', 'Locations & Hours', 'Contact Information', 'Operating Model', 'Legal Details', 'Brand Positioning'] },
  { key: 'services', name: 'Services & Products', description: 'Offers, variants, availability and requirements.', topics: ['Services', 'Products', 'Availability'] },
  { key: 'pricing', name: 'Pricing', description: 'Prices, packages, discounts and payment rules.', topics: ['Prices', 'Packages', 'Payment Rules'] },
  { key: 'policies', name: 'Policies', description: 'Booking, cancellations, privacy and internal rules.', topics: ['Booking', 'Cancellations', 'Privacy', 'Internal Rules'] },
  { key: 'customers', name: 'Customers', description: 'Customer preferences, segments and common needs.', topics: ['Preferences', 'Segments', 'Common Questions'] },
  { key: 'team', name: 'Team & Operations', description: 'Roles, workflows, responsibilities and routines.', topics: ['Roles', 'Responsibilities', 'Routines'] },
  { key: 'brand', name: 'Website & Brand', description: 'Brand voice, website information and visual guidelines.', topics: ['Brand Voice', 'Website Information', 'Guidelines'] },
  { key: 'support', name: 'Support & Communication', description: 'FAQs, channels, escalation and response rules.', topics: ['FAQs', 'Channels', 'Escalation'] },
];
export const BusinessKnowledge = model('NvBusinessKnowledge', {
  owner_id: oid('User', { required: true, index: true }),
  title: { type: String, required: true, trim: true, maxlength: 160 },
  content: { type: String, required: true, maxlength: 60000 },
  block: { type: String, enum: businessKnowledgeBlocks.map(block => block.key), required: true, index: true },
  topic: { type: String, default: 'Company Profile', maxlength: 80 },
  sourceType: { type: String, enum: ['manual', 'document', 'url', 'business'], default: 'manual' },
  sourceUrl: { type: String, default: '', maxlength: 2000 },
  fileName: { type: String, default: '', maxlength: 250 },
  fileBytes: Number,
  visibility: { type: String, enum: ['assistant', 'private'], default: 'assistant' },
  status: { type: String, enum: ['active', 'archived'], default: 'active' },
  revision: { type: Number, default: 1 },
}, { indexes: [[{ owner_id: 1, status: 1, block: 1, updatedAt: -1 }]] });

export async function businessKnowledgeContext(ownerId, prompt) {
  const terms = [...new Set(prompt.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [])].slice(0, 15);
  const filter = { owner_id: ownerId, status: 'active', visibility: 'assistant' };
  const rx = terms.length ? new RegExp(terms.join('|'), 'iu') : null;
  const matching = rx ? await BusinessKnowledge.find({ ...filter, $or: [{ title: rx }, { content: rx }, { topic: rx }] }).select('title content block topic').sort({ updatedAt: -1 }).limit(100).lean() : [];
  const rows = matching.length ? matching : await BusinessKnowledge.find(filter).select('title content block topic').sort({ updatedAt: -1 }).limit(12).lean();
  const ranked = rows.map(row => ({ row, score: terms.reduce((score, term) => score + (row.title.toLowerCase().includes(term) ? 4 : 0) + (row.content.toLowerCase().includes(term) ? 1 : 0), 0) })).sort((a, b) => b.score - a.score);
  return ranked.slice(0, 12).map(({ row }) => ({ id: String(row._id), title: row.title, block: row.block, topic: row.topic, content: row.content.slice(0, 4000) }));
}
