import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import router from '../route/novyaBusinessMobile.route.js';
import { protect } from '../middleware/auth.middleware.js';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import Appointment from '../model/appointment.model.js';
import Request from '../model/request.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { MobileBugReport } from '../model/mobileApp.model.js';
import { dateKey, shiftDay } from '../utils/businessOverview.js';

let db, app, owner, employee, otherOwner, org, foreign;
const secret = process.env.JWT_ACCESS_SECRET;
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'business-mobile-extras-secret';
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
  const user = (name, role) => User.create({ name, role, email: `${name}@example.invalid`, password: 'test-password', timezone: 'UTC', verificationInfo: { verified: true } });
  owner = await user('extras-owner', 'business_owner'); otherOwner = await user('extras-foreign', 'business_owner'); employee = await user('extras-employee', 'employee');
  org = await NvOrganization.create({ org_code: 'EX-OWN', name: 'Extras Studio', owner_id: owner._id, status: 'active' });
  foreign = await NvOrganization.create({ org_code: 'EX-FOREIGN', name: 'Foreign', owner_id: otherOwner._id, status: 'active' });
  await Employee.create({ userId: employee._id, owner_id: owner._id, koraGoAccess: true, workingHours: { start: '09:00', end: '17:00' }, daysOff: [] });
  await NvMembership.create({ org_id: org._id, user_id: employee._id, status: 'active', role: 'employee', permissions: ['calendar.read', 'tasks.read'] });
  const today = dateKey(new Date(), 'UTC');
  const at = (day, hour, patch = {}) => Appointment.create({ org_id: org._id, employee: employee._id, createdBy: owner._id, appointmentDate: new Date(`${day}T00:00:00Z`), startTime: `${hour}:00`, endTime: `${hour}:30`, startsAt: new Date(`${day}T${hour}:00:00Z`), endsAt: new Date(`${day}T${hour}:30:00Z`), service: 'Cut', serviceSnapshot: { name: 'Cut', price: 30 }, status: 'upcoming', ...patch });
  await at(today, '10', { status: 'completed' });
  await at(today, '11');
  await at(today, '12', { status: 'cancelled' });
  await at(shiftDay(today, -7), '10', { status: 'completed' });
  await Appointment.create({ org_id: foreign._id, employee: employee._id, createdBy: otherOwner._id, appointmentDate: new Date(`${today}T00:00:00Z`), startTime: '13:00', endTime: '13:30', startsAt: new Date(`${today}T13:00:00Z`), service: 'Foreign', serviceSnapshot: { name: 'Foreign', price: 999 }, status: 'upcoming' });
  await Request.create({ request_id: 'EX-REQ-1', employees_id: employee._id, owner_id: owner._id, type: 'schedule_change', reason: 'Swap Friday' });
  app = express(); app.use(express.json()); app.use('/mobile', protect, router); app.use((e, _req, res, _next) => res.status(e.statusCode || 500).json({ message: e.message }));
}, { timeout: 180000 });
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); if (secret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = secret; });
function api(path, actor = owner, method = 'get') {
  const token = jwt.sign({ _id: String(actor._id), tokenVersion: 0 }, process.env.JWT_ACCESS_SECRET);
  return request(app)[method](`/mobile${path}`).set('Authorization', `Bearer ${token}`).set('x-organization-id', String(org._id));
}

test('owner projections are denied to employees', async () => {
  for (const path of ['/owner/attention', '/owner/revenue', '/owner/reports', '/owner/activity']) assert.equal((await api(path, employee)).status, 403, path);
  assert.equal((await api('/owner/attention/read', employee, 'post')).status, 403);
});

test('revenue counts only this organization and excludes cancelled work', async () => {
  const response = await api('/owner/revenue');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const data = response.body.data;
  assert.equal(data.gross, 60); assert.equal(data.paid, 30); assert.equal(data.open, 30); assert.equal(data.openCount, 1);
  assert.equal(data.avgTicket, 30); assert.equal(data.target, 30); assert.equal(data.targetPercent, 200);
  assert.equal(data.timeline.length, 3); assert.ok(!JSON.stringify(data).includes('Foreign'));
  assert.equal((await api('/owner/revenue?date=2026-02-30')).status, 400);
});

test('reports summarize the period and validate inputs', async () => {
  const response = await api('/owner/reports?days=7');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  const data = response.body.data;
  assert.equal(data.daily.length, 7); assert.equal(data.revenue, 60); assert.equal(data.bookings, 2);
  assert.equal(data.topStaff[0].name, 'extras-employee'); assert.equal(typeof data.insight, 'string');
  assert.equal((await api('/owner/reports?days=9')).status, 400);
});

test('attention lists pending requests and read marker clears unread state', async () => {
  const first = (await api('/owner/attention')).body.data;
  assert.ok(first.items.some(item => item.kind === 'request' && item.link.source === 'employee'));
  assert.ok(first.unreadCount > 0);
  assert.equal((await api('/owner/attention/read', owner, 'post')).status, 200);
  assert.equal((await api('/owner/attention')).body.data.unreadCount, 0);
});

test('activity feed is scoped and supports read markers', async () => {
  const data = (await api('/owner/activity')).body.data;
  assert.ok(data.items.some(item => item.kind === 'booking'));
  assert.ok(!JSON.stringify(data).includes('Foreign'));
  await api('/owner/activity/read', owner, 'post');
  assert.equal((await api('/owner/activity')).body.data.unreadCount, 0);
});

test('settings have defaults, accept valid partial updates and reject unknown values', async () => {
  const initial = await api('/settings', employee);
  assert.equal(initial.status, 200); assert.equal(initial.body.data.preferences.defaultScheduleView, 'month');
  const updated = await api('/settings', employee, 'put').send({ appearance: { theme: 'light' }, security: { autoLock: '1m' } });
  assert.equal(updated.status, 200); assert.equal(updated.body.data.appearance.theme, 'light'); assert.equal(updated.body.data.security.autoLock, '1m');
  assert.equal((await api('/settings', employee, 'put').send({ appearance: { theme: 'neon' } })).status, 400);
  assert.equal((await api('/settings', employee, 'put').send({ billing: { plan: 'free' } })).status, 400);
  assert.equal((await api('/settings', owner)).body.data.appearance.theme, 'dark');
});

test('bug reports validate content, filter diagnostics and verify attachments', async () => {
  assert.equal((await api('/bug-reports', employee, 'post').send({ category: 'other', description: 'short' })).status, 400);
  assert.equal((await api('/bug-reports', employee, 'post').field('category', 'display').field('description', 'The calendar overlaps the bottom bar.').attach('attachment', Buffer.from('not an image'), { filename: 'x.png', contentType: 'image/png' })).status, 400);
  const created = await api('/bug-reports', employee, 'post').field('category', 'display').field('description', 'The calendar overlaps the bottom bar.').field('diagnostics', JSON.stringify({ platform: 'android', token: 'secret-value' })).attach('attachment', png, { filename: 'shot.png', contentType: 'image/png' });
  assert.equal(created.status, 201, JSON.stringify(created.body)); assert.match(created.body.data.reference, /^BUG-/);
  const stored = await MobileBugReport.findById(created.body.data.id).lean();
  assert.deepEqual(stored.diagnostics, { platform: 'android' }); assert.equal(stored.experience, 'employee');
  const list = (await api('/bug-reports', employee)).body.data.reports;
  assert.equal(list.length, 1); assert.equal((await api('/bug-reports', owner)).body.data.reports.length, 0);
});

test('help articles and support requests work for both roles and stay private', async () => {
  const articles = await api('/help/articles', employee);
  assert.equal(articles.status, 200); assert.ok(articles.body.data.articles.length > 0);
  const detail = await api(`/help/articles/${articles.body.data.articles[0].id}`, employee);
  assert.equal(detail.status, 200); assert.ok(detail.body.data.body.length > 0);
  assert.equal((await api('/help/tickets', employee, 'post').send({ subject: '', description: 'x' })).status, 400);
  const created = await api('/help/tickets', employee, 'post').send({ subject: 'Clock-in button', description: 'It does nothing on my phone.', type: 'technical_issue' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal((await api('/help/tickets', employee)).body.data.tickets.length, 1);
  assert.equal((await api('/help/tickets', owner)).body.data.tickets.length, 0);
  assert.equal((await api(`/help/tickets/${created.body.data.id}`, owner)).status, 404);
  assert.equal((await api(`/help/tickets/${created.body.data.id}/reply`, employee, 'post').send({ message: 'Still broken.' })).status, 200);
  assert.equal((await api(`/help/tickets/${created.body.data.id}`, employee)).body.data.replies.length, 2);
});
