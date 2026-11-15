import catchAsync from '../utils/catchAsync.js';
import AppError from '../errors/AppError.js';
import { assertId } from '../utils/novyaHelpers.js';
import { ownerContext } from './businessOverview.controller.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvLiveEvent, NvLiveSession } from '../model/novyaLive.model.js';
import { NvChannelConversation } from '../model/novyaProvider.model.js';
import { NvBusinessTask, NvBusinessRequest } from '../model/novyaBusiness.model.js';
import Appointment from '../model/appointment.model.js';
import { dateKey, validTimezone } from '../utils/businessOverview.js';

const channels = ['phone', 'whatsapp', 'website_chat', 'email', 'sms', 'portal'];
const live = new Set(['active', 'handoff', 'needs_review']);
const respond = (res, data) => res.json({ success: true, data });
async function saveActive(record) {
  record.$where = { status: { $nin: ['completed', 'closed', 'failed'] } };
  try { await record.save(); } catch (error) { if (error.name === 'DocumentNotFoundError') throw new AppError(409, 'This conversation has ended'); throw error; }
}
const normalizeSession = row => ({ _id: String(row._id), source: 'session', code: row.session_code, channel: row.channel, contact: row.contact?.name || 'Customer', status: row.status, handledBy: row.handledBy, startedAt: row.startedAt, durationSec: row.durationSec, topic: row.topic, flagged: row.flagged, locationId: row.location_id ? String(row.location_id) : '', updatedAt: row.updatedAt });
const normalizeChannel = row => ({ _id: String(row._id), source: 'channel', code: row.externalId, channel: row.channel, contact: row.customer_id?.name || 'Customer', status: row.status === 'closed' ? 'completed' : row.status, handledBy: row.owner_id ? 'human' : 'kora', startedAt: row.createdAt, durationSec: null, topic: row.messages?.at(-1)?.text || '', flagged: !!row.flagged, locationId: '', updatedAt: row.updatedAt });

export const getBusinessLive = catchAsync(async (req, res) => {
  const context = await ownerContext(req), timezone = validTimezone(req.user.timezone || 'UTC'), today = dateKey(new Date(), timezone);
  const locationId = typeof req.query.location === 'string' ? req.query.location : '';
  const org = context.org ? await NvOrganization.findById(context.org._id).select('locations aiAgents integrations').lean() : null;
  if (locationId && !org?.locations.some(location => String(location._id) === locationId)) throw new AppError(404, 'Location not found');
  const orgScope = org ? { org_id: org._id } : { _id: null };
  const since = new Date(Date.now() - 30 * 86400000);
  const [sessions, conversations, events, appointments, requests, requestCount] = await Promise.all([
    NvLiveSession.find({ ...orgScope, ...(locationId ? { location_id: locationId } : {}), $or: [{ startedAt: { $gte: since } }, { status: { $in: [...live] } }] }).select('-transcript -provider -aiNotes -intervention').sort({ startedAt: -1 }).lean(),
    locationId ? [] : NvChannelConversation.find({ ...orgScope, $or: [{ updatedAt: { $gte: since } }, { status: { $ne: 'closed' } }] }).populate('customer_id', 'name').sort({ updatedAt: -1 }).lean(),
    NvLiveEvent.find(orgScope).sort({ at: -1 }).limit(50).select('text kind channel status at ref').lean(),
    Appointment.find({ $and: [context.scope, { status: { $in: ['started', 'ongoing'] } }, ...(locationId ? [{ location: locationId }] : [])] }).populate('customer', 'name').populate('client', 'name').populate('employee', 'name').select('customer client employee startTime service status').limit(20).lean(),
    NvBusinessRequest.find({ ...orgScope, status: 'pending' }).select('title kind createdAt expiresAt proposal').sort({ createdAt: -1 }).limit(50).lean(),
    NvBusinessRequest.countDocuments({ ...orgScope, status: 'pending' }),
  ]);
  const items = [...sessions.map(normalizeSession), ...conversations.map(normalizeChannel)].sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt));
  const channelRows = channels.map(channel => {
    const rows = items.filter(item => item.channel === channel), active = rows.filter(item => live.has(item.status)).length;
    const completed = rows.filter(item => item.status === 'completed' && item.durationSec > 0);
    const integration = org?.integrations.find(item => item.provider.toLowerCase().includes(channel === 'website_chat' ? 'website' : channel));
    const agent = org?.aiAgents.find(item => item.channel === channel || item.key === `ai_${channel}`);
    return { channel, total: rows.length, active, today: rows.filter(item => dateKey(item.startedAt, timezone) === today).length, handoffs: rows.filter(item => item.status === 'handoff').length, needsAttention: rows.filter(item => item.status === 'needs_review' || item.flagged).length, avgDurationSec: completed.length ? Math.round(completed.reduce((sum, item) => sum + item.durationSec, 0) / completed.length) : null, connection: agent?.status || integration?.status || 'not_connected' };
  });
  const activeItems = items.filter(item => live.has(item.status));
  respond(res, { today, timezone, updatedAt: new Date(), sessions: items, channels: channelRows, events, appointments: appointments.map(item => ({ _id: String(item._id), customer: item.customer?.name || item.client?.name || 'Customer', employee: item.employee?.name || '', time: item.startTime, service: item.service, status: item.status })), requests, locations: (org?.locations || []).map(location => ({ _id: String(location._id), name: location.name, city: location.city, active: location.active, sessions: items.filter(item => item.locationId === String(location._id) && live.has(item.status)).length })), kpis: { active: activeItems.length, handledToday: items.filter(item => item.status === 'completed' && dateKey(item.updatedAt, timezone) === today).length, attention: activeItems.filter(item => item.status === 'needs_review' || item.flagged).length + requestCount, teamActive: context.employees.filter(item => ['working', 'on_break'].includes(item.status)).length, totalStaff: context.employees.length }, window: 'Last 30 days plus ongoing sessions' });
});
async function liveRecord(req) {
  const { org } = await ownerContext(req); assertId(req.params.id);
  const source = req.query.source === 'channel' ? 'channel' : 'session';
  const Model = source === 'channel' ? NvChannelConversation : NvLiveSession;
  let query = Model.findOne({ _id: req.params.id, org_id: org?._id || null });
  if (source === 'channel') query = query.populate('customer_id', 'name phone email');
  const record = await query;
  if (!org || !record) throw new AppError(404, 'Conversation not found');
  return { record, source, org };
}
export const getBusinessLiveSession = catchAsync(async (req, res) => {
  const { record, source } = await liveRecord(req);
  const item = record.toObject();
  const normalized = source === 'channel' ? normalizeChannel(item) : normalizeSession(item);
  respond(res, { ...normalized, contactDetails: source === 'channel' ? { name: item.customer_id?.name || 'Customer', phone: item.customer_id?.phone, email: item.customer_id?.email } : item.contact, intent: item.intent || '', aiNotes: item.aiNotes || '', outcome: item.outcome || '', transcript: source === 'channel' ? item.messages.map(message => ({ from: message.from === 'ai' ? 'kora' : message.from, text: message.text, at: message.at, delivery: message.delivery })) : item.transcript, handover: item.handover || item.intervention || null, callControlAvailable: false });
});
export const businessLiveAction = catchAsync(async (req, res) => {
  const { record, source, org } = await liveRecord(req);
  const { kind } = req.body, note = typeof req.body.note === 'string' ? req.body.note.trim() : '';
  if (!['note', 'handoff', 'flag'].includes(kind)) throw new AppError(400, 'Choose note, handoff or flag');
  if (note.length < 10 || note.length > 1000) throw new AppError(400, 'Add a note of 10–1000 characters');
  if (['completed', 'closed', 'failed'].includes(record.status)) throw new AppError(409, 'This conversation has ended');
  let result;
  if (kind === 'handoff') {
    if (source === 'channel' && record.handover?.task_id) return respond(res, { taskId: record.handover.task_id, message: 'A handover task already exists' });
    const operationId = `live-handoff-${source}-${record._id}`;
    const task = await NvBusinessTask.findOneAndUpdate({ operationId }, { $setOnInsert: { org_id: org._id, operationId, title: `Customer handover · ${record.channel}`, description: note, source: 'channel', sharedDesk: true, createdBy: req.user._id, links: [`live_conversation:${source}:${record._id}`] } }, { upsert: true, returnDocument: 'after' });
    if (source === 'channel') { record.status = 'handoff'; record.handover = { reason: note, at: new Date(), task_id: task._id }; }
    else { record.status = 'handoff'; record.intervention = { by: req.user._id, at: new Date(), kind: 'escalate', note }; }
    await saveActive(record); result = { taskId: task._id, message: 'Handover task created for your team' };
  } else {
    if (source === 'session') {
      if (kind === 'flag') { record.flagged = true; record.status = 'needs_review'; }
      record.transcript.push({ from: 'system', text: `${req.user.name} · internal ${kind}: ${note}`, at: new Date() });
      await saveActive(record);
    } else {
      // Internal notes are tasks, never outbound messages or fabricated transcript entries.
      if (kind === 'flag') { record.flagged = true; await saveActive(record); }
      await NvBusinessTask.create({ org_id: org._id, title: `${kind === 'flag' ? 'Review' : 'Note'} · ${record.channel} conversation`, description: note, source: 'channel', sharedDesk: true, createdBy: req.user._id, links: [`live_conversation:${source}:${record._id}`] });
    }
    result = { message: kind === 'flag' ? 'Conversation flagged for your team' : 'Internal note saved' };
  }
  await NvLiveEvent.create({ org_id: org._id, kind: 'team', text: `${req.user.name} added a ${kind} to a ${record.channel} conversation`, channel: record.channel, status: kind === 'flag' ? 'review' : kind === 'handoff' ? 'handoff' : 'completed', ref: { model: source === 'channel' ? 'NvChannelConversation' : 'NvLiveSession', id: record._id } });
  respond(res, result);
});
