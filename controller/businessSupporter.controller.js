import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvLiveSession, NvLiveEvent } from '../model/novyaLive.model.js';
import { NvChannelConversation, NvCustomerKnowledge } from '../model/novyaProvider.model.js';
import { BusinessKnowledge } from '../model/businessKnowledge.model.js';
import { BusinessSupporter } from '../model/businessSupporter.model.js';
import Service from '../model/service.model.js';
import Employee from '../model/employee.model.js';
import Appointment from '../model/appointment.model.js';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../errors/AppError.js';
import { assertId, searchFilter, parsePaging } from '../utils/novyaHelpers.js';
import { defaultSupporter, supporterSections, validateSupporterConfig, validateSupporterSection } from '../utils/businessSupporter.js';
import { dateKey, validTimezone } from '../utils/businessOverview.js';

const send = (res, data, meta) => res.json({ success: true, data, ...(meta ? { meta } : {}) });
export const supporterOwner = catchAsync(async (req, _res, next) => {
  if (req.user?.role !== 'business_owner') throw new AppError(403, 'Business owner access required');
  req.supporterOrg = await NvOrganization.findOne({ owner_id: req.user._id }).select('name status aiAgents integrations').lean();
  if (!req.supporterOrg) throw new AppError(409, 'Complete business onboarding before setting up Supporter');
  if (['suspended', 'churned'].includes(req.supporterOrg.status)) throw new AppError(403, 'Organization operations are restricted');
  next();
});
const channelParam = req => { if (!Object.hasOwn(supporterSections, req.params.channel)) throw new AppError(404, 'Supporter channel not found'); return req.params.channel; };
const revision = req => { if (!Number.isInteger(req.body.revision) || req.body.revision < 0) throw new AppError(400, 'Configuration revision required'); return req.body.revision; };
async function config(req, channel) {
  const saved = await BusinessSupporter.findOne({ org_id: req.supporterOrg._id, channel }).lean();
  return saved || { channel, revision: 0, draft: defaultSupporter(channel, validTimezone(req.user.timezone || 'UTC'), req.supporterOrg.name), published: null, publishedAt: null };
}
function present(row) { return { channel: row.channel, revision: row.revision, draft: row.draft, published: row.published || null, publishedAt: row.publishedAt || null, updatedAt: row.updatedAt || null, deployment: { available: false, status: 'provider_adapter_required', message: 'Published preferences are saved in NOVYA. Applying them to live calls or WhatsApp requires a provider configuration adapter.' } }; }
async function assertSelections(req, value) {
  const org_id = req.supporterOrg._id;
  const rules = value.appointments;
  if (rules) {
    const [services, staff] = await Promise.all([
      rules.serviceIds.length ? Service.countDocuments({ _id: { $in: rules.serviceIds }, $or: [{ org_id }, { org_id: null, owner_id: req.user._id }], isActive: true, archivedAt: null }) : 0,
      rules.staffIds.length ? Employee.countDocuments({ userId: { $in: rules.staffIds }, owner_id: req.user._id }) : 0,
    ]);
    if (services !== rules.serviceIds.length || staff !== rules.staffIds.length) throw new AppError(400, 'Some selected services or employees are unavailable');
  }
  if (value.media?.outgoingDocumentIds.length) {
    const ids = value.media.outgoingDocumentIds;
    if (await NvCustomerKnowledge.countDocuments({ _id: { $in: ids }, org_id, status: 'published', channels: 'whatsapp' }) !== ids.length) throw new AppError(400, 'Outgoing files must reference published WhatsApp knowledge');
  }
}
async function saveConfig(req, channel, patch) {
  const expected = revision(req);
  if (expected === 0) {
    try { return await BusinessSupporter.create({ org_id: req.supporterOrg._id, channel, updatedBy: req.user._id, ...patch }); }
    catch (error) { if (error.code === 11000) throw new AppError(409, 'Configuration changed. Reload before saving.'); throw error; }
  }
  const row = await BusinessSupporter.findOneAndUpdate({ org_id: req.supporterOrg._id, channel, revision: expected }, { $set: { ...patch, updatedBy: req.user._id }, $inc: { revision: 1 } }, { returnDocument: 'after' });
  if (!row) throw new AppError(409, 'Configuration changed. Reload before saving.');
  return row;
}
export const getSupporter = catchAsync(async (req, res) => {
  const org_id = req.supporterOrg._id, timezone = validTimezone(req.user.timezone || 'UTC'), today = dateKey(new Date(), timezone);
  const [sessionMetrics, conversationMetrics, events, knowledge, services, employees, appointmentsToday, configs] = await Promise.all([
    NvLiveSession.aggregate([{ $match: { org_id, channel: { $in: ['phone', 'whatsapp'] } } }, { $group: { _id: '$channel', today: { $sum: { $cond: [{ $eq: [{ $dateToString: { date: '$startedAt', format: '%Y-%m-%d', timezone } }, today] }, 1, 0] } }, active: { $sum: { $cond: [{ $in: ['$status', ['active', 'handoff', 'needs_review']] }, 1, 0] } }, handovers: { $sum: { $cond: [{ $eq: ['$status', 'handoff'] }, 1, 0] } }, completedToday: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'completed'] }, { $eq: [{ $dateToString: { date: '$endedAt', format: '%Y-%m-%d', timezone, onNull: '' } }, today] }] }, 1, 0] } }, durationSec: { $avg: { $cond: [{ $and: [{ $eq: ['$channel', 'phone'] }, { $eq: ['$status', 'completed'] }, { $gt: ['$durationSec', 0] }] }, '$durationSec', null] } } } }]),
    NvChannelConversation.aggregate([{ $match: { org_id, channel: { $in: ['phone', 'whatsapp'] } } }, { $group: { _id: '$channel', today: { $sum: { $cond: [{ $eq: [{ $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone } }, today] }, 1, 0] } }, active: { $sum: { $cond: [{ $in: ['$status', ['active', 'handoff']] }, 1, 0] } }, handovers: { $sum: { $cond: [{ $eq: ['$status', 'handoff'] }, 1, 0] } }, completedToday: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'closed'] }, { $eq: [{ $dateToString: { date: '$updatedAt', format: '%Y-%m-%d', timezone } }, today] }] }, 1, 0] } } } }]),
    NvLiveEvent.find({ org_id, channel: { $in: ['phone', 'whatsapp'] } }).sort({ at: -1 }).limit(8).select('text channel status at').lean(),
    NvCustomerKnowledge.aggregate([{ $match: { org_id } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Service.find({ $or: [{ org_id }, { org_id: null, owner_id: req.user._id }], isActive: true, archivedAt: null }).select('name published').sort({ name: 1 }).limit(500).lean(),
    Employee.find({ owner_id: req.user._id }).populate('userId', 'name').select('userId position').limit(500).lean(),
    Appointment.countDocuments({ org_id, status: { $ne: 'cancelled' }, $expr: { $eq: [{ $dateToString: { date: { $ifNull: ['$startsAt', '$appointmentDate'] }, format: '%Y-%m-%d', timezone, onNull: '' } }, today] } }),
    BusinessSupporter.find({ org_id }).select('channel revision publishedAt updatedAt').lean(),
  ]);
  const channels = ['phone', 'whatsapp'].map(channel => {
    const a = sessionMetrics.find(item => item._id === channel), b = conversationMetrics.find(item => item._id === channel);
    const agent = req.supporterOrg.aiAgents?.find(item => item.channel === channel || item.key === `ai_${channel}`);
    const integration = req.supporterOrg.integrations?.find(item => item.provider?.toLowerCase().includes(channel === 'phone' ? 'voice' : channel));
    return { channel, connection: agent?.status || integration?.status || 'not_connected', phoneNumber: agent?.phoneNumber || '', provider: agent?.provider || integration?.provider || '', today: (a?.today || 0) + (b?.today || 0), active: (a?.active || 0) + (b?.active || 0), handovers: (a?.handovers || 0) + (b?.handovers || 0), completedToday: (a?.completedToday || 0) + (b?.completedToday || 0), avgDurationSec: a?.durationSec === undefined || a.durationSec === null ? null : Math.round(a.durationSec), configuration: configs.find(item => item.channel === channel) || null };
  });
  send(res, { channels, events, today, timezone, appointmentsToday, knowledge: { published: knowledge.find(row => row._id === 'published')?.count || 0, drafts: knowledge.find(row => row._id === 'draft')?.count || 0, archived: knowledge.find(row => row._id === 'archived')?.count || 0 }, services, employees: employees.filter(row => row.userId).map(row => ({ _id: row.userId._id, name: row.userId.name, position: row.position })), providerDeploymentAvailable: false });
});
export const getConfig = catchAsync(async (req, res) => send(res, present(await config(req, channelParam(req)))));
export const saveSection = catchAsync(async (req, res) => {
  const channel = channelParam(req), row = await config(req, channel), section = req.params.section;
  const validated = validateSupporterSection(channel, section, req.body.values);
  await assertSelections(req, { [section]: validated });
  const draft = { ...row.draft, [section]: validated };
  send(res, present(await saveConfig(req, channel, { draft })));
});
export const discardDraft = catchAsync(async (req, res) => {
  const channel = channelParam(req), row = await config(req, channel);
  const draft = row.published || defaultSupporter(channel, validTimezone(req.user.timezone || 'UTC'), req.supporterOrg.name);
  send(res, present(await saveConfig(req, channel, { draft })));
});
export const publishConfig = catchAsync(async (req, res) => {
  const channel = channelParam(req), row = await config(req, channel);
  const draft = validateSupporterConfig(channel, row.draft);
  await assertSelections(req, draft);
  send(res, present(await saveConfig(req, channel, { draft, published: draft, publishedAt: new Date(), publishedBy: req.user._id })));
});
export const previewConfig = catchAsync(async (req, res) => {
  const channel = channelParam(req), row = await config(req, channel);
  const draft = req.body.section ? { ...row.draft, [req.body.section]: validateSupporterSection(channel, req.body.section, req.body.values) } : row.draft;
  const validated = validateSupporterConfig(channel, draft);
  await assertSelections(req, validated);
  send(res, { valid: true, mode: 'configuration_preview', sideEffectsExecuted: false, sections: Object.keys(validated), message: channel === 'phone' ? validated.greeting.opening : validated.welcome.standard, fallback: validated.knowledge.unsupported, flow: (channel === 'phone' ? validated.greeting : validated.flow).nodes.map(node => ({ id: node.id, label: node.label, next: node.next })), deployment: 'provider_adapter_required' });
});
function knowledgeValues(body, creating = false) {
  const values = {};
  for (const [key, max] of [['title', 160], ['content', 60000]]) if (creating || body[key] !== undefined) { if (typeof body[key] !== 'string' || !body[key].trim() || body[key].length > max || body[key].includes('\u0000')) throw new AppError(400, `${key} is required and must be within ${max} characters`); values[key] = body[key].trim(); }
  if (creating || body.channels !== undefined) { const channels = body.channels || ['phone', 'whatsapp']; if (!Array.isArray(channels) || !channels.length || channels.some(channel => !['phone', 'whatsapp'].includes(channel))) throw new AppError(400, 'Choose Phone or WhatsApp knowledge channels'); values.channels = [...new Set(channels)]; }
  if (body.status !== undefined) { if (!['draft', 'published', 'archived'].includes(body.status)) throw new AppError(400, 'Choose a valid knowledge status'); values.status = body.status; }
  return values;
}
export const listKnowledge = catchAsync(async (req, res) => {
  const { page, limit, skip } = parsePaging(req.query), filter = { org_id: req.supporterOrg._id };
  if (req.query.channel) { if (!['phone', 'whatsapp'].includes(req.query.channel)) throw new AppError(400, 'Choose a valid channel'); filter.channels = req.query.channel; }
  if (req.query.status) { if (!['draft', 'published', 'archived'].includes(req.query.status)) throw new AppError(400, 'Choose a valid knowledge status'); filter.status = req.query.status; } else filter.status = { $ne: 'archived' };
  if (req.query.q) Object.assign(filter, searchFilter(String(req.query.q).slice(0, 100), ['title', 'content']));
  const [rows, total] = await Promise.all([NvCustomerKnowledge.find(filter).sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), NvCustomerKnowledge.countDocuments(filter)]);
  send(res, rows, { page, pages: Math.max(1, Math.ceil(total / limit)), total });
});
export const createKnowledge = catchAsync(async (req, res) => { const values = knowledgeValues(req.body, true); send(res, await NvCustomerKnowledge.create({ org_id: req.supporterOrg._id, ...values, ...(values.status === 'published' ? { verifiedBy: req.user._id, verifiedAt: new Date() } : {}) })); });
export const updateKnowledge = catchAsync(async (req, res) => {
  assertId(req.params.id); if (!Number.isInteger(req.body.version) || req.body.version < 1) throw new AppError(400, 'Knowledge version required');
  const values = knowledgeValues(req.body); if (!Object.keys(values).length) throw new AppError(400, 'No changes supplied');
  if (values.status === 'published') Object.assign(values, { verifiedBy: req.user._id, verifiedAt: new Date() });
  else Object.assign(values, { verifiedBy: null, verifiedAt: null });
  // Editing an approved source returns it to draft until the owner approves it again.
  if (['content', 'title', 'channels'].some(key => values[key] !== undefined) && values.status === undefined) values.status = 'draft';
  const row = await NvCustomerKnowledge.findOneAndUpdate({ _id: req.params.id, org_id: req.supporterOrg._id, version: req.body.version }, { $set: values, $inc: { version: 1 } }, { returnDocument: 'after', runValidators: true });
  if (!row) throw new AppError(409, 'Knowledge changed or is unavailable. Reload before saving.');
  send(res, row);
});
export const importBrain = catchAsync(async (req, res) => {
  assertId(req.body.knowledgeId);
  const source = await BusinessKnowledge.findOne({ _id: req.body.knowledgeId, owner_id: req.user._id, status: 'active', visibility: 'assistant' }).lean();
  if (!source) throw new AppError(404, 'Shared Brain knowledge not found');
  send(res, await NvCustomerKnowledge.create({ org_id: req.supporterOrg._id, title: source.title, content: source.content, channels: ['phone', 'whatsapp'], status: 'draft' }));
});
export const importDocument = catchAsync(async (req, res) => {
  if (!req.file) throw new AppError(400, 'Choose a document');
  const extension = req.file.originalname.split('.').at(-1).toLowerCase(); let content;
  try {
    if (extension === 'pdf') { const { PDFParse } = await import('pdf-parse'); const parser = new PDFParse({ data: req.file.buffer }); try { content = (await parser.getText()).text; } finally { await parser.destroy(); } }
    else if (extension === 'docx') { const mammoth = await import('mammoth'); content = (await mammoth.extractRawText({ buffer: req.file.buffer })).value; }
    else content = req.file.buffer.toString('utf8');
  } catch { throw new AppError(422, 'Unable to read this document. Use a text-based PDF, DOCX, TXT or Markdown file.'); }
  content = String(content || '').trim();
  if (!content || content.includes('\u0000') || content.length > 60000) throw new AppError(422, 'Use a readable document with up to 60,000 characters of text');
  const values = knowledgeValues({ title: req.body.title || req.file.originalname.slice(0, 160), content, channels: ['phone', 'whatsapp'] }, true);
  send(res, await NvCustomerKnowledge.create({ org_id: req.supporterOrg._id, ...values, status: 'draft' }));
});
