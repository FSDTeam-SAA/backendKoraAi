import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import nodemailer from 'nodemailer';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import KoraGo from '../model/koraGo.model.js';
import services from '../route/service.route.js';
import mobile from '../route/koraGo.route.js';

let db, app, owner, other, employee, foreignEmployee, foreignAccess, token, otherToken;
const keys = ['JWT_ACCESS_SECRET', 'SMTP_USER', 'SMTP_PASS', 'KORA_GO_APP_STORE_URL', 'KORA_GO_PLAY_STORE_URL'];
const original = Object.fromEntries(keys.map(key => [key, process.env[key]]));
const transport = nodemailer.createTransport;
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'isolated-business-tools-secret'; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;
  db = await MongoMemoryServer.create(); await mongoose.connect(db.getUri());
  const makeUser = (name, role = 'business_owner') => User.create({ name, email: `${name.toLowerCase()}@example.invalid`, password: 'test-password', role });
  owner = await makeUser('ToolsOwner'); other = await makeUser('ToolsOther');
  const staff = await makeUser('ToolsStaff', 'employee'), foreign = await makeUser('ToolsForeign', 'employee');
  employee = await Employee.create({ userId: staff._id, owner_id: owner._id, position: 'Stylist' });
  foreignEmployee = await Employee.create({ userId: foreign._id, owner_id: other._id, position: 'Stylist' });
  foreignAccess = await KoraGo.create({ owner_id: other._id, old_employee_id: foreign._id, status: 'active', lastActive: new Date() });
  const sign = user => jwt.sign({ _id: String(user._id), tokenVersion: 0 }, process.env.JWT_ACCESS_SECRET);
  token = sign(owner); otherToken = sign(other);
  app = express(); app.use(express.json()); app.use('/services', services); app.use('/kora-go', mobile); app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
}, { timeout: 120000 });
after(async () => { nodemailer.createTransport = transport; await mongoose.disconnect(); await db?.stop(); for (const key of keys) { if (original[key] === undefined) delete process.env[key]; else process.env[key] = original[key]; } });
const call = (method, path, body, bearer = token) => { const req = request(app)[method](path).set('Authorization', `Bearer ${bearer}`); return body === undefined ? req : req.send(body); };

test('service catalog supports free services, status/search filters, editing and scoped deletion', async () => {
  const created = await call('post', '/services', { name: 'Initial consultation', description: 'A short introduction.', duration: 15, price: 0, isActive: true });
  assert.equal(created.status, 201, JSON.stringify(created.body)); const id = created.body.data._id;
  const listed = await call('get', '/services?search=consultation&isActive=true&page=1&limit=12');
  assert.equal(listed.body.meta.total, 1); assert.equal(listed.body.data[0].price, 0);
  assert.equal((await call('get', '/services', undefined, otherToken)).body.data.length, 0);
  assert.equal((await call('put', `/services/${id}`, { price: 25, isActive: false })).status, 200);
  assert.equal((await call('get', '/services?isActive=true')).body.data.length, 0);
  assert.equal((await call('get', '/services?isActive=false')).body.data[0].price, 25);
  assert.equal((await call('delete', `/services/${id}`, undefined, otherToken)).status, 403);
  assert.equal((await call('delete', `/services/${id}`)).status, 200);
});

test('mobile invitations and access updates cannot target another owner employees or access records', async () => {
  assert.equal((await call('post', '/kora-go/invite', { employee_id: String(foreignEmployee._id) })).status, 404);
  assert.equal((await call('patch', `/kora-go/${foreignAccess._id}/access`, { status: 'disabled' })).status, 404);
  assert.equal((await KoraGo.findById(foreignAccess._id)).status, 'active');
  assert.equal(await KoraGo.countDocuments({ owner_id: owner._id }), 0);
});

test('failed invitation delivery disables the record and allows retry without leaving a usable token', async () => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await call('post', '/kora-go/invite', { employee_id: String(employee._id) });
    assert.equal(response.status, 503, JSON.stringify(response.body));
    const entry = await KoraGo.findOne({ owner_id: owner._id });
    assert.equal(entry.status, 'disabled'); assert.equal(entry.inviteToken, null); assert.equal(entry.inviteTokenExpiry, null);
    assert.equal((await Employee.findById(employee._id)).koraGoAccess, false);
  }
  assert.equal(await KoraGo.countDocuments({ owner_id: owner._id }), 1);
});

test('acknowledged invitation delivery and enable/disable actions update only the owned employee', async () => {
  process.env.SMTP_USER = 'test@example.invalid'; process.env.SMTP_PASS = 'isolated-test';
  let delivered = 0; nodemailer.createTransport = () => ({ sendMail: async () => { delivered++; return { accepted: ['test@example.invalid'] }; } });
  const invited = await call('post', '/kora-go/invite', { employee_id: String(employee._id) });
  assert.equal(invited.status, 200, JSON.stringify(invited.body)); assert.equal(delivered, 1);
  const entry = await KoraGo.findOne({ owner_id: owner._id });
  assert.equal((await call('patch', `/kora-go/${entry._id}/access`, { status: 'active' })).status, 200);
  assert.equal((await Employee.findById(employee._id)).koraGoAccess, true);
  assert.equal((await call('patch', `/kora-go/${entry._id}/access`, { status: 'disabled' })).status, 200);
  assert.equal((await Employee.findById(employee._id)).koraGoAccess, false);
  assert.equal((await KoraGo.findById(foreignAccess._id)).status, 'active');
});

test('app activity is tenant scoped and download buttons receive only valid configured store URLs', async () => {
  const recent = await call('get', '/kora-go/live-activity');
  assert.equal(recent.body.data.activeInLastHour, 0); assert.equal(recent.body.data.activeInLastWeek, 0); assert.deepEqual(recent.body.data.currentlyActive, []);
  process.env.KORA_GO_APP_STORE_URL = 'https://apps.apple.com/app/id123456';
  process.env.KORA_GO_PLAY_STORE_URL = 'javascript:alert(1)';
  const settings = await call('get', '/kora-go/settings');
  assert.equal(settings.body.data.appConfig.downloadLinks.ios, 'https://apps.apple.com/app/id123456');
  assert.equal(settings.body.data.appConfig.downloadLinks.android, null);
  process.env.KORA_GO_APP_STORE_URL = 'https://apps.apple.com@evil.invalid/app';
  assert.equal((await call('get', '/kora-go/settings')).body.data.appConfig.downloadLinks.ios, null);
});
