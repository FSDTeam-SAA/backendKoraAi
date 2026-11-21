import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { protect } from '../middleware/auth.middleware.js';
import desk from '../route/frontDeskExperience.route.js';
import shifts from '../route/novyaDesk.route.js';
import finance from '../route/novyaBusinessFinance.route.js';
import { seedDesk } from './front-desk.fixture.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { NvDeskShift, NvBusinessTask, NvBusinessPayment, NvBusinessInvoice } from '../model/novyaBusiness.model.js';
import { NvReservationBlock } from '../model/novyaBooking.model.js';
import Appointment from '../model/appointment.model.js';
import { BusinessTaskDetail } from '../model/businessOperations.model.js';
let db, app, f, token, shift;
const original = process.env.JWT_ACCESS_SECRET;
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'front-desk-isolated-test-key';
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.init())); f = await seedDesk();
  token = jwt.sign({ _id: String(f.operator._id), tokenVersion: 0, auth_time: Math.floor(Date.now() / 1000) }, process.env.JWT_ACCESS_SECRET);
  app = express(); app.use(express.json()); app.use('/front-desk', protect, desk); app.use('/business/desk', protect, shifts); app.use('/business/finance', protect, finance);
  app.use((err, _req, res, _next) => res.status(err.statusCode || (err.name === 'VersionError' ? 409 : 500)).json({ message: err.message }));
}, { timeout: 120000 });
after(async () => { await mongoose.disconnect(); await db?.stop(); if (original === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = original; });
function call(method, path, body, bearer = token, org = f.org._id) { const req = request(app)[method](path).set('Authorization', 'Bearer ' + bearer).set('X-Organization-Id', String(org)); return body === undefined ? req : req.send(body); }
test('requires authentication and discovers only granted memberships and locations', async () => {
  assert.equal((await request(app).get('/front-desk/memberships')).status, 401);
  const memberships = await call('get', '/front-desk/memberships'); assert.equal(memberships.status, 200); assert.equal(memberships.body.data.length, 1); assert.equal(memberships.body.data[0].locations.length, 1);
  assert.equal((await call('get', '/front-desk/context', undefined, token, f.other._id)).status, 403);
  const stranger = jwt.sign({ _id: String(f.stranger._id), tokenVersion: 0, auth_time: Math.floor(Date.now() / 1000) }, process.env.JWT_ACCESS_SECRET);
  assert.equal((await call('get', '/front-desk/context', undefined, stranger)).status, 403);
});
test('shift entry enforces location and individual active session; writes need a shift', async () => {
  assert.equal((await call('post', '/front-desk/tasks', { title: 'Before shift', location_id: f.location })).status, 423);
  assert.equal((await call('post', '/business/desk/shifts', { deviceId: 'isolated-station', location_id: f.restricted })).status, 403);
  const start = await call('post', '/business/desk/shifts', { deviceId: 'isolated-station', location_id: f.location }); assert.equal(start.status, 201, JSON.stringify(start.body)); shift = start.body.data;
  assert.equal((await call('post', '/business/desk/shifts', { deviceId: 'second-station', location_id: f.location })).status, 409);
});
test('customer projection blocks foreign locations, sensitive fields and stale edits', async () => {
  const list = await call('get', '/front-desk/customers'); assert.equal(list.status, 200); assert.equal(list.body.data.length, 9); assert.ok(!JSON.stringify(list.body).includes('Hidden branch')); assert.ok(!JSON.stringify(list.body).includes('totalSpend'));
  assert.equal((await call('get', '/front-desk/customers?q=%5B')).status, 200);
  const body = { name: 'Updated Name', email: f.customers[0].email, phone: '1234', location: f.location, revision: 0, totalSpend: 99999, status: 'inactive' };
  const changed = await call('patch', '/front-desk/customers/' + f.customers[0]._id, body); assert.equal(changed.status, 200, JSON.stringify(changed.body)); assert.equal(changed.body.data.status, 'active');
  assert.equal((await call('patch', '/front-desk/customers/' + f.customers[0]._id, body)).status, 409);
  assert.equal((await call('patch', '/front-desk/customers/' + f.hiddenCustomer._id, body)).status, 404);
  assert.equal((await call('get', '/front-desk/customers/' + f.foreignCustomer._id + '/appointments')).status, 404);
});
test('shared task claims are atomic and task completion never changes its linked appointment', async () => {
  const list = await call('get', '/front-desk/tasks'); assert.ok(!JSON.stringify(list.body).includes('Hidden branch task'));
  const claims = await Promise.all([call('post', `/front-desk/tasks/${f.task._id}/action`, { action: 'claim', revision: 0 }), call('post', `/front-desk/tasks/${f.task._id}/action`, { action: 'claim', revision: 0 })]);
  assert.equal(claims.filter(r => r.status === 200).length, 1, JSON.stringify(claims.map(r => r.body)));
  let task = await NvBusinessTask.findById(f.task._id); assert.equal(String(task.claimedBy), String(f.operator._id));
  for (const action of ['in_progress', 'completed']) { const result = await call('post', `/front-desk/tasks/${task._id}/action`, { action, revision: task.__v }); assert.equal(result.status, 200); task = await NvBusinessTask.findById(task._id); }
  assert.equal((await Appointment.findById(f.appointments[0]._id)).status, 'upcoming');
});
test('bookings reserve capacity atomically, replay the operation and reject conflicting or altered retries', async () => {
  const day = new Date(); day.setUTCDate(day.getUTCDate() + 3); day.setUTCHours(10, 0, 0, 0);
  const body = { customer_id: String(f.customers[0]._id), service_id: String(f.service._id), employee: String(f.colleague._id), location: f.location, startsAt: day.toISOString(), operationId: 'desk-booking-test', confirm: true };
  const result = await call('post', '/front-desk/appointments', body); assert.equal(result.status, 200, JSON.stringify(result.body)); const id = result.body.data._id;
  assert.equal(await NvReservationBlock.countDocuments({ appointment_id: id }), 30);
  const replay = await call('post', '/front-desk/appointments', body); assert.equal(replay.status, 200); assert.equal(replay.body.data._id, id);
  assert.equal((await call('post', '/front-desk/appointments', { ...body, operationId: 'conflict-at-same-time' })).status, 409);
  assert.equal((await call('post', '/front-desk/appointments', { ...body, customer_id: String(f.customers[1]._id) })).status, 409);
  const moved = new Date(+day + 3600000);
  const reschedule = await call('post', `/front-desk/appointments/${id}/reschedule`, { ...body, startsAt: moved.toISOString(), revision: 0 }); assert.equal(reschedule.status, 200, JSON.stringify(reschedule.body));
  assert.equal(await NvReservationBlock.countDocuments({ appointment_id: id, at: { $lt: moved } }), 0);
  const cancel = await call('post', `/front-desk/appointments/${id}/state`, { revision: 1, status: 'cancelled', confirm: true, reason: 'Customer requested cancellation' }); assert.equal(cancel.status, 200, JSON.stringify(cancel.body)); assert.equal(await NvReservationBlock.countDocuments({ appointment_id: id }), 0);
});
test('workflow escalation creates a governed Request and never self-approves the subject', async () => {
  const created = await call('post', '/front-desk/workflows', { name: 'Customer deletion request', subject: String(f.customers[0]._id), location_id: f.location }); assert.equal(created.status, 200);
  const id = created.body.data._id;
  const result = await call('post', `/front-desk/workflows/${id}/action`, { action: 'request', revision: 0, note: 'Owner review required' }); assert.equal(result.status, 200); assert.equal(result.body.data.status, 'awaiting_approval'); assert.ok(result.body.data.result.request_id);
  assert.equal((await call('post', `/front-desk/workflows/${id}/action`, { action: 'completed', revision: 1 })).status, 400);
});
test('Office returns only explicitly permitted documents and receipt capture remains a draft', async () => {
  const list = await call('get', '/front-desk/documents'); assert.equal(list.status, 200); assert.equal(list.body.data.length, 1); assert.ok(!JSON.stringify(list.body).includes('Private owner document'));
  const expense = await call('post', '/front-desk/expenses', { vendor: 'Office supply vendor', category: 'office', amount: 24, location_id: f.location, status: 'paid' }); assert.equal(expense.status, 200, JSON.stringify(expense.body)); assert.equal(expense.body.data.status, 'draft');
  const invalid = await request(app).post('/front-desk/receipts').set('Authorization', 'Bearer ' + token).set('X-Organization-Id', String(f.org._id)).attach('file', Buffer.from('malicious html'), { filename: 'receipt.png', contentType: 'image/png' }); assert.equal(invalid.status, 400);
  const upload = await request(app).post('/front-desk/receipts').set('Authorization', 'Bearer ' + token).set('X-Organization-Id', String(f.org._id)).attach('file', Buffer.from('%PDF-1.4\n% isolated test receipt\n%%EOF'), { filename: 'receipt.pdf', contentType: 'application/pdf' }); assert.equal(upload.status, 200, JSON.stringify(upload.body));
  const download = await call('get', '/front-desk/receipts/' + upload.body.data._id); assert.equal(download.status, 200); assert.equal(download.headers['x-content-type-options'], 'nosniff');
});
test('Inbox excludes private chats and refuses private-thread message reads', async () => {
  const list = await call('get', '/front-desk/threads'); assert.equal(list.status, 200); assert.equal(list.body.data.length, 1); assert.ok(!JSON.stringify(list.body).includes('Private employee chat'));
  assert.equal((await call('get', `/front-desk/threads/${f.privateChat._id}/messages`)).status, 404);
  const sent = await call('post', `/front-desk/threads/${f.sharedChat._id}/messages`, { text: 'Reception message', confirm: true, operationId: 'shared-message-test' }); assert.equal(sent.status, 200);
});
test('cash collection needs evidence and produces one canonical Payment; replay cannot double-charge', async () => {
  const path = `/business/finance/invoices/${f.invoice._id}/cash`, body = { amount: 45, receiptNo: 'TEST-CASH-001', operationId: 'cash-test', confirm: true };
  assert.equal((await call('post', path, { ...body, amount: 44 })).status, 400);
  const settled = await call('post', path, body); assert.equal(settled.status, 200, JSON.stringify(settled.body));
  assert.equal((await NvBusinessInvoice.findById(f.invoice._id)).status, 'paid'); assert.equal(await NvBusinessPayment.countDocuments({ invoice_id: f.invoice._id }), 1);
  assert.equal((await call('post', path, body)).status, 200); assert.equal(await NvBusinessPayment.countDocuments({ invoice_id: f.invoice._id }), 1);
  assert.equal((await call('post', '/business/finance/payments/' + settled.body.data._id + '/refund-request', { reason: 'Unauthorized attempt' })).status, 403);
});
test('assigned recurring work enforces its checklist and creates one next canonical occurrence', async () => {
  const task = await NvBusinessTask.create({ org_id: f.org._id, location_id: f.location, title: 'Recurring station checks', assignee_id: f.operator._id, status: 'in_progress', dueAt: new Date('2026-01-31T10:00:00Z') });
  const detail = await BusinessTaskDetail.create({ org_id: f.org._id, task_id: task._id, repeat: 'monthly', checklist: [{ title: 'Check open appointments', completed: false }] });
  assert.equal((await call('post', `/front-desk/tasks/${task._id}/action`, { action: 'completed', revision: 0 })).status, 409);
  assert.equal((await call('post', `/front-desk/tasks/${task._id}/checklist`, { itemId: String(detail.checklist[0]._id), completed: true, revision: 0 })).status, 200);
  assert.equal((await call('post', `/front-desk/tasks/${task._id}/action`, { action: 'completed', revision: 0 })).status, 200);
  const saved = await BusinessTaskDetail.findById(detail._id), next = await NvBusinessTask.findById(saved.nextTask_id);
  assert.equal(next.dueAt.toISOString(), '2026-02-28T10:00:00.000Z');
  assert.equal((await call('post', `/front-desk/tasks/${task._id}/action`, { action: 'completed', revision: 0 })).status, 409);
  assert.equal(await NvBusinessTask.countDocuments({ org_id: f.org._id, title: task.title }), 2);
});
test('locked stations block reads and writes; handover requires preparation and explicit disposition', async () => {
  assert.equal((await call('post', `/business/desk/shifts/${shift._id}/lock`, {})).status, 200);
  assert.equal((await call('get', '/front-desk/customers')).status, 423);
  assert.equal((await call('post', '/front-desk/tasks', { title: 'Locked write', location_id: f.location })).status, 423);
  assert.equal((await call('post', `/business/desk/shifts/${shift._id}/unlock`, {})).status, 200);
  assert.equal((await call('post', `/business/desk/shifts/${shift._id}/close`, { confirm: true })).status, 409);
  assert.equal((await call('post', `/business/desk/shifts/${shift._id}/prepare`, { note: 'Open reception work reviewed' })).status, 200);
  assert.equal((await call('post', `/business/desk/shifts/${shift._id}/close`, {})).status, 400);
  assert.equal((await call('post', `/business/desk/shifts/${shift._id}/close`, { confirm: true })).status, 200);
  assert.equal((await NvDeskShift.findById(shift._id)).status, 'closed');
  const ready = await call('get', '/business/desk/handovers'); assert.equal(ready.status, 200); assert.equal(ready.body.data[0].handover.state, 'ready');
});
test('membership revocation immediately removes future Front Desk access', async () => {
  await NvMembership.updateOne({ _id: f.membership._id }, { $set: { status: 'revoked' } });
  assert.equal((await call('get', '/front-desk/context')).status, 403);
  const memberships = await call('get', '/front-desk/memberships'); assert.equal(memberships.status, 200); assert.equal(memberships.body.data.length, 0);
});
