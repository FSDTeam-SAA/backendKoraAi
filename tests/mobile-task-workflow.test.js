import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { protect } from '../middleware/auth.middleware.js';
import operations from '../route/businessOperations.route.js';
import mobile from '../route/novyaBusinessMobile.route.js';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { NvBusinessTask } from '../model/novyaBusiness.model.js';
import { BusinessTaskDetail } from '../model/businessOperations.model.js';
import { BusinessTaskOperation } from '../utils/businessTaskWorkflow.js';

let db, app, owner, employee, org, work, dependency;
const previousSecret = process.env.JWT_ACCESS_SECRET;
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'mobile-task-workflow-tests-secret';
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
  owner = await User.create({ name: 'Owner', email: 'task-owner@example.invalid', password: 'test-password', role: 'business_owner', verificationInfo: { verified: true } });
  employee = await User.create({ name: 'Employee', email: 'task-employee@example.invalid', password: 'test-password', role: 'employee', verificationInfo: { verified: true } });
  org = await NvOrganization.create({ org_code: 'TASK-WORKFLOW', name: 'Task studio', owner_id: owner._id, status: 'active' });
  await Employee.create({ userId: employee._id, owner_id: owner._id, koraGoAccess: true });
  await NvMembership.create({ org_id: org._id, user_id: employee._id, role: 'employee', status: 'active', permissions: ['tasks.read', 'tasks.write'] });
  app = express(); app.use(express.json()); app.use('/operations', protect, operations); app.use('/mobile', protect, mobile);
  app.use((e, _req, res, _next) => res.status(e.statusCode || 500).json({ message: e.message }));
}, { timeout: 180000 });
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = previousSecret; });
const token = actor => jwt.sign({ _id: String(actor._id), tokenVersion: 0, auth_time: Math.floor(Date.now() / 1000) }, process.env.JWT_ACCESS_SECRET);
const ownerApi = (method, path, body) => request(app)[method](`/operations${path}`).set('Authorization', `Bearer ${token(owner)}`).send(body);
const mobileApi = (method, path, body, actor = employee) => request(app)[method](`/mobile${path}`).set('Authorization', `Bearer ${token(actor)}`).set('x-organization-id', String(org._id)).send(body);
async function createTask(body) { const result = await ownerApi('post', '/tasks', { title: 'Task', assignee_id: String(employee._id), ...body }); assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body.data; }
async function view(id) { const result = await mobileApi('get', `/tasks/${id}`); assert.equal(result.status, 200, JSON.stringify(result.body)); return result.body.data; }
const mutate = (id, task, operationId, action) => mobileApi('patch', `/tasks/${id}`, { expectedRevision: task.revision, operationId, ...action });

test('mobile completion uses canonical checklist/dependency rules and rejects stale edits', async () => {
  dependency = await createTask({ title: 'Private dependency', assignee_id: String(owner._id) });
  work = await createTask({ title: 'Weekly work', repeat: 'weekly', dueAt: '2026-11-23T10:00:00Z', dependsOn: [dependency._id], checklist: [{ title: 'Review totals' }] });
  let task = await view(work._id);
  assert.equal(task.remainingDependencies, 1); assert.equal(task.remainingChecklist, 1);
  assert.ok(!JSON.stringify(task).includes('Private dependency')); assert.ok(!task.actions.includes('completed'));
  const blocked = await mutate(work._id, task, 'blocked-complete-001', { action: 'status', status: 'completed' }); assert.equal(blocked.status, 409);
  const checked = await mutate(work._id, task, 'checklist-update-001', { action: 'checklist', itemId: task.checklist[0].id, completed: true, reason: 'Reviewed in person' });
  assert.equal(checked.status, 200, JSON.stringify(checked.body)); assert.equal(checked.body.data.task.checklist[0].completed, true);
  const recorded = (await NvBusinessTask.findById(work._id)).history.at(-1);
  assert.match(recorded.reason, /Review totals/); assert.match(recorded.reason, /Reviewed in person/);
  assert.equal((await mutate(work._id, task, 'stale-status-edit-001', { action: 'status', status: 'in_progress' })).status, 409);
  task = await view(work._id);
  assert.equal((await mutate(work._id, task, 'blocked-dependency-01', { action: 'status', status: 'completed' })).status, 409);
  assert.equal((await ownerApi('post', `/tasks/${dependency._id}/status`, { status: 'completed' })).status, 200);
  task = await view(work._id); assert.ok(task.actions.includes('completed'));
});
test('concurrent completion and replay create exactly one recurring occurrence', async () => {
  const task = await view(work._id), payload = { action: 'status', status: 'completed', expectedRevision: task.revision, operationId: 'concurrent-completion-01' };
  const results = await Promise.all([mobileApi('patch', `/tasks/${work._id}`, payload), mobileApi('patch', `/tasks/${work._id}`, payload)]);
  assert.deepEqual(results.map(r => r.status), [200, 200], JSON.stringify(results.map(r => r.body)));
  assert.ok(results.some(r => r.body.data.replayed));
  assert.equal(await NvBusinessTask.countDocuments({ org_id: org._id, title: 'Weekly work', source: 'recurring' }), 1);
  const next = await NvBusinessTask.findOne({ title: 'Weekly work', source: 'recurring' }); assert.equal(next.dueAt.toISOString(), '2026-11-30T10:00:00.000Z');
  assert.equal((await BusinessTaskDetail.findOne({ task_id: next._id })).checklist[0].completed, false);
  assert.equal((await NvBusinessTask.findById(work._id)).history.filter(h => h.status === 'completed').length, 1);
  assert.equal(await BusinessTaskOperation.countDocuments({ operationId: payload.operationId }), 1);
  const completedList = await mobileApi('get', '/tasks?status=completed&page=1&limit=1');
  assert.equal(completedList.status, 200); assert.equal(completedList.body.data.tasks[0].id, String(work._id));
  assert.equal((await mobileApi('get', '/tasks?status=forged')).status, 400);
  assert.equal((await mobileApi('patch', `/tasks/${work._id}`, { ...payload, status: 'open' })).status, 409);
  const reopened = await mutate(work._id, await view(work._id), 'reopen-weekly-task-01', { action: 'status', status: 'open' }); assert.equal(reopened.status, 200);
  const replay = await mobileApi('patch', `/tasks/${work._id}`, payload); assert.equal(replay.status, 200); assert.equal(replay.body.data.task.status, 'open');
  const completeAgain = await mutate(work._id, await view(work._id), 'complete-weekly-again', { action: 'status', status: 'completed' }); assert.equal(completeAgain.status, 200);
  assert.equal(await NvBusinessTask.countDocuments({ title: 'Weekly work', source: 'recurring' }), 1);
});
test('monthly recurrence clamps end-of-month dates and replay preserves a single occurrence', async () => {
  const row = await createTask({ title: 'Month end work', repeat: 'monthly', dueAt: '2026-01-31T10:00:00Z' });
  const state = await view(row._id), action = { action: 'status', status: 'completed' };
  const response = await mutate(row._id, state, 'month-end-complete-001', action); assert.equal(response.status, 200, JSON.stringify(response.body));
  const next = await NvBusinessTask.findById(response.body.data.nextTaskId);
  assert.equal(next.dueAt.toISOString(), '2026-02-28T10:00:00.000Z');
  assert.equal((await mutate(row._id, state, 'month-end-complete-001', action)).body.data.replayed, true);
  assert.equal(await NvBusinessTask.countDocuments({ title: 'Month end work', source: 'recurring' }), 1);
});
test('simultaneous checklist edits conflict rather than losing updates', async () => {
  const row = await createTask({ title: 'Concurrent checklist', checklist: [{ title: 'First' }, { title: 'Second' }] });
  const task = await view(row._id);
  const results = await Promise.all(task.checklist.map((item, index) => mutate(row._id, task, `concurrent-check-${index}`, { action: 'checklist', itemId: item.id, completed: true })));
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal((await view(row._id)).checklist.filter(i => i.completed).length, 1);
});
test('desktop metadata changes invalidate mobile revisions; foreign items and forged authority are rejected', async () => {
  const row = await createTask({ title: 'Before edit', checklist: [{ title: 'Check' }] }), old = await view(row._id);
  const edited = await ownerApi('patch', `/tasks/${row._id}`, { title: 'After edit', assignee_id: String(employee._id), checklist: [{ title: 'Check' }] }); assert.equal(edited.status, 200);
  assert.equal((await mutate(row._id, old, 'stale-after-desktop-01', { action: 'status', status: 'completed' })).status, 409);
  const fresh = await view(row._id);
  assert.equal((await mutate(row._id, fresh, 'foreign-checklist-001', { action: 'checklist', itemId: new mongoose.Types.ObjectId(), completed: true })).status, 404);
  assert.equal((await mutate(row._id, fresh, 'forged-task-owner-001', { action: 'status', status: 'completed', assignee_id: String(owner._id) })).status, 400);
  assert.equal((await mobileApi('get', `/tasks/${row._id}`, undefined, owner)).status, 404);
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { permissions: ['tasks.read'] } });
  assert.equal((await mutate(row._id, fresh, 'read-only-task-edit-01', { action: 'status', status: 'completed' })).status, 403);
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { permissions: ['tasks.read', 'tasks.write'] } });
  const cleared = await ownerApi('patch', `/tasks/${row._id}`, { title: 'Unassigned task', assignee_id: '', dueAt: '' });
  assert.equal(cleared.status, 200); assert.equal((await mobileApi('get', `/tasks/${row._id}`)).status, 404);
  assert.equal((await NvBusinessTask.findById(row._id)).assignee_id, null);
});
