import crypto from 'node:crypto';
import mongoose from 'mongoose';
import Attendance from '../model/attendance.model.js';
import Employee from '../model/employee.model.js';
import User from '../model/user.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { CustomerTimeLock, CustomerTimeOperation } from '../model/customerTime.model.js';
import AppError from '../errors/AppError.js';
import { dateKey, validTimezone } from './businessOverview.js';

export const timeHash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
export const validTimeId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,100}$/.test(value);
export function attendanceSessions(row) {
  if (row.sessions?.length) return row.sessions.map(s => ({ start: new Date(s.start), end: s.end ? new Date(s.end) : null, breakMilliseconds: s.breakMilliseconds || 0, breakStart: s.breakStart ? new Date(s.breakStart) : null }));
  return row.checkInTime ? [{ start: new Date(row.checkInTime), end: row.isActiveSession ? null : row.checkOutTime ? new Date(row.checkOutTime) : null, breakMilliseconds: (row.totalBreakMinutes || 0) * 60000, breakStart: row.isOnBreak && row.breakStartTime ? new Date(row.breakStartTime) : null }] : [];
}
export function attendanceRevision(row) {
  return timeHash([String(row._id), row.__v, row.updatedAt, row.org_id, row.date, row.checkInTime, row.checkOutTime, row.isActiveSession, row.isOnBreak, row.breakStartTime, row.totalBreakMinutes, row.totalWorkedMinutes, attendanceSessions(row)]);
}
export function attendanceDto(row, now = new Date()) {
  const sessions = attendanceSessions(row), timezone = validTimezone(row.timezone);
  const last = sessions.at(-1);
  const unavailable = !sessions.length || sessions.some(s => !Number.isFinite(+s.start) || s.end && (!Number.isFinite(+s.end) || s.end < s.start) || s.breakStart && (!Number.isFinite(+s.breakStart) || s.breakStart < s.start)) || (!!row.isActiveSession !== !last?.end) || (!!row.isOnBreak !== !!last?.breakStart);
  if (unavailable) return { id: String(row._id), date: row.date, timezone, revision: attendanceRevision(row), state: 'unavailable', timeUnavailable: true, workedMinutes: row.totalWorkedMinutes || 0, breakMinutes: row.totalBreakMinutes || 0, sessions: [] };
  let work = 0, breaks = 0;
  const display = at => at ? new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at) : null;
  for (const session of sessions) { const end = session.end || now; const rest = session.breakMilliseconds + (session.breakStart ? Math.max(0, end - session.breakStart) : 0); breaks += rest; work += Math.max(0, end - session.start - rest); }
  return { id: String(row._id), date: row.date, timezone, revision: attendanceRevision(row), state: row.isActiveSession ? row.isOnBreak ? 'break' : 'working' : 'off', workedMinutes: Math.floor(work / 60000), breakMinutes: Math.floor(breaks / 60000), sessions: sessions.map(s => ({ start: s.start.toISOString(), end: s.end?.toISOString() || null, startLabel: display(s.start), endLabel: display(s.end), completedBreakMilliseconds: s.breakMilliseconds, breakStartedAt: s.breakStart?.toISOString() || null, breakMinutes: Math.floor((s.breakMilliseconds + (s.breakStart ? Math.max(0, (s.end || now) - s.breakStart) : 0)) / 60000) })) };
}
export function updateAttendanceTotals(row) {
  const sessions = attendanceSessions(row), last = sessions.at(-1);
  row.sessions = sessions;
  row.checkInTime = sessions[0]?.start || null;
  row.checkOutTime = last?.end || null;
  row.isActiveSession = !!last && !last.end;
  row.isOnBreak = !!last?.breakStart;
  row.breakStartTime = last?.breakStart || null;
  const total = attendanceDto(row);
  row.totalWorkedMinutes = total.workedMinutes; row.totalBreakMinutes = total.breakMinutes;
}

export async function attendanceScope(orgId, userIds) {
  const org = await NvOrganization.findById(orgId).select('owner_id').lean();
  if (!org) throw new AppError(403, 'Organization unavailable');
  const employees = await Employee.find({ userId: { $in: userIds } }).select('userId owner_id').lean();
  const singleOrg = await NvOrganization.countDocuments({ owner_id: org.owner_id }) === 1;
  const legacy = singleOrg ? userIds.filter(userId => {
    const owners = new Set(employees.filter(e => String(e.userId) === String(userId)).map(e => String(e.owner_id)));
    return owners.size === 1 && owners.has(String(org.owner_id));
  }) : [];
  return { userId: { $in: userIds }, $or: [{ org_id: orgId }, { org_id: null, userId: { $in: legacy } }] };
}

async function currentTime(userId, orgId, session) {
  const scope = await attendanceScope(orgId, [userId]);
  const active = await Attendance.find({ userId, isActiveSession: true }).session(session || null);
  if (active.length > 1) throw new AppError(409, 'Multiple active attendance records need manager review');
  if (active.length && !await Attendance.exists({ ...scope, _id: active[0]._id }).session(session || null)) throw new AppError(409, 'End or resolve your active shift in its original workspace first');
  const row = active[0] || await Attendance.findOne(scope).sort({ checkInTime: -1, _id: -1 }).session(session || null);
  const lock = await CustomerTimeLock.findOne({ user_id: userId }).session(session || null);
  const dto = row ? attendanceDto(row) : null;
  if (dto?.timeUnavailable) throw new AppError(409, 'Incomplete attendance record needs owner review before more time capture');
  return { row, lock, state: active.length ? dto.state : 'off', revision: timeHash([lock?.revision || 0, row ? attendanceRevision(row) : null]), lastOccurredAt: lock?.lastOccurredAt || (row ? [row.checkInTime, row.checkOutTime, row.breakStartTime].filter(Boolean).sort((a, b) => b - a)[0] : null) };
}
export async function timeSnapshot(userId, orgId, session) {
  const current = await currentTime(userId, orgId, session);
  const org = await NvOrganization.findById(orgId).select('owner_id').lean();
  const owner = await User.findById(org.owner_id).select('timezone').lean();
  return { state: current.state, revision: current.revision, timezone: validTimezone(owner?.timezone), generatedAt: new Date(), lastOccurredAt: current.lastOccurredAt || null, lastOperationId: current.lock?.lastOperationId || null, attendance: current.row ? attendanceDto(current.row) : null, actions: current.state === 'off' ? ['clock_in'] : current.state === 'working' ? ['break_start', 'clock_out'] : ['break_end', 'clock_out'] };
}

export async function captureCustomerTime({ userId, orgId, body }) {
  if (!body || Object.keys(body).some(k => !['kind', 'occurredAt', 'deviceId', 'operationId', 'expectedRevision', 'previousOperationId'].includes(k)) || !validTimeId(body.operationId) || !validTimeId(body.deviceId) || !['clock_in', 'break_start', 'break_end', 'clock_out'].includes(body.kind)) throw new AppError(400, 'Time action, device and operation ID are required');
  if (body.previousOperationId !== undefined ? !validTimeId(body.previousOperationId) || body.expectedRevision !== undefined : typeof body.expectedRevision !== 'string' || !/^[a-f0-9]{64}$/.test(body.expectedRevision)) throw new AppError(400, 'A current revision or previous queued operation is required');
  const at = new Date(body.occurredAt);
  if (typeof body.occurredAt !== 'string' || !Number.isFinite(at.getTime())) throw new AppError(400, 'Valid capture time required');
  await Promise.all([CustomerTimeOperation.init(), CustomerTimeLock.init()]);
  const fingerprint = timeHash([body.kind, at.toISOString(), body.deviceId, body.expectedRevision || null, body.previousOperationId || null]);
  let replayed = false;
  try {
    await mongoose.connection.transaction(async session => {
      const previous = await CustomerTimeOperation.findOne({ org_id: orgId, user_id: userId, operationId: body.operationId }).session(session);
      if (previous) { if (previous.fingerprint !== fingerprint) throw new AppError(409, 'Operation ID was used with different time data'); replayed = true; return; }
      if (at > Date.now() + 60000 || at < Date.now() - 7 * 86400000) throw new AppError(400, 'Time capture must be within the last seven days and not in the future');
      const current = await currentTime(userId, orgId, session);
      const predecessor = body.previousOperationId ? await CustomerTimeOperation.exists({ org_id: orgId, user_id: userId, operationId: body.previousOperationId, deviceId: body.deviceId }).session(session) : null;
      if (body.previousOperationId ? !predecessor || current.lock?.lastOperationId !== body.previousOperationId : current.revision !== body.expectedRevision) throw new AppError(409, 'Time state changed. Reload and resolve queued entries.');
      if (current.lastOccurredAt && at < current.lastOccurredAt) throw new AppError(409, 'An older time entry cannot overwrite newer time');
      const permitted = current.state === 'off' ? ['clock_in'] : current.state === 'working' ? ['break_start', 'clock_out'] : ['break_end', 'clock_out'];
      if (!permitted.includes(body.kind)) throw new AppError(409, 'Time sequence conflicts with current server state');
      await CustomerTimeLock.findOneAndUpdate({ user_id: userId }, { $inc: { revision: 1 }, $set: { lastOccurredAt: at, lastOperationId: body.operationId } }, { session, upsert: true, returnDocument: 'after' });
      let row = current.row;
      if (body.kind === 'clock_in') {
        const owner = await User.findById((await NvOrganization.findById(orgId).session(session)).owner_id).select('timezone').session(session);
        const timezone = validTimezone(owner?.timezone), date = dateKey(at, timezone);
        row = await Attendance.findOne({ userId, date }).session(session);
        if (row && !await Attendance.exists({ ...(await attendanceScope(orgId, [userId])), _id: row._id }).session(session)) throw new AppError(409, 'This workday already belongs to another workspace');
        if (row && dateKey(at, validTimezone(row.timezone || (row.org_id ? timezone : 'UTC'))) !== row.date) throw new AppError(409, 'Legacy workday timezone needs owner review before another shift');
        row ||= new Attendance({ userId, date, org_id: orgId, timezone });
        row.sessions = attendanceSessions(row);
        if (row.sessions.length >= 100) throw new AppError(409, 'This workday needs manager review before more shifts');
        row.sessions.push({ start: at, breakMilliseconds: 0 });
      } else {
        row.sessions = attendanceSessions(row);
        const last = row.sessions.at(-1);
        if (body.kind === 'break_start') last.breakStart = at;
        else {
          if (last.breakStart) { last.breakMilliseconds += Math.max(0, at - last.breakStart); last.breakStart = null; }
          if (body.kind === 'clock_out') last.end = at;
        }
      }
      // Legacy attendance days were UTC; preserve their date meaning on adoption.
      row.timezone ||= row.org_id ? (await timeSnapshot(userId, orgId, session)).timezone : 'UTC';
      row.org_id = orgId;
      updateAttendanceTotals(row); await row.save({ session });
      await CustomerTimeOperation.create([{ org_id: orgId, user_id: userId, operationId: body.operationId, deviceId: body.deviceId, kind: body.kind, occurredAt: at, fingerprint, attendance_id: row._id }], { session });
    });
  } catch (e) { if (e.code === 11000) throw new AppError(409, 'A concurrent time entry changed this workday. Reload first.'); throw e; }
  // The team status shown to the owner follows the clock: in → working, break → on break, out → off.
  if (!replayed) await Employee.updateOne({ userId }, { $set: { status: { clock_in: 'working', break_start: 'on_break', break_end: 'working', clock_out: 'off' }[body.kind] } });
  return { snapshot: await timeSnapshot(userId, orgId), replayed };
}
