import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { protect } from '../middleware/auth.middleware.js';
import mobile from '../route/novyaBusinessMobile.route.js';
import team from '../route/businessTeam.route.js';
import { handleAttendance } from '../controller/work.controller.js';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import Attendance from '../model/attendance.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { CustomerTimeOperation, CustomerTimeCorrection } from '../model/customerTime.model.js';
import { dateKey } from '../utils/businessOverview.js';

let db, app, owner, worker, org, record, profile, correction;
const previousSecret = process.env.JWT_ACCESS_SECRET;
const start = new Date(Date.now() - 2 * 86400000);
start.setUTCHours(2, 0, 0, 0);
const at = minutes => new Date(start.getTime() + minutes * 60000).toISOString();
const token = actor => jwt.sign({ _id: String(actor._id), tokenVersion: 0, auth_time: Math.floor(Date.now() / 1000) }, process.env.JWT_ACCESS_SECRET);
const api = (method, path, body, actor = worker, workspace = org) => request(app)[method](`/mobile/time${path}`).set('Authorization', `Bearer ${token(actor)}`).set('x-organization-id', String(workspace._id)).send(body);
async function snapshot() { const r = await api('get', ''); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.data; }
const body = (kind, minute, operationId, revision) => ({ kind, occurredAt: at(minute), deviceId: 'time-device-test-01', operationId, expectedRevision: revision });
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'customer-time-tests-secret';
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
  owner = await User.create({ name: 'Owner', email: 'time-owner@example.invalid', password: 'test-password', role: 'business_owner', timezone: 'Asia/Dhaka', verificationInfo: { verified: true } });
  worker = await User.create({ name: 'Worker', email: 'time-worker@example.invalid', password: 'test-password', role: 'employee', verificationInfo: { verified: true } });
  org = await NvOrganization.create({ org_code: 'CUSTOMER-TIME', name: 'Time studio', owner_id: owner._id, status: 'active' });
  profile = await Employee.create({ userId: worker._id, owner_id: owner._id, koraGoAccess: true });
  await NvMembership.create({ org_id: org._id, user_id: worker._id, role: 'employee', status: 'active', permissions: [] });
  app = express(); app.use(express.json()); app.use('/mobile', protect, mobile); app.use('/team', protect, team); app.post('/legacy-time', protect, handleAttendance);
  app.use((e, _req, res, _next) => res.status(e.statusCode || 500).json({ message: e.message }));
}, { timeout: 180000 });
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = previousSecret; });

test('personal Time starts with server revision; simultaneous retry records exactly one clock-in', async () => {
  const initial = await snapshot(); assert.equal(initial.state, 'off'); assert.equal(initial.timezone, 'Asia/Dhaka');
  const payload = body('clock_in', 0, 'time-clock-in-test-01', initial.revision);
  const results = await Promise.all([api('patch', '/events', payload), api('patch', '/events', payload)]);
  assert.deepEqual(results.map(r => r.status), [200, 200], JSON.stringify(results.map(r => r.body)));
  assert.equal(await Attendance.countDocuments({ userId: worker._id }), 1);
  assert.equal(await CustomerTimeOperation.countDocuments({ operationId: payload.operationId }), 1);
  assert.equal((await api('patch', '/events', { ...payload, kind: 'clock_out' })).status, 409);
  assert.equal((await api('patch', '/events', body('clock_out', 1, 'time-stale-edit-01', initial.revision))).status, 409);
  assert.equal((await snapshot()).state, 'working');
});
test('offline FIFO chain preserves capture times and exact break totals; intervening devices stop old chains', async () => {
  let current = await snapshot();
  const pause = body('break_start', 30, 'time-break-start-01', current.revision);
  const paused = await api('patch', '/events', pause); assert.equal(paused.status, 200, JSON.stringify(paused.body));
  const resume = { kind: 'break_end', occurredAt: at(45), operationId: 'time-break-end-001', deviceId: pause.deviceId, previousOperationId: pause.operationId };
  assert.equal((await api('patch', '/events', resume)).status, 200);
  assert.equal((await api('patch', '/events', resume)).body.data.replayed, true);
  current = await snapshot();
  const end = body('clock_out', 120, 'time-clock-out-001', current.revision);
  const response = await api('patch', '/events', end); assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.data.snapshot.attendance.workedMinutes, 105); assert.equal(response.body.data.snapshot.attendance.breakMinutes, 15);
  const stale = { kind: 'clock_out', occurredAt: at(130), operationId: 'time-queued-stale-01', deviceId: pause.deviceId, previousOperationId: resume.operationId };
  assert.equal((await api('patch', '/events', stale)).status, 409);
  record = response.body.data.snapshot.attendance;
  assert.equal((await api('patch', '/events', body('clock_in', -1, 'time-backdated-001', (await snapshot()).revision))).status, 409);
});
test('completed timesheet uses owner workday and is visible through canonical Team source', async () => {
  assert.equal(record.date, dateKey(start, 'Asia/Dhaka'));
  const entries = await api('get', `/entries?from=${record.date}&to=${record.date}`); assert.equal(entries.status, 200); assert.equal(entries.body.data.entries[0].id, record.id);
  const detail = await request(app).get(`/team/${profile._id}`).set('Authorization', `Bearer ${token(owner)}`);
  assert.equal(detail.status, 200, JSON.stringify(detail.body)); assert.equal(detail.body.data.attendance[0].totalWorkedMinutes, 105);
  assert.equal((await api('get', '', undefined, owner)).status, 403);
  assert.equal((await api('get', '/entries?from=2026-01-01&to=2026-12-31')).status, 400);
});
test('correction request is replay safe and does not change attendance before owner approval', async () => {
  const payload = { attendanceId: record.id, baseRevision: record.revision, sessionIndex: 0, start: at(0), end: at(125), breakMinutes: 20, reason: 'Clock-out was five minutes early', operationId: 'time-correction-001' };
  const response = await api('patch', '/corrections', payload); assert.equal(response.status, 200, JSON.stringify(response.body)); correction = response.body.data.correction;
  assert.equal((await Attendance.findById(record.id)).totalWorkedMinutes, 105);
  assert.equal((await api('patch', '/corrections', payload)).body.data.replayed, true);
  assert.equal((await api('patch', '/corrections', { ...payload, breakMinutes: 10 })).status, 409);
  assert.equal((await api('patch', `/corrections/${correction.id}/decision`, { decision: 'approve', reason: 'Self approval', operationId: 'time-self-decision-01' })).status, 403);
  assert.equal((await api('get', '/corrections', undefined, owner)).body.data.total, 1);
});
test('owner approval updates canonical record once and preserves original request and review audit', async () => {
  const decision = { decision: 'approve', reason: 'Verified with employee', operationId: 'time-owner-approve-01' };
  const response = await api('patch', `/corrections/${correction.id}/decision`, decision, owner); assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal((await api('patch', `/corrections/${correction.id}/decision`, decision, owner)).body.data.replayed, true);
  const entry = await Attendance.findById(record.id); assert.equal(entry.checkOutTime.toISOString(), at(125)); assert.equal(entry.totalBreakMinutes, 20); assert.equal(entry.totalWorkedMinutes, 105);
  const audit = await CustomerTimeCorrection.findById(correction.id); assert.equal(audit.original.end, at(120)); assert.equal(audit.decisionReason, decision.reason);
  assert.equal((await api('patch', `/corrections/${correction.id}/decision`, { ...decision, decision: 'reject' }, owner)).status, 409);
});
test('later shift invalidates a pending correction and repeated sessions retain previous minutes', async () => {
  record = (await api('get', `/entries/${record.id}`)).body.data;
  const pending = await api('patch', '/corrections', { attendanceId: record.id, baseRevision: record.revision, sessionIndex: 0, start: at(0), end: at(126), breakMinutes: 20, reason: 'Please check the end time', operationId: 'time-correction-stale' }); assert.equal(pending.status, 200);
  let current = await snapshot();
  let r = await api('patch', '/events', body('clock_in', 150, 'time-second-shift-01', current.revision)); assert.equal(r.status, 200);
  r = await api('patch', '/events', body('clock_out', 180, 'time-second-out-001', r.body.data.snapshot.revision)); assert.equal(r.status, 200);
  assert.equal(r.body.data.snapshot.attendance.sessions.length, 2); assert.equal(r.body.data.snapshot.attendance.workedMinutes, 135);
  const id = pending.body.data.correction.id;
  assert.equal((await api('patch', `/corrections/${id}/decision`, { decision: 'approve', reason: 'Review recorded change', operationId: 'time-stale-approval1' }, owner)).status, 409);
  assert.equal((await api('patch', `/corrections/${id}/decision`, { decision: 'reject', reason: 'New shift changed this record', operationId: 'time-reject-stale-01' }, owner)).status, 200);
});
test('foreign organization cannot read entries, review corrections or reuse the same daily record', async () => {
  const otherOwner = await User.create({ name: 'Other', email: 'other-time@example.invalid', password: 'test-password', role: 'business_owner', verificationInfo: { verified: true } });
  const other = await NvOrganization.create({ org_code: 'OTHER-TIME', name: 'Other studio', owner_id: otherOwner._id, status: 'active' });
  await Employee.create({ userId: worker._id, owner_id: otherOwner._id, koraGoAccess: true });
  await NvMembership.create({ org_id: other._id, user_id: worker._id, role: 'employee', status: 'active', permissions: [] });
  assert.equal((await api('get', `/entries/${record.id}`, undefined, worker, other)).status, 404);
  assert.equal((await api('patch', `/corrections/${correction.id}/decision`, { decision: 'reject', reason: 'Wrong organization', operationId: 'time-foreign-review1' }, otherOwner, other)).status, 404);
  const current = await api('get', '', undefined, worker, other); assert.equal(current.status, 200);
  // Force the original workday even if this test runs near midnight.
  const captured = at(190);
  const r = await api('patch', '/events', { ...body('clock_in', 190, 'time-other-org-day01', current.body.data.revision), occurredAt: captured }, worker, other);
  assert.equal(r.status, 409);
});
test('revoked mobile access, forged fields, future timestamps and old toggle writes are denied', async () => {
  const current = await snapshot();
  assert.equal((await api('patch', '/events', { ...body('clock_in', 200, 'time-forged-write01', current.revision), userId: owner._id })).status, 400);
  assert.equal((await api('patch', '/events', { ...body('clock_in', 200, 'time-future-write01', current.revision), occurredAt: new Date(Date.now() + 3600000).toISOString() })).status, 400);
  // The app's old endpoint now writes through the same engine: with two businesses it needs one selected,
  // and a break cannot start while off duty.
  const legacy = await request(app).post('/legacy-time').set('Authorization', `Bearer ${token(worker)}`).send({ action: 'break' }); assert.equal(legacy.status, 400);
  const scoped = await request(app).post('/legacy-time').set('Authorization', `Bearer ${token(worker)}`).set('x-organization-id', String(org._id)).send({ action: 'break' }); assert.equal(scoped.status, 409);
  await Employee.updateMany({ userId: worker._id }, { $set: { koraGoAccess: false } });
  assert.equal((await api('get', '')).status, 403);
});

async function newWorker(label) {
  const actor = await User.create({ name: label, email: `${label}@example.invalid`, password: 'test-password', role: 'employee', verificationInfo: { verified: true } });
  await Employee.create({ userId: actor._id, owner_id: owner._id, koraGoAccess: true });
  await NvMembership.create({ org_id: org._id, user_id: actor._id, role: 'employee', status: 'active', permissions: [] });
  return actor;
}
test('unambiguous legacy active break converts once without dropping earlier break totals', async () => {
  const actor = await newWorker('legacy-time');
  const row = await Attendance.create({ userId: actor._id, date: dateKey(start, 'Asia/Dhaka'), checkInTime: start, isActiveSession: true, isOnBreak: true, breakStartTime: at(10), totalBreakMinutes: 5 });
  const current = await api('get', '', undefined, actor); assert.equal(current.status, 200); assert.equal(current.body.data.state, 'break');
  const resumed = await api('patch', '/events', body('break_end', 20, 'legacy-break-end001', current.body.data.revision), actor); assert.equal(resumed.status, 200, JSON.stringify(resumed.body));
  const ended = await api('patch', '/events', body('clock_out', 60, 'legacy-clock-out01', resumed.body.data.snapshot.revision), actor); assert.equal(ended.status, 200);
  assert.equal(ended.body.data.snapshot.attendance.workedMinutes, 45); assert.equal(ended.body.data.snapshot.attendance.breakMinutes, 15);
  const canonical = await Attendance.findById(row._id); assert.equal(String(canonical.org_id), String(org._id)); assert.equal(canonical.sessions.length, 1);
});
test('overnight shift retains its starting business workday; clock-out during break closes the break', async () => {
  const actor = await newWorker('overnight-time');
  const begin = new Date(start); begin.setUTCHours(17, 0, 0, 0);
  const date = dateKey(begin, 'Asia/Dhaka'), current = await api('get', '', undefined, actor);
  const payload = { ...body('clock_in', 0, 'overnight-start001', current.body.data.revision), occurredAt: begin.toISOString() };
  let response = await api('patch', '/events', payload, actor); assert.equal(response.status, 200);
  response = await api('patch', '/events', { ...body('break_start', 0, 'overnight-break001', response.body.data.snapshot.revision), occurredAt: new Date(+begin + 90 * 60000).toISOString() }, actor); assert.equal(response.status, 200);
  response = await api('patch', '/events', { ...body('clock_out', 0, 'overnight-finish01', response.body.data.snapshot.revision), occurredAt: new Date(+begin + 120 * 60000).toISOString() }, actor); assert.equal(response.status, 200);
  assert.equal(response.body.data.snapshot.attendance.date, date); assert.equal(response.body.data.snapshot.attendance.workedMinutes, 90); assert.equal(response.body.data.snapshot.attendance.breakMinutes, 30); assert.equal(response.body.data.snapshot.state, 'off');
});
test('competing device operations accept one revision and reject a forged predecessor device', async () => {
  const actor = await newWorker('concurrent-time'), current = await api('get', '', undefined, actor);
  const results = await Promise.all(['one', 'two'].map(device => api('patch', '/events', { ...body('clock_in', 0, `concurrent-time-${device}`, current.body.data.revision), deviceId: `time-device-${device}-001` }, actor)));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409], JSON.stringify(results.map(r => r.body)));
  const accepted = results.find(r => r.status === 200).body.data.snapshot;
  assert.equal((await api('patch', '/events', { kind: 'clock_out', occurredAt: at(60), operationId: 'forged-chain-device1', deviceId: 'other-device-0001', previousOperationId: accepted.lastOperationId }, actor)).status, 409);
  assert.equal(await Attendance.countDocuments({ userId: actor._id, isActiveSession: true }), 1);
});
test('ambiguous legacy attendance stays out of both owner workspaces', async () => {
  const actor = await newWorker('ambiguous-time');
  const otherOwner = await User.findOne({ email: 'other-time@example.invalid' });
  await Employee.create({ userId: actor._id, owner_id: otherOwner._id, koraGoAccess: true });
  const row = await Attendance.create({ userId: actor._id, date: dateKey(start, 'Asia/Dhaka'), checkInTime: start, checkOutTime: at(60), totalWorkedMinutes: 60 });
  assert.equal((await api('get', `/entries/${row._id}`, undefined, actor)).status, 404);
  const view = await request(app).get('/team').set('Authorization', `Bearer ${token(owner)}`);
  assert.equal(view.status, 200); assert.equal(view.body.data.employees.find(e => e.userId._id === String(actor._id)).attendance, null);
});
test('UTC legacy workday cannot be extended under a conflicting business timezone date', async () => {
  const localOwner = await User.create({ name: 'Timezone owner', email: 'tz-owner@example.invalid', password: 'test-password', role: 'business_owner', timezone: 'America/New_York', verificationInfo: { verified: true } });
  const localOrg = await NvOrganization.create({ org_code: 'LOCAL-TIME', name: 'Local studio', owner_id: localOwner._id, status: 'active' });
  const actor = await User.create({ name: 'Timezone worker', email: 'tz-worker@example.invalid', password: 'test-password', role: 'employee', verificationInfo: { verified: true } });
  await Employee.create({ userId: actor._id, owner_id: localOwner._id, koraGoAccess: true });
  await NvMembership.create({ org_id: localOrg._id, user_id: actor._id, role: 'employee', status: 'active', permissions: [] });
  const begin = new Date(start); begin.setUTCHours(20, 0, 0, 0);
  const row = await Attendance.create({ userId: actor._id, date: dateKey(begin, 'UTC'), checkInTime: begin, checkOutTime: new Date(+begin + 2 * 3600000), isActiveSession: false, totalWorkedMinutes: 120 });
  const current = await api('get', '', undefined, actor, localOrg); assert.equal(current.status, 200);
  const response = await api('patch', '/events', { ...body('clock_in', 0, 'legacy-timezone001', current.body.data.revision), occurredAt: new Date(+begin + 5 * 3600000).toISOString() }, actor, localOrg);
  assert.equal(response.status, 409); assert.match(response.body.message, /timezone/); assert.equal((await Attendance.findById(row._id)).isActiveSession, false);
});
test('incomplete legacy source is flagged without inventing a running shift', async () => {
  const actor = await newWorker('incomplete-time');
  await Attendance.create({ userId: actor._id, org_id: org._id, date: dateKey(start, 'UTC'), checkInTime: start, checkOutTime: null, isActiveSession: false, totalWorkedMinutes: 15 });
  assert.equal((await api('get', '', undefined, actor)).status, 409);
  const entries = await api('get', '/entries', undefined, actor); assert.equal(entries.status, 200); assert.equal(entries.body.data.entries[0].timeUnavailable, true); assert.equal(entries.body.data.entries[0].workedMinutes, 15); assert.deepEqual(entries.body.data.entries[0].sessions, []);
});
test('employee app attendance (old endpoint) checks in, toggles a break and checks out through the time engine', async () => {
  const actor = await newWorker('app-time');
  const post = (action) => request(app).post('/legacy-time').set('Authorization', `Bearer ${token(actor)}`).send({ action });
  const status = async () => (await Employee.findOne({ userId: actor._id }).lean()).status;
  let r = await post('check-in'); assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.data.state, 'working'); assert.equal(await status(), 'working');
  assert.equal((await post('check-in')).status, 409);
  r = await post('break'); assert.equal(r.status, 200); assert.equal(r.body.data.isOnBreak, true); assert.equal(await status(), 'on_break');
  r = await post('break'); assert.equal(r.status, 200); assert.equal(r.body.data.state, 'working');
  r = await post('check-out'); assert.equal(r.status, 200); assert.equal(r.body.data.isActiveSession, false); assert.equal(await status(), 'off');
  assert.equal((await post('check-out')).status, 409);
  assert.equal((await api('get', '', undefined, actor)).body.data.state, 'off');
  assert.equal((await request(app).post('/legacy-time').set('Authorization', `Bearer ${token(owner)}`).send({ action: 'check-in' })).status, 403);
});
