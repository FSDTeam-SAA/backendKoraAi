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
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { NvBusinessTask } from '../model/novyaBusiness.model.js';
import { BusinessTaskDetail } from '../model/businessOperations.model.js';

let db, app, owner, otherOwner, employee, teammate, org, foreign, own, legacy, other, hidden, task;
const secret = process.env.JWT_ACCESS_SECRET;
const permissions = ['calendar.read', 'tasks.read'];
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'business-mobile-fixture-secret';
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
  const user = (name, role) => User.create({ name, role, email: `${name}@example.invalid`, password: 'test-password', timezone: 'Asia/Dhaka', verificationInfo: { verified: true } });
  owner = await user('mobile-owner', 'business_owner'); otherOwner = await user('foreign-owner', 'business_owner'); employee = await user('employee', 'employee'); teammate = await user('teammate', 'employee');
  org = await NvOrganization.create({ org_code: 'BM-OWN', name: 'Own Studio', owner_id: owner._id, status: 'active', locations: [{ name: 'Allowed' }, { name: 'Restricted' }] });
  foreign = await NvOrganization.create({ org_code: 'BM-FOREIGN', name: 'Foreign Studio', owner_id: otherOwner._id, status: 'active', locations: [{ name: 'Foreign' }] });
  await Employee.create({ userId: employee._id, owner_id: owner._id, koraGoAccess: true });
  await Employee.create({ userId: teammate._id, owner_id: owner._id, koraGoAccess: true });
  await NvMembership.create({ org_id: org._id, user_id: employee._id, status: 'active', role: 'employee', permissions, locationIds: [String(org.locations[0]._id)] });
  const appointment = patch => Appointment.create({ employee: employee._id, createdBy: owner._id, org_id: org._id, title: 'Sensitive client name', service: 'Haircut', appointmentDate: new Date('2026-11-23T00:00:00Z'), startTime: '10:00', endTime: '11:00', startsAt: new Date('2026-11-23T04:00:00Z'), endsAt: new Date('2026-11-23T05:00:00Z'), status: 'upcoming', location: String(org.locations[0]._id), bookingNotes: 'Private customer notes', client: otherOwner._id, ...patch });
  own = await appointment({});
  legacy = await appointment({ org_id: null, startsAt: null, endsAt: null, startTime: '12:00', endTime: '13:00' });
  other = await appointment({ employee: teammate._id });
  hidden = await appointment({ startTime: '14:00', endTime: '15:00', startsAt: new Date('2026-11-23T08:00:00Z'), endsAt: new Date('2026-11-23T09:00:00Z'), location: String(org.locations[1]._id) });
  await appointment({ startTime: '16:00', endTime: '17:00', org_id: foreign._id, createdBy: otherOwner._id, location: String(foreign.locations[0]._id) });
  task = await NvBusinessTask.create({ org_id: org._id, assignee_id: employee._id, title: 'Own follow-up', description: 'Assigned task detail', location_id: String(org.locations[0]._id) });
  await NvBusinessTask.create({ org_id: org._id, assignee_id: teammate._id, title: 'Other task' });
  await NvBusinessTask.create({ org_id: foreign._id, assignee_id: employee._id, title: 'Foreign task' });
  await NvBusinessTask.create({ org_id: org._id, assignee_id: employee._id, title: 'Restricted task', location_id: String(org.locations[1]._id) });
  app = express(); app.use(express.json()); app.use('/mobile', protect, router); app.use((e, _req, res, _next) => res.status(e.statusCode || 500).json({ message: e.message }));
}, { timeout: 180000 });
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); if (secret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = secret; });
function api(path, actor = employee, orgId = org._id, method = 'get') {
  const token = jwt.sign({ _id: String(actor._id), tokenVersion: 0 }, process.env.JWT_ACCESS_SECRET);
  return request(app)[method](`/mobile${path}`).set('Authorization', `Bearer ${token}`).set('x-organization-id', String(orgId));
}
test('home contains assigned canonical and normalized legacy work without customer disclosure', async () => {
  const response = await api('/home?date=2026-11-23');
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.headers['cache-control'], 'no-store');
  const data = response.body.data;
  assert.equal(data.appointments.length, 2); assert.equal(data.appointments[0].startTime, '10:00'); assert.equal(data.appointments[1].startTime, '12:00');
  assert.equal(data.timezone, 'Asia/Dhaka'); assert.equal(data.tasks.length, 1);
  assert.equal(data.tasks[0].title, 'Own follow-up');
  assert.ok(data.appointments.every(a => a.customer === null));
  assert.ok(!JSON.stringify(data).includes('Sensitive client')); assert.ok(!JSON.stringify(data).includes('Private customer'));
});
test('tenant, employee assignment and location boundaries apply to lists and direct IDs', async () => {
  assert.equal((await api('/home', employee, foreign._id)).status, 403);
  assert.equal((await api(`/appointments/${other._id}`)).status, 404);
  assert.equal((await api(`/appointments/${hidden._id}`)).status, 404);
  assert.equal((await api(`/schedule?from=2026-11-23&to=2026-11-23&staffId=${teammate._id}`)).status, 403);
  assert.equal((await api(`/home?locationId=${org.locations[1]._id}`)).status, 403);
  const response = await api('/schedule?from=2026-11-23&to=2026-11-23', owner);
  assert.equal(response.body.data.appointments.length, 4);
});
test('schedule validates date bounds and exposes customer context only with explicit grant', async () => {
  assert.equal((await api('/schedule?from=2026-02-30&to=2026-03-01')).status, 400);
  assert.equal((await api('/schedule?from=2026-01-01&to=2026-12-31')).status, 400);
  assert.equal((await api('/schedule?from=2026-11-24&to=2026-11-23')).status, 400);
  const before = await api(`/appointments/${own._id}`); assert.equal(before.body.data.notes, undefined);
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { permissions: [...permissions, 'customers.read'] } });
  const after = await api(`/appointments/${own._id}`); assert.equal(after.body.data.customer, otherOwner.name); assert.equal(after.body.data.notes, 'Private customer notes');
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { permissions } });
});
test('read permission removal and mobile access revocation take effect on every request', async () => {
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { permissions: ['tasks.read'] } });
  assert.equal((await api('/schedule')).status, 403);
  const response = await api('/home?date=2026-11-23'); assert.equal(response.body.data.capabilities.calendar, false); assert.deepEqual(response.body.data.appointments, []);
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { permissions, status: 'revoked' } });
  assert.equal((await api('/home')).status, 403);
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { status: 'active' } });
  await Employee.updateOne({ userId: employee._id }, { $set: { koraGoAccess: false } });
  assert.equal((await api('/home')).status, 403);
  await Employee.updateOne({ userId: employee._id }, { $set: { koraGoAccess: true } });
});
test('mobile task writes cannot bypass the canonical task workflow', async () => {
  let payload = { status: 'completed', expectedVersion: 0 };
  assert.equal((await api(`/tasks/${task._id}`, employee, org._id, 'patch').send(payload)).status, 403);
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { permissions: [...permissions, 'tasks.write'] } });
  await BusinessTaskDetail.create({ org_id: org._id, task_id: task._id, checklist: [{ title: 'Required check', completed: false }] });
  const view = (await api(`/tasks/${task._id}`)).body.data;
  payload = { action: 'status', status: 'completed', expectedRevision: view.revision, operationId: 'blocked-complete-001' };
  assert.equal((await api(`/tasks/${task._id}`, owner)).status, 404);
  assert.equal((await api(`/tasks/${task._id}`, owner, org._id, 'patch').send(payload)).status, 404);
  assert.equal((await api(`/tasks/${task._id}`, employee, org._id, 'patch').send(payload)).status, 409);
  const unchanged = await NvBusinessTask.findById(task._id);
  assert.equal(unchanged.history.length, 0); assert.equal(unchanged.status, 'open');
});
test('ambiguous legacy ownership is excluded once an owner has multiple organizations', async () => {
  await Appointment.create({ employee: employee._id, createdBy: owner._id, title: 'Old record', service: 'Haircut', appointmentDate: new Date('2026-11-23T00:00:00Z'), startTime: '25:99', endTime: '26:00', location: String(org.locations[0]._id) });
  const issue = await api('/schedule?from=2026-11-23&to=2026-11-23');
  assert.equal(issue.status, 200); assert.equal(issue.body.data.appointments.filter(a => a.timeUnavailable).length, 1);
  await NvOrganization.create({ org_code: 'BM-SECOND', name: 'Second studio', owner_id: owner._id, status: 'active' });
  const response = await api('/schedule?from=2026-11-23&to=2026-11-23');
  assert.equal(response.status, 200); assert.deepEqual(response.body.data.appointments.map(a => a.id), [String(own._id)]);
});
