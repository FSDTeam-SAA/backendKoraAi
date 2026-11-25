import express from 'express';
import mongoose from 'mongoose';
import Attendance from '../model/attendance.model.js';
import User from '../model/user.model.js';
import { CustomerTimeCorrection, CustomerTimeLock } from '../model/customerTime.model.js';
import { attendanceScope, attendanceDto, attendanceRevision, attendanceSessions, updateAttendanceTotals, timeSnapshot, captureCustomerTime, timeHash, validTimeId } from '../utils/customerTime.js';
import { validDay, dateKey, shiftDay, validTimezone } from '../utils/businessOverview.js';
import { assertId } from '../utils/novyaHelpers.js';
import AppError from '../errors/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { createNotifications } from '../utils/notification.service.js';

const r = express.Router();
const send = (res, data) => res.json({ success: true, data });
const employee = req => { if (req.mobile.experience !== 'employee' || req.user.role !== 'employee') throw new AppError(403, 'Personal employee Time access required'); };
const owner = req => String(req.org.owner_id) === String(req.user._id);
const strict = (body, keys) => { if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(k => !keys.includes(k))) throw new AppError(400, 'Unsupported time fields'); };
const revision = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const reason = value => typeof value === 'string' && value.trim().length >= 3 && value.length <= 500;
function page(req) { const value = Number(req.query.page || 1); if (!Number.isInteger(value) || value < 1 || value > 10000) throw new AppError(400, 'Invalid page'); return value; }
const correctionDto = row => ({ id: String(row._id), attendanceId: String(row.attendance_id), userId: String(row.user_id), reason: row.reason, original: row.original, proposed: row.proposed, sessionIndex: row.sessionIndex, status: row.status, createdAt: row.createdAt, decisionAt: row.decisionAt || null, decisionReason: row.decisionReason || null });
async function ownEntry(req, id, session) {
  assertId(id);
  const row = await Attendance.findOne({ ...(await attendanceScope(req.org._id, [req.user._id])), _id: id }).session(session || null);
  if (!row) throw new AppError(404, 'Own time entry not found');
  return row;
}
function proposal(row, body) {
  const start = new Date(body.start), end = new Date(body.end), sessions = attendanceSessions(row), index = body.sessionIndex;
  if (row.isActiveSession || !Number.isInteger(index) || !sessions[index]?.end) throw new AppError(409, 'Only a completed shift can be corrected');
  if (typeof body.start !== 'string' || typeof body.end !== 'string' || !Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start || end > Date.now() || end - start > 48 * 3600000 || !Number.isInteger(body.breakMinutes) || body.breakMinutes < 0 || body.breakMinutes * 60000 > end - start || dateKey(start, row.timezone || 'UTC') !== row.date) throw new AppError(400, 'Choose valid shift times on the original workday and break minutes');
  if ((index > 0 && start < sessions[index - 1].end) || (index < sessions.length - 1 && end > sessions[index + 1].start)) throw new AppError(409, 'Corrected shift overlaps another shift');
  return { start, end, breakMinutes: body.breakMinutes };
}
r.get('/', catchAsync(async (req, res) => { employee(req); send(res, await timeSnapshot(req.user._id, req.org._id)); }));
r.patch('/events', catchAsync(async (req, res) => { employee(req); send(res, await captureCustomerTime({ userId: req.user._id, orgId: req.org._id, body: req.body })); }));
r.get('/entries', catchAsync(async (req, res) => {
  employee(req); const businessOwner = await User.findById(req.org.owner_id).select('timezone').lean(), today = dateKey(new Date(), validTimezone(businessOwner?.timezone)), from = req.query.from || shiftDay(today, -30), to = req.query.to || today, currentPage = page(req);
  if (!validDay(from) || !validDay(to) || to < from || Date.parse(to) - Date.parse(from) > 61 * 86400000) throw new AppError(400, 'Choose a range of up to 62 days');
  const scope = { ...(await attendanceScope(req.org._id, [req.user._id])), date: { $gte: from, $lte: to } };
  const [rows, total] = await Promise.all([Attendance.find(scope).sort({ date: -1, _id: -1 }).skip((currentPage - 1) * 25).limit(25), Attendance.countDocuments(scope)]);
  send(res, { entries: rows.map(row => attendanceDto(row)), page: currentPage, pages: Math.ceil(total / 25), total, from, to });
}));
r.get('/entries/:id', catchAsync(async (req, res) => { employee(req); send(res, attendanceDto(await ownEntry(req, req.params.id))); }));
r.get('/corrections', catchAsync(async (req, res) => {
  if (!owner(req)) employee(req);
  const status = req.query.status || 'pending', currentPage = page(req);
  if (!['pending', 'approved', 'rejected', 'all'].includes(status)) throw new AppError(400, 'Invalid correction filter');
  const scope = { org_id: req.org._id, ...(!owner(req) ? { user_id: req.user._id } : {}), ...(status !== 'all' ? { status } : {}) };
  const [rows, total] = await Promise.all([CustomerTimeCorrection.find(scope).sort({ createdAt: -1, _id: -1 }).skip((currentPage - 1) * 25).limit(25).lean(), CustomerTimeCorrection.countDocuments(scope)]);
  const names = owner(req) ? await User.find({ _id: { $in: rows.map(row => row.user_id) } }).select('name').lean() : [];
  send(res, { corrections: rows.map(row => ({ ...correctionDto(row), ...(owner(req) ? { employeeName: names.find(user => String(user._id) === String(row.user_id))?.name || 'Employee' } : {}) })), page: currentPage, pages: Math.ceil(total / 25), total, canReview: owner(req) });
}));
r.patch('/corrections', catchAsync(async (req, res) => {
  employee(req); const b = req.body;
  strict(b, ['attendanceId', 'operationId', 'baseRevision', 'sessionIndex', 'start', 'end', 'breakMinutes', 'reason']);
  if (!validTimeId(b.operationId) || !revision(b.baseRevision) || !reason(b.reason)) throw new AppError(400, 'Entry revision, operation ID and correction reason required');
  const row = await ownEntry(req, b.attendanceId), fingerprint = timeHash([b.attendanceId, b.baseRevision, b.sessionIndex, b.start, b.end, b.breakMinutes, b.reason.trim()]);
  await Promise.all([CustomerTimeCorrection.init(), CustomerTimeLock.init()]);
  const scope = { org_id: req.org._id, user_id: req.user._id, operationId: b.operationId };
  const existing = await CustomerTimeCorrection.findOne(scope);
  if (existing) { if (existing.fingerprint !== fingerprint) throw new AppError(409, 'Operation already used for a different correction'); return send(res, { correction: correctionDto(existing), replayed: true }); }
  if (attendanceRevision(row) !== b.baseRevision) throw new AppError(409, 'Time entry changed. Reload it before requesting a correction');
  const proposed = proposal(row, b), original = attendanceDto(row).sessions[b.sessionIndex];
  try {
    const correction = await CustomerTimeCorrection.create({ ...scope, attendance_id: row._id, fingerprint, reason: b.reason.trim(), baseRevision: b.baseRevision, sessionIndex: b.sessionIndex, original: { ...original, date: row.date, timezone: row.timezone || 'UTC' }, proposed });
    send(res, { correction: correctionDto(correction), replayed: false });
  } catch (e) {
    if (e.code !== 11000) throw e;
    const correction = await CustomerTimeCorrection.findOne(scope);
    if (!correction || correction.fingerprint !== fingerprint) throw new AppError(409, 'Correction operation conflicts');
    send(res, { correction: correctionDto(correction), replayed: true });
  }
}));
r.patch('/corrections/:id/decision', catchAsync(async (req, res) => {
  if (!owner(req)) throw new AppError(403, 'Organization owner review required');
  assertId(req.params.id); const b = req.body;
  strict(b, ['decision', 'reason', 'operationId']);
  if (!['approve', 'reject'].includes(b.decision) || !validTimeId(b.operationId) || !reason(b.reason)) throw new AppError(400, 'Choose a decision, unique operation ID and review reason');
  const fingerprint = timeHash([req.params.id, b.decision, b.reason.trim()]); let replayed = false;
  await Promise.all([CustomerTimeCorrection.init(), CustomerTimeLock.init()]);
  try { await mongoose.connection.transaction(async session => {
    const request = await CustomerTimeCorrection.findOne({ org_id: req.org._id, _id: req.params.id }).session(session);
    if (!request) throw new AppError(404, 'Correction not found');
    if (String(request.user_id) === String(req.user._id)) throw new AppError(403, 'You cannot review your own correction');
    if (request.decisionOperationId === b.operationId && String(request.decisionActor) === String(req.user._id)) { if (request.decisionFingerprint !== fingerprint) throw new AppError(409, 'Decision operation already used'); replayed = true; return; }
    if (request.status !== 'pending') throw new AppError(409, 'This correction has already been reviewed');
    if (b.decision === 'approve') {
      // Serialize with capture events, including shifts on other days and devices.
      await CustomerTimeLock.findOneAndUpdate({ user_id: request.user_id }, { $inc: { revision: 1 }, $set: { lastOperationId: null } }, { session, upsert: true });
      const row = await Attendance.findOne({ ...(await attendanceScope(req.org._id, [request.user_id])), _id: request.attendance_id }).session(session);
      if (!row || attendanceRevision(row) !== request.baseRevision) throw new AppError(409, 'Original time entry changed. Reject this request and ask for a new correction');
      const p = proposal(row, { sessionIndex: request.sessionIndex, start: request.proposed.start.toISOString(), end: request.proposed.end.toISOString(), breakMinutes: request.proposed.breakMinutes });
      // Corrections must not overlap another workday, including an overnight shift.
      const others = await Attendance.find({ userId: request.user_id, _id: { $ne: row._id }, checkInTime: { $lt: p.end }, $or: [{ checkOutTime: { $gt: p.start } }, { isActiveSession: true }] }).session(session);
      if (others.some(other => attendanceSessions(other).some(s => p.start < (s.end || new Date()) && p.end > s.start))) throw new AppError(409, 'Corrected shift overlaps another workday');
      row.sessions = attendanceSessions(row); row.sessions[request.sessionIndex] = { start: p.start, end: p.end, breakMilliseconds: p.breakMinutes * 60000 };
      updateAttendanceTotals(row); row.timezone ||= 'UTC'; row.org_id = req.org._id; await row.save({ session });
      await CustomerTimeLock.updateOne({ user_id: request.user_id }, { $max: { lastOccurredAt: p.end } }, { session });
    }
    request.status = b.decision === 'approve' ? 'approved' : 'rejected'; request.decisionAt = new Date(); request.decisionActor = req.user._id; request.decisionReason = b.reason.trim(); request.decisionOperationId = b.operationId; request.decisionFingerprint = fingerprint; await request.save({ session });
  }); } catch (e) { if (e.code === 11000) throw new AppError(409, 'Decision operation already used'); throw e; }
  const decided = await CustomerTimeCorrection.findById(req.params.id);
  if (!replayed) await createNotifications({ recipient: decided.user_id, sender: req.user._id, type: 'system', title: `Time correction ${decided.status}`, body: decided.decisionReason || '', link: '/time', metadata: { source: 'correction', correctionId: String(decided._id), status: decided.status } }).catch(() => {});
  send(res, { correction: correctionDto(decided), replayed });
}));
export default r;
