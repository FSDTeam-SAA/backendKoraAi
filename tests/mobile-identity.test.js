import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import auth from '../route/auth.route.js';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { NvRole, NvTeamMember } from '../model/novyaTeam.model.js';
import { NvAuthSession } from '../model/salesExperience.model.js';

let db, app, owner, employee, org;
const previous = { access: process.env.JWT_ACCESS_SECRET, refresh: process.env.JWT_REFRESH_SECRET };
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'mobile-test-access-secret';
  process.env.JWT_REFRESH_SECRET = 'mobile-test-refresh-secret';
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(m => m.init()));
  owner = await User.create({ name: 'Owner', email: 'mobile-owner@example.invalid', password: 'test-password', role: 'business_owner', verificationInfo: { verified: true } });
  employee = await User.create({ name: 'Employee', email: 'mobile-employee@example.invalid', password: 'test-password', role: 'employee', verificationInfo: { verified: true } });
  org = await NvOrganization.create({ org_code: 'MOBILE-ORG', name: 'Mobile Studio', owner_id: owner._id, status: 'active', locations: [{ name: 'Allowed' }, { name: 'Other' }] });
  await Employee.create({ userId: employee._id, owner_id: owner._id, koraGoAccess: true });
  await NvMembership.create({ user_id: employee._id, org_id: org._id, status: 'active', role: 'employee', permissions: ['calendar.read'], locationIds: [String(org.locations[0]._id)] });
  app = express(); app.use(express.json()); app.use('/auth', auth);
  app.use((e, _req, res, _next) => res.status(e.statusCode || 500).json({ success: false, message: e.message }));
}, { timeout: 180000 });
after(async () => {
  await mongoose.disconnect(); if (db) await db.stop();
  for (const [key, value] of Object.entries({ JWT_ACCESS_SECRET: previous.access, JWT_REFRESH_SECRET: previous.refresh })) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
});
async function login(user = owner) {
  const response = await request(app).post('/auth/login').send({ email: user.email, password: 'test-password' });
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return response.body.data;
}
const context = token => request(app).get('/auth/mobile/context').set('Authorization', `Bearer ${token}`);
const refresh = token => request(app).post('/auth/refresh').send({ refreshToken: token });

test('mobile login rejects wrong credentials and context requires authentication', async () => {
  assert.equal((await request(app).post('/auth/login').send({})).status, 400);
  assert.equal((await request(app).post('/auth/login').send({ email: owner.email, password: 'wrong' })).status, 403);
  assert.equal((await request(app).get('/auth/mobile/context')).status, 401);
});
test('routine authenticated context checks do not consume password-attempt limits', async () => {
  const data = await login();
  for (let index = 0; index < 12; index++) assert.equal((await context(data.accessToken)).status, 200);
});
test('server derives customer identity and limits employee organization/location projections', async () => {
  const data = await login(employee);
  const result = await context(data.accessToken);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.product, 'kora_go');
  assert.equal(result.body.data.organizations[0].experience, 'employee');
  assert.deepEqual(result.body.data.organizations[0].permissions, ['calendar.read']);
  assert.equal(result.body.data.organizations[0].locations.length, 1);
  assert.equal(result.headers['cache-control'], 'no-store');
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { status: 'revoked' } });
  assert.equal((await context(data.accessToken)).status, 403);
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { status: 'active' } });
  await Employee.updateOne({ userId: employee._id }, { $set: { koraGoAccess: false } });
  assert.equal((await context(data.accessToken)).status, 403);
  await Employee.updateOne({ userId: employee._id }, { $set: { koraGoAccess: true } });
});
test('expired membership and suspended organizations cannot open mobile', async () => {
  const data = await login(employee);
  await NvMembership.updateOne({ user_id: employee._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await context(data.accessToken)).status, 403);
  await NvMembership.updateOne({ user_id: employee._id }, { $unset: { expiresAt: 1 } });
  await NvOrganization.updateOne({ _id: org._id }, { $set: { status: 'suspended' } });
  assert.equal((await context(data.accessToken)).status, 403);
  await NvOrganization.updateOne({ _id: org._id }, { $set: { status: 'active' } });
});
test('refresh rotates once, preserves fresh-auth age and rejects access tokens and replay', async () => {
  const original = await login();
  const result = await refresh(original.refreshToken);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  assert.notEqual(result.body.data.refreshToken, original.refreshToken);
  assert.equal(jwt.decode(result.body.data.accessToken).auth_time, jwt.decode(original.accessToken).auth_time);
  assert.equal((await context(result.body.data.accessToken)).status, 200);
  assert.equal((await refresh(original.refreshToken)).status, 401);
  assert.equal((await refresh(original.accessToken)).status, 401);
  assert.equal((await refresh('invalid')).status, 401);
});
test('concurrent refresh claims only one token and logout revokes that session', async () => {
  const data = await login();
  const responses = await Promise.all([refresh(data.refreshToken), refresh(data.refreshToken)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 401]);
  const tokens = responses.find(r => r.status === 200).body.data;
  const logout = await request(app).post('/auth/mobile/logout').set('Authorization', `Bearer ${tokens.accessToken}`).send({});
  assert.equal(logout.status, 200);
  assert.equal((await context(tokens.accessToken)).status, 401);
  assert.equal((await refresh(tokens.refreshToken)).status, 401);
});
test('password-version change, blocked users and expired sessions prevent refresh', async () => {
  let data = await login();
  await User.updateOne({ _id: owner._id }, { $inc: { tokenVersion: 1 } });
  assert.equal((await refresh(data.refreshToken)).status, 401);
  data = await login();
  await User.updateOne({ _id: owner._id }, { $set: { isBlocked: true } });
  assert.equal((await refresh(data.refreshToken)).status, 401);
  await User.updateOne({ _id: owner._id }, { $set: { isBlocked: false } });
  await NvAuthSession.updateOne({ _id: jwt.decode(data.refreshToken).sid }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  assert.equal((await refresh(data.refreshToken)).status, 401);
});
test('internal staff derive their NOVYA role and cannot fall into customer employee shell', async () => {
  const user = await User.create({ name: 'Developer', email: 'mobile-dev@example.invalid', password: 'test-password', role: 'admin', verificationInfo: { verified: true } });
  const role = await NvRole.create({ name: 'Developer', slug: 'developer', permissions: ['devops.read', 'learn.read'] });
  const member = await NvTeamMember.create({ user_id: user._id, role_id: role._id, name: user.name, email: user.email, status: 'active' });
  const data = await login(user);
  const result = await context(data.accessToken);
  assert.equal(result.status, 200);
  assert.equal(result.body.data.product, 'novya_go');
  assert.equal(result.body.data.experience, 'developer');
  assert.deepEqual(result.body.data.organizations, []);
  await NvTeamMember.updateOne({ _id: member._id }, { $set: { status: 'offboarded' } });
  assert.equal((await context(data.accessToken)).status, 403);
});
