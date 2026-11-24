import express from 'express';
import crypto from 'node:crypto';
import multer from 'multer';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../errors/AppError.js';
import Appointment from '../model/appointment.model.js';
import Employee from '../model/employee.model.js';
import Request from '../model/request.model.js';
import Leave from '../model/leave.model.js';
import Notification from '../model/notification.model.js';
import Activity from '../model/activity.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvBusinessTask, NvBusinessRequest, NvBusinessPayment } from '../model/novyaBusiness.model.js';
import { NvLiveEvent } from '../model/novyaLive.model.js';
import { CustomerTimeCorrection } from '../model/customerTime.model.js';
import { MobileAppSettings, MobileBugReport, MobileFeedState } from '../model/mobileApp.model.js';
import SupportTicket from '../model/supportTicket.model.js';
import { NvArticle } from '../model/novyaSupport.model.js';
import { businessHelpCatalog } from '../utils/businessHelpCatalog.js';
import { assertId, searchFilter } from '../utils/novyaHelpers.js';
import { appointmentDay, changePercent, dateKey, occupancyForDay, shiftDay, validDay, validTimezone } from '../utils/businessOverview.js';

// Shared Kora Go endpoints (settings, bug reports) and owner-only mobile projections
// (attention, revenue, reports, activity). Mounted after the /business/mobile scope middleware,
// so req.mobile (membership scope) and req.org are always present.
const r = express.Router();
const send = (res, data) => res.json({ success: true, data });
const DAY = 86400000;
const money = value => Math.round((Number(value) || 0) * 100) / 100;
const priceOf = row => Number(row.serviceSnapshot?.price) || 0;
const clock = (date, timezone) => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(date));

// ---------- Shared: app settings ----------
const settingShape = {
  appearance: { theme: ['system', 'dark', 'light'], textSize: ['small', 'default', 'large'], reduceMotion: 'boolean' },
  preferences: { language: ['en', 'de'], weekStart: ['monday', 'sunday'], defaultScheduleView: ['month', 'week', 'day'] },
  notifications: { push: 'boolean', schedule: 'boolean', messages: 'boolean', requests: 'boolean' },
  security: { faceId: 'boolean', autoLock: ['immediately', '1m', '5m', '15m', 'never'], rememberDevice: 'boolean' },
};
const settingsDto = row => Object.fromEntries(Object.keys(settingShape).map(group => [group, row?.[group] ? Object.fromEntries(Object.keys(settingShape[group]).map(key => [key, row[group][key]])) : {}]));
r.get('/settings', catchAsync(async (req, res) => {
  const row = await MobileAppSettings.findOneAndUpdate({ user_id: req.user._id }, { $setOnInsert: { user_id: req.user._id } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true }).lean();
  send(res, { ...settingsDto(row), updatedAt: row.updatedAt });
}));
r.put('/settings', catchAsync(async (req, res) => {
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'Send settings as an object');
  const $set = {};
  for (const [group, values] of Object.entries(body)) {
    if (!settingShape[group] || !values || typeof values !== 'object' || Array.isArray(values)) throw new AppError(400, `Unknown settings group: ${group}`);
    for (const [key, value] of Object.entries(values)) {
      const rule = settingShape[group][key];
      if (!rule || (rule === 'boolean' ? typeof value !== 'boolean' : !rule.includes(value))) throw new AppError(400, `Invalid value for ${group}.${key}`);
      $set[`${group}.${key}`] = value;
    }
  }
  if (!Object.keys($set).length) throw new AppError(400, 'No settings to update');
  const row = await MobileAppSettings.findOneAndUpdate({ user_id: req.user._id }, { $set }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true, runValidators: true }).lean();
  send(res, { ...settingsDto(row), updatedAt: row.updatedAt });
}));

// ---------- Shared: bug reports ----------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });
const acceptUpload = (req, res, next) => upload.single('attachment')(req, res, error => next(error ? new AppError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, error.code === 'LIMIT_FILE_SIZE' ? 'Attachment must be 20 MB or smaller' : 'Attachment upload failed') : undefined));
function validAttachment(file) {
  const head = file.buffer.subarray(0, 12);
  if (file.mimetype === 'image/png') return head.subarray(0, 8).toString('hex') === '89504e470d0a1a0a';
  if (file.mimetype === 'image/jpeg') return head.subarray(0, 3).toString('hex') === 'ffd8ff';
  if (file.mimetype === 'video/mp4') return head.subarray(4, 8).toString() === 'ftyp';
  return false;
}
const diagnosticKeys = ['appVersion', 'buildNumber', 'platform', 'osVersion', 'device', 'screen', 'locale', 'route', 'network'];
r.post('/bug-reports', acceptUpload, catchAsync(async (req, res) => {
  const category = req.body.category, description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  if (!['app_crash', 'display', 'schedule', 'time', 'inbox', 'login', 'other'].includes(category)) throw new AppError(400, 'Choose a bug category');
  if (description.length < 10 || description.length > 1000) throw new AppError(400, 'Describe the problem in 10–1000 characters');
  let diagnostics = null;
  if (req.body.diagnostics) {
    let raw = req.body.diagnostics;
    if (typeof raw === 'string') { try { raw = JSON.parse(raw); } catch { throw new AppError(400, 'Diagnostics must be JSON'); } }
    if (typeof raw !== 'object' || Array.isArray(raw)) throw new AppError(400, 'Diagnostics must be an object');
    // Keep only known, non-sensitive device fields.
    diagnostics = Object.fromEntries(diagnosticKeys.filter(key => raw[key] !== undefined).map(key => [key, String(raw[key]).slice(0, 120)]));
  }
  const file = req.file;
  if (file && !validAttachment(file)) throw new AppError(400, 'Attach a PNG, JPG or MP4 file');
  const row = await MobileBugReport.create({ user_id: req.user._id, org_id: req.org._id, experience: req.mobile.experience, reference: `BUG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, category, description, diagnostics, ...(file ? { attachment: { name: file.originalname.replace(/[\r\n\\/"<>]/g, '_').slice(0, 160), mime: file.mimetype, bytes: file.size }, attachmentContent: file.buffer } : {}) });
  res.status(201).json({ success: true, data: { id: String(row._id), reference: row.reference, status: row.status, createdAt: row.createdAt } });
}));
r.get('/bug-reports', catchAsync(async (req, res) => {
  const rows = await MobileBugReport.find({ user_id: req.user._id, org_id: req.org._id }).select('reference category description status createdAt attachment').sort({ createdAt: -1 }).limit(50).lean();
  send(res, { reports: rows.map(row => ({ id: String(row._id), reference: row.reference, category: row.category, description: row.description, status: row.status, createdAt: row.createdAt, attachment: row.attachment?.name ? row.attachment : null })) });
}));

// ---------- Shared: help articles and support requests (owners and employees) ----------
const published = { status: 'published', audience: 'organizations' };
const ticketOwner = req => (req.mobile.experience === 'employee' ? { created_by_employee_id: req.user._id } : { $or: [{ assigned_to_owner_id: req.user._id }, { created_by_partner_id: req.user._id }] });
r.get('/help/articles', catchAsync(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 100).trim() : '';
  const rows = await NvArticle.find({ ...published, ...searchFilter(q, ['title', 'summary', 'body', 'tags']) }).select('title summary category updatedAt').sort({ publishedAt: -1 }).limit(100).lean();
  const builtin = businessHelpCatalog.filter(row => !q || `${row.title} ${row.summary} ${row.body}`.toLowerCase().includes(q.toLowerCase())).map(({ body, ...row }) => row);
  send(res, { articles: [...builtin, ...rows].map(row => ({ id: String(row._id), title: row.title, summary: row.summary || '', category: row.category || 'General' })) });
}));
r.get('/help/articles/:key', catchAsync(async (req, res) => {
  const builtin = businessHelpCatalog.find(row => row._id === req.params.key);
  if (builtin) return send(res, { id: builtin._id, title: builtin.title, summary: builtin.summary, category: builtin.category, body: builtin.body });
  assertId(req.params.key);
  const row = await NvArticle.findOne({ _id: req.params.key, ...published }).select('title summary body category').lean();
  if (!row) throw new AppError(404, 'Article not found');
  send(res, { id: String(row._id), title: row.title, summary: row.summary || '', category: row.category || 'General', body: row.body || '' });
}));
r.get('/help/tickets', catchAsync(async (req, res) => {
  const rows = await SupportTicket.find(ticketOwner(req)).select('ticket_id subject type status createdAt updatedAt').sort({ updatedAt: -1 }).limit(30).lean();
  send(res, { tickets: rows.map(row => ({ id: String(row._id), reference: row.ticket_id, subject: row.subject, type: row.type, status: row.status, createdAt: row.createdAt, updatedAt: row.updatedAt })) });
}));
r.get('/help/tickets/:id', catchAsync(async (req, res) => {
  assertId(req.params.id);
  const row = await SupportTicket.findOne({ _id: req.params.id, ...ticketOwner(req) }).populate('replies.sender_id', 'name role').lean();
  if (!row) throw new AppError(404, 'Support request not found');
  send(res, { id: String(row._id), reference: row.ticket_id, subject: row.subject, type: row.type, status: row.status, createdAt: row.createdAt, replies: (row.replies || []).filter(reply => !reply.isInternal).map(reply => ({ id: String(reply._id), message: reply.message, at: reply.createdAt, sender: reply.sender_id?.name || 'Support team', mine: String(reply.sender_id?._id) === String(req.user._id) })) });
}));
r.post('/help/tickets', catchAsync(async (req, res) => {
  const subject = typeof req.body.subject === 'string' ? req.body.subject.trim() : '', description = typeof req.body.description === 'string' ? req.body.description.trim() : '';
  const type = req.body.type || 'other';
  if (!subject || subject.length > 160) throw new AppError(400, 'Subject must be 1–160 characters');
  if (!description || description.length > 5000) throw new AppError(400, 'Message must be 1–5000 characters');
  if (!['technical_issue', 'account_access', 'billing', 'data_reports', 'integration', 'other'].includes(type)) throw new AppError(400, 'Invalid support topic');
  const owned = req.mobile.experience === 'employee' ? { created_by_employee_id: req.user._id } : { assigned_to_owner_id: req.user._id, created_by_partner_id: req.user._id };
  const row = await SupportTicket.create({ ticket_id: `SUP-${crypto.randomUUID().slice(0, 10).toUpperCase()}`, subject, type, priority: 'medium', ...owned, replies: [{ sender_id: req.user._id, message: description }] });
  res.status(201).json({ success: true, data: { id: String(row._id), reference: row.ticket_id, status: row.status } });
}));
r.post('/help/tickets/:id/reply', catchAsync(async (req, res) => {
  assertId(req.params.id);
  const message = typeof req.body.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 5000) throw new AppError(400, 'Reply must be 1–5000 characters');
  const saved = await SupportTicket.updateOne({ _id: req.params.id, ...ticketOwner(req), status: { $nin: ['closed', 'resolved'] } }, { $push: { replies: { sender_id: req.user._id, message } } });
  if (!saved.matchedCount) throw new AppError(409, 'This request is closed or unavailable');
  send(res, { saved: true });
}));

// ---------- Employee: own requests (schedule change / break / other) ----------
r.get('/my-requests', catchAsync(async (req, res) => {
  const [requests, leaves, corrections] = await Promise.all([
    Request.find({ employees_id: req.user._id, owner_id: req.org.owner_id }).sort({ createdAt: -1 }).limit(50).lean(),
    Leave.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(50).lean(),
    CustomerTimeCorrection.find({ org_id: req.org._id, user_id: req.user._id }).sort({ createdAt: -1 }).limit(50).lean(),
  ]);
  const items = [
    ...requests.map(row => ({ id: String(row._id), source: 'employee', type: row.type, title: row.type.replaceAll('_', ' '), reason: row.reason || '', from: row.dateRange?.from || null, to: row.dateRange?.to || null, durationMinutes: row.durationMinutes ?? null, status: row.status, note: row.adminNote || '', createdAt: row.createdAt })),
    ...leaves.map(row => ({ id: String(row._id), source: 'leave', type: 'leave', title: row.leaveType, reason: row.reason || '', from: row.startDate, to: row.endDate, days: row.totalDays, status: row.status.toLowerCase(), note: row.reviewNote || '', createdAt: row.createdAt })),
    ...corrections.map(row => ({ id: String(row._id), source: 'correction', type: 'time_correction', title: 'Time correction', reason: row.reason || '', from: row.proposed?.start || null, to: row.proposed?.end || null, status: row.status, note: row.decisionReason || '', createdAt: row.createdAt })),
  ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  send(res, { items });
}));
r.post('/my-requests', catchAsync(async (req, res) => {
  if (req.mobile.experience !== 'employee') throw new AppError(403, 'Employee requests are created by team members');
  const { type, from, to, durationMinutes } = req.body || {};
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  if (!['break_adjustment', 'schedule_change', 'other'].includes(type)) throw new AppError(400, 'Choose a request type');
  if (reason.length < 3 || reason.length > 1000) throw new AppError(400, 'Add a reason of 3–1000 characters');
  const start = from ? new Date(from) : null, end = to ? new Date(to) : start;
  if ((start && Number.isNaN(start.getTime())) || (end && Number.isNaN(end.getTime())) || (start && end && end < start)) throw new AppError(400, 'Choose a valid date range');
  const minutes = durationMinutes === undefined || durationMinutes === null || durationMinutes === '' ? null : Number(durationMinutes);
  if (minutes !== null && (!Number.isInteger(minutes) || minutes < 5 || minutes > 600)) throw new AppError(400, 'Duration must be 5–600 minutes');
  const row = await Request.create({ request_id: `REQ-${crypto.randomUUID().slice(0, 8).toUpperCase()}`, employees_id: req.user._id, owner_id: req.org.owner_id, type, reason, dateRange: { from: start, to: end }, durationMinutes: minutes });
  await Notification.create({ recipient: req.org.owner_id, sender: req.user._id, type: 'system', title: 'New request', body: `${req.user.name} sent a ${type.replaceAll('_', ' ')} request.` }).catch(() => null);
  res.status(201).json({ success: true, data: { id: String(row._id), status: row.status } });
}));

// ---------- Owner projections ----------
const owner = express.Router();
owner.use((req, _res, next) => next(req.mobile.experience === 'owner' ? undefined : new AppError(403, 'Owner access required')));

async function ownerScope(req) {
  const sources = [{ org_id: req.org._id }];
  if (await NvOrganization.countDocuments({ owner_id: req.org.owner_id }) === 1) sources.push({ org_id: null, createdBy: req.org.owner_id });
  return { $or: sources };
}
async function appointmentsBetween(req, from, to) {
  const bounds = { $gte: new Date(`${shiftDay(from, -1)}T00:00:00Z`), $lt: new Date(`${shiftDay(to, 2)}T00:00:00Z`) };
  const timezone = validTimezone(req.user.timezone);
  const rows = await Appointment.find({ $and: [await ownerScope(req), { $or: [{ startsAt: bounds }, { startsAt: null, appointmentDate: bounds }] }] })
    .select('appointmentDate startTime endTime startsAt endsAt service serviceSnapshot status employee customer client title createdAt').populate('employee', 'name').populate('customer', 'name').populate('client', 'name').limit(5001).lean();
  if (rows.length > 5000) throw new AppError(413, 'Too many appointments for this period');
  return rows.filter(row => { const day = appointmentDay(row, timezone); return day >= from && day <= to; });
}
const billable = row => !['cancelled', 'no_show'].includes(row.status);
const today = req => dateKey(new Date(), validTimezone(req.user.timezone));
async function staffFor(req) { return Employee.find({ owner_id: req.org.owner_id }).populate('userId', 'name').lean(); }
async function seenState(req) { return MobileFeedState.findOne({ user_id: req.user._id, org_id: req.org._id }).lean(); }
async function markSeen(req, field) { await MobileFeedState.updateOne({ user_id: req.user._id, org_id: req.org._id }, { $set: { [field]: new Date() } }, { upsert: true }); }

owner.get('/attention', catchAsync(async (req, res) => {
  const timezone = validTimezone(req.user.timezone), day = today(req), ownerId = req.org.owner_id;
  const staff = await staffFor(req), staffIds = staff.map(e => e.userId?._id).filter(Boolean);
  const since = new Date(Date.now() - 2 * DAY);
  const [requests, leaves, businessRequests, corrections, overdue, todayRows, live, notes, state] = await Promise.all([
    Request.find({ owner_id: ownerId, status: 'pending' }).populate('employees_id', 'name').sort({ createdAt: -1 }).limit(20).lean(),
    Leave.find({ user: { $in: staffIds }, status: 'Pending' }).populate('user', 'name').sort({ createdAt: -1 }).limit(20).lean(),
    NvBusinessRequest.find({ org_id: req.org._id, status: 'pending' }).sort({ createdAt: -1 }).limit(20).lean(),
    CustomerTimeCorrection.find({ org_id: req.org._id, status: 'pending' }).populate('user_id', 'name').sort({ createdAt: -1 }).limit(20).lean(),
    NvBusinessTask.find({ org_id: req.org._id, status: { $nin: ['completed', 'cancelled'] }, dueAt: { $lt: new Date() } }).populate('assignee_id', 'name').sort({ dueAt: 1 }).limit(20).lean(),
    appointmentsBetween(req, day, day),
    NvLiveEvent.find({ org_id: req.org._id, status: { $in: ['review', 'handoff', 'failed'] }, at: { $gte: since } }).sort({ at: -1 }).limit(20).lean(),
    Notification.find({ recipient: req.user._id, isRead: false, type: 'system' }).sort({ createdAt: -1 }).limit(10).lean(),
    seenState(req),
  ]);
  const items = [
    ...requests.map(row => ({ id: `request:${row._id}`, kind: 'request', tone: 'warning', title: `${row.type.replaceAll('_', ' ')} request`, body: `${row.employees_id?.name || 'Employee'}: ${row.reason || 'Needs a decision'}`, at: row.createdAt, link: { type: 'request', source: 'employee', id: String(row._id) } })),
    ...leaves.map(row => ({ id: `leave:${row._id}`, kind: 'request', tone: 'warning', title: 'Leave request', body: `${row.user?.name || 'Employee'} · ${row.leaveType}, ${row.totalDays} day${row.totalDays === 1 ? '' : 's'}`, at: row.createdAt, link: { type: 'request', source: 'leave', id: String(row._id) } })),
    ...businessRequests.map(row => ({ id: `business:${row._id}`, kind: row.requestedBy ? 'request' : 'kora', tone: row.requestedBy ? 'warning' : 'info', title: row.requestedBy ? row.title : 'Kora suggestion', body: row.requestedBy ? row.proposal?.reason || '' : row.title, at: row.createdAt, link: { type: 'request', source: 'business', id: String(row._id) } })),
    ...corrections.map(row => ({ id: `correction:${row._id}`, kind: 'request', tone: 'warning', title: 'Time correction', body: `${row.user_id?.name || 'Employee'}: ${row.reason || 'Correction requested'}`, at: row.createdAt, link: { type: 'timeCorrection', id: String(row._id) } })),
    ...overdue.map(row => ({ id: `task:${row._id}`, kind: 'task', tone: 'danger', title: 'Overdue task', body: `${row.title}${row.assignee_id?.name ? ` · ${row.assignee_id.name}` : ''}`, at: row.dueAt, link: { type: 'task', id: String(row._id) } })),
    ...todayRows.filter(row => row.status === 'no_show').map(row => ({ id: `noshow:${row._id}`, kind: 'booking', tone: 'danger', title: 'No-show', body: `${row.customer?.name || row.client?.name || 'Customer'} · ${row.serviceSnapshot?.name || row.service || 'Appointment'} at ${row.startsAt ? clock(row.startsAt, timezone) : row.startTime}`, at: row.startsAt || row.appointmentDate, link: { type: 'appointment', id: String(row._id) } })),
    ...live.map(row => ({ id: `live:${row._id}`, kind: row.status === 'handoff' ? 'handoff' : 'live', tone: row.status === 'failed' ? 'danger' : 'info', title: row.status === 'handoff' ? 'Handoff needed' : row.status === 'failed' ? 'Action failed' : 'Review needed', body: row.text, at: row.at, link: { type: 'live', id: String(row._id) } })),
    ...notes.map(row => ({ id: `notification:${row._id}`, kind: 'alert', tone: 'info', title: row.title, body: row.body || '', at: row.createdAt, link: { type: 'notification', id: String(row._id) } })),
  ].map(item => ({ ...item, unread: !state?.attentionSeenAt || new Date(item.at) > state.attentionSeenAt })).sort((a, b) => new Date(b.at) - new Date(a.at));
  send(res, { items, openCount: items.length, unreadCount: items.filter(item => item.unread).length, seenAt: state?.attentionSeenAt || null, generatedAt: new Date() });
}));
owner.post('/attention/read', catchAsync(async (req, res) => { await markSeen(req, 'attentionSeenAt'); send(res, { read: true }); }));

owner.get('/revenue', catchAsync(async (req, res) => {
  const timezone = validTimezone(req.user.timezone), day = req.query.date || today(req);
  if (!validDay(day)) throw new AppError(400, 'Choose a valid date');
  const history = await appointmentsBetween(req, shiftDay(day, -28), day);
  const rows = history.filter(row => appointmentDay(row, timezone) === day).sort((a, b) => new Date(a.startsAt || a.appointmentDate) - new Date(b.startsAt || b.appointmentDate));
  const counted = rows.filter(billable);
  const paidRows = counted.filter(row => row.status === 'completed'), openRows = counted.filter(row => row.status !== 'completed');
  const gross = counted.reduce((sum, row) => sum + priceOf(row), 0);
  const sameWeekday = [7, 14, 21, 28].map(offset => history.filter(row => billable(row) && appointmentDay(row, timezone) === shiftDay(day, -offset)).reduce((sum, row) => sum + priceOf(row), 0)).filter(value => value > 0);
  const target = sameWeekday.length ? sameWeekday.reduce((a, b) => a + b, 0) / sameWeekday.length : null;
  const byService = new Map();
  for (const row of counted) { const name = row.serviceSnapshot?.name || row.service || 'Appointment'; const entry = byService.get(name) || { name, revenue: 0, count: 0 }; entry.revenue += priceOf(row); entry.count++; byService.set(name, entry); }
  const top = [...byService.values()].sort((a, b) => b.revenue - a.revenue)[0] || null;
  const dayStart = new Date(`${shiftDay(day, -1)}T00:00:00Z`), dayEnd = new Date(`${shiftDay(day, 2)}T00:00:00Z`);
  const refunds = await NvBusinessPayment.find({ org_id: req.org._id, status: { $in: ['refunded', 'refund_pending'] }, updatedAt: { $gte: dayStart, $lt: dayEnd } }).select('amount updatedAt').lean().catch(() => []);
  const refundRows = refunds.filter(row => dateKey(row.updatedAt, timezone) === day);
  const lastWeek = history.filter(row => billable(row) && appointmentDay(row, timezone) === shiftDay(day, -7)).reduce((sum, row) => sum + priceOf(row), 0);
  const insight = !counted.length ? 'No billable appointments on this day yet.'
    : top ? `${top.name} brings the most revenue today (${top.count}×, €${money(top.revenue)}).${openRows.length ? ` €${money(openRows.reduce((s, row) => s + priceOf(row), 0))} is still open from ${openRows.length} upcoming appointment${openRows.length === 1 ? '' : 's'}.` : ''}` : '';
  send(res, {
    date: day, timezone, currency: 'EUR', basis: 'appointments',
    gross: money(gross), paid: money(paidRows.reduce((sum, row) => sum + priceOf(row), 0)), open: money(openRows.reduce((sum, row) => sum + priceOf(row), 0)), openCount: openRows.length,
    avgTicket: counted.length ? money(gross / counted.length) : 0, appointments: counted.length, change: changePercent(gross, lastWeek),
    target: target === null ? null : money(target), targetPercent: target ? Math.round(gross / target * 100) : null,
    topService: top ? { ...top, revenue: money(top.revenue) } : null,
    refunds: { count: refundRows.length, amount: money(refundRows.reduce((sum, row) => sum + (Number(row.amount) || 0), 0)) },
    timeline: rows.map(row => ({ id: String(row._id), time: row.startsAt ? clock(row.startsAt, timezone) : row.startTime, service: row.serviceSnapshot?.name || row.service || 'Appointment', customer: row.customer?.name || row.client?.name || null, employee: row.employee?.name || null, amount: money(priceOf(row)), status: row.status })),
    insight,
  });
}));

owner.get('/reports', catchAsync(async (req, res) => {
  const timezone = validTimezone(req.user.timezone), days = Number(req.query.days || 7);
  if (![7, 30].includes(days)) throw new AppError(400, 'Choose a 7 or 30 day period');
  const end = req.query.end || today(req);
  if (!validDay(end)) throw new AppError(400, 'Choose a valid end date');
  const start = shiftDay(end, -(days - 1)), previousStart = shiftDay(start, -days);
  const [all, staff] = await Promise.all([appointmentsBetween(req, previousStart, end), staffFor(req)]);
  const current = all.filter(row => appointmentDay(row, timezone) >= start), previous = all.filter(row => appointmentDay(row, timezone) < start);
  const revenue = list => list.filter(billable).reduce((sum, row) => sum + priceOf(row), 0);
  const bookings = list => list.filter(row => row.status !== 'cancelled').length;
  const occupancy = (list, from) => { const values = Array.from({ length: days }, (_, i) => occupancyForDay(list, staff, shiftDay(from, i), timezone).percent).filter(v => v !== null); return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null; };
  const customersNow = [...new Set(current.filter(billable).map(row => String(row.customer?._id || row.client?._id || '')).filter(Boolean))];
  const returningIds = customersNow.length ? await Appointment.distinct('customer', { $and: [await ownerScope(req), { customer: { $in: customersNow }, status: 'completed' }, { $or: [{ startsAt: { $lt: new Date(`${start}T00:00:00Z`) } }, { startsAt: null, appointmentDate: { $lt: new Date(`${start}T00:00:00Z`) } }] }] }) : [];
  const daily = Array.from({ length: days }, (_, i) => { const date = shiftDay(start, i), list = current.filter(row => appointmentDay(row, timezone) === date); return { date, revenue: money(revenue(list)), bookings: bookings(list) }; });
  const staffMap = new Map();
  for (const row of current.filter(billable)) { const key = String(row.employee?._id || ''); if (!key) continue; const entry = staffMap.get(key) || { id: key, name: row.employee?.name || 'Team member', revenue: 0, bookings: 0 }; entry.revenue += priceOf(row); entry.bookings++; staffMap.set(key, entry); }
  const topStaff = [...staffMap.values()].sort((a, b) => b.revenue - a.revenue).slice(0, 5).map(entry => ({ ...entry, revenue: money(entry.revenue) }));
  const now = revenue(current), before = revenue(previous), occNow = occupancy(current, start), occBefore = occupancy(previous, previousStart);
  const best = daily.reduce((a, b) => (b.revenue > a.revenue ? b : a), daily[0]);
  const growth = changePercent(now, before);
  const insight = !current.length ? 'No appointments in this period yet.'
    : `${growth === null ? 'Revenue' : growth >= 0 ? `Revenue is up ${growth}%` : `Revenue is down ${Math.abs(growth)}%`} versus the previous ${days} days. ${best?.revenue ? `Best day: ${new Date(`${best.date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })} (€${best.revenue}).` : ''}${topStaff[0] ? ` ${topStaff[0].name} leads with €${topStaff[0].revenue}.` : ''}`.trim();
  send(res, {
    period: { start, end, days, timezone, location: req.mobile.locations.length === 1 ? req.mobile.locations[0].name : 'All locations' }, currency: 'EUR',
    revenue: money(now), revenueChange: growth, bookings: bookings(current), bookingsChange: changePercent(bookings(current), bookings(previous)),
    occupancy: occNow, occupancyChange: occNow !== null && occBefore !== null ? occNow - occBefore : null,
    returningPercent: customersNow.length ? Math.round(returningIds.length / customersNow.length * 100) : null,
    daily, topStaff, growth, insight,
  });
}));

owner.get('/activity', catchAsync(async (req, res) => {
  const timezone = validTimezone(req.user.timezone), since = new Date(Date.now() - 7 * DAY);
  const staffIds = (await staffFor(req)).map(e => e.userId?._id).filter(Boolean);
  const [booked, cancelled, requests, leaves, tasks, live, logged, state] = await Promise.all([
    Appointment.find({ $and: [await ownerScope(req), { createdAt: { $gte: since } }] }).populate('customer', 'name').populate('employee', 'name').sort({ createdAt: -1 }).limit(40).select('createdAt startsAt startTime appointmentDate serviceSnapshot.name service customer employee').lean(),
    Appointment.find({ $and: [await ownerScope(req), { cancelledAt: { $gte: since } }] }).populate('customer', 'name').sort({ cancelledAt: -1 }).limit(20).select('cancelledAt serviceSnapshot.name service customer').lean(),
    Request.find({ owner_id: req.org.owner_id, updatedAt: { $gte: since } }).populate('employees_id', 'name').sort({ updatedAt: -1 }).limit(20).lean(),
    Leave.find({ user: { $in: staffIds }, updatedAt: { $gte: since } }).populate('user', 'name').sort({ updatedAt: -1 }).limit(20).lean(),
    NvBusinessTask.find({ org_id: req.org._id, 'history.at': { $gte: since } }).populate('history.actor_id', 'name').select('title history').limit(40).lean(),
    NvLiveEvent.find({ org_id: req.org._id, at: { $gte: since } }).sort({ at: -1 }).limit(30).lean(),
    Activity.find({ user_id: req.org.owner_id, timestamp: { $gte: since } }).sort({ timestamp: -1 }).limit(30).select('action description type timestamp').lean(),
    seenState(req),
  ]);
  const when = row => row.startsAt ? `${dateKey(row.startsAt, timezone)} ${clock(row.startsAt, timezone)}` : `${new Date(row.appointmentDate).toISOString().slice(0, 10)} ${row.startTime}`;
  const items = [
    ...booked.map(row => ({ id: `booking:${row._id}`, kind: 'booking', title: 'New booking', body: `${row.customer?.name || 'Customer'} · ${row.serviceSnapshot?.name || row.service || 'Appointment'} · ${when(row)}${row.employee?.name ? ` with ${row.employee.name}` : ''}`, at: row.createdAt })),
    ...cancelled.map(row => ({ id: `cancel:${row._id}`, kind: 'cancellation', title: 'Booking cancelled', body: `${row.customer?.name || 'Customer'} · ${row.serviceSnapshot?.name || row.service || 'Appointment'}`, at: row.cancelledAt })),
    ...requests.map(row => ({ id: `request:${row._id}:${row.status}`, kind: 'request', title: row.status === 'pending' ? 'Request submitted' : `Request ${row.status}`, body: `${row.employees_id?.name || 'Employee'} · ${row.type.replaceAll('_', ' ')}`, at: row.updatedAt })),
    ...leaves.map(row => ({ id: `leave:${row._id}:${row.status}`, kind: 'request', title: row.status === 'Pending' ? 'Leave requested' : `Leave ${row.status.toLowerCase()}`, body: `${row.user?.name || 'Employee'} · ${row.totalDays} day${row.totalDays === 1 ? '' : 's'}`, at: row.updatedAt })),
    ...tasks.flatMap(task => task.history.filter(h => h.at >= since && h.status).map((h, i) => ({ id: `task:${task._id}:${i}`, kind: 'task', title: h.status === 'completed' ? 'Task completed' : h.status === 'open' && i === 0 ? 'Task created' : `Task ${h.status.replaceAll('_', ' ')}`, body: `${task.title}${h.actor_id?.name ? ` · ${h.actor_id.name}` : ''}`, at: h.at }))),
    ...live.map(row => ({ id: `live:${row._id}`, kind: row.channel === 'whatsapp' ? 'whatsapp' : row.kind === 'ai' ? 'kora' : 'live', title: row.channel === 'whatsapp' ? 'WhatsApp' : row.kind === 'ai' ? 'Kora action' : 'Live update', body: row.text, at: row.at })),
    ...logged.map(row => ({ id: `activity:${row._id}`, kind: row.type || 'system', title: row.action, body: row.description || '', at: row.timestamp })),
  ].filter(item => item.at).map(item => ({ ...item, unread: !state?.activitySeenAt || new Date(item.at) > state.activitySeenAt })).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 80);
  const todayKey = today(req);
  send(res, { items, todayCount: items.filter(item => dateKey(item.at, timezone) === todayKey).length, unreadCount: items.filter(item => item.unread).length, generatedAt: new Date() });
}));
owner.post('/activity/read', catchAsync(async (req, res) => { await markSeen(req, 'activitySeenAt'); send(res, { read: true }); }));

r.use('/owner', owner);
export default r;
