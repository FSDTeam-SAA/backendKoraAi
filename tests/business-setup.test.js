import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import User from '../model/user.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { BusinessSetup } from '../model/businessSetup.model.js';
import { OwnerSettings } from '../model/businessOwnerSettings.model.js';
import { protect } from '../middleware/auth.middleware.js';
import router from '../route/businessSetup.route.js';
let db, app, owner, token, otherToken, staffToken, revision = 0;
const secret = process.env.JWT_ACCESS_SECRET, gemini = process.env.GEMINI_API_KEY;
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'isolated-business-setup-tests-secret'; process.env.GEMINI_API_KEY = '';
  db = await MongoMemoryServer.create(); await mongoose.connect(db.getUri()); await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  owner = await User.create({ name: 'Setup Owner', email: 'setup-owner@example.invalid', password: 'test-password', role: 'business_owner' });
  const other = await User.create({ name: 'Other Owner', email: 'setup-other@example.invalid', password: 'test-password', role: 'business_owner' });
  const staff = await User.create({ name: 'Staff', email: 'setup-staff@example.invalid', password: 'test-password', role: 'employee' });
  const sign = user => jwt.sign({ _id: String(user._id), tokenVersion: 0 }, process.env.JWT_ACCESS_SECRET); token = sign(owner); otherToken = sign(other); staffToken = sign(staff);
  app = express(); app.use(express.json()); app.use('/setup', protect, router); app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
}, { timeout: 120000 });
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); for (const [key, value] of [['JWT_ACCESS_SECRET', secret], ['GEMINI_API_KEY', gemini]]) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
const get = (bearer = token) => request(app).get('/setup').set('Authorization', `Bearer ${bearer}`);
const post = (path, body = {}) => request(app).post(`/setup${path}`).set('Authorization', `Bearer ${token}`).send(body);
async function save(section, values, step = 3) { const response = await request(app).put('/setup').set('Authorization', `Bearer ${token}`).send({ revision, step, section, values }); if (response.status === 200) revision = response.body.data.revision; return response; }
test('setup begins empty and completion requires actual required configuration', async () => { const response = await get(); assert.equal(response.status, 200); assert.equal(response.body.data.setup.revision, 0); assert.equal(response.body.data.facts.organization, null); assert.equal((await post('/complete')).status, 409); assert.equal((await get(staffToken)).status, 403); });

test('welcome-only progress retains sections and older records without sections remain readable', async () => {
  const saved = await save(undefined, undefined, 1);
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const persisted = await BusinessSetup.collection.findOne({ owner_id: owner._id });
  assert.deepEqual(persisted.sections, {});
  assert.deepEqual((await get()).body.data.setup.sections, {});

  // Simulate a record written before empty sections were retained by Mongoose.
  await BusinessSetup.collection.updateOne({ owner_id: owner._id }, { $unset: { sections: '' } });
  const legacy = await get();
  assert.equal(legacy.status, 200);
  assert.deepEqual(legacy.body.data.setup.sections, {});
  assert.equal(legacy.body.data.setup.revision, revision);
  assert.equal(legacy.body.data.setup.step, 1);
});
test('identity creates only the owner organization and revision conflicts are rejected', async () => {
  const response = await save('identity', { name: 'Our business', industry: 'Services', country: 'Bangladesh', website: 'https://example.invalid', description: 'Owner-approved business identity.' }); assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(await NvOrganization.countDocuments({ owner_id: owner._id }), 1); assert.equal((await get(otherToken)).body.data.facts.organization, null); assert.equal((await get(otherToken)).body.data.setup.revision, 0);
  assert.equal((await request(app).put('/setup').set('Authorization', `Bearer ${token}`).send({ revision: 0, step: 4 })).status, 409);
  assert.equal((await save('identity', { name: 'Changed', owner_id: 'foreign' })).status, 400); assert.equal((await save('model', { modes: ['made-up'] })).status, 400);
});
test('availability and approval preferences persist and readiness never activates providers', async () => {
  assert.equal((await save('availability', { timezone: 'Invalid/Timezone', start: '09:00', end: '18:00', weekdays: ['Monday'], buffer: 10 })).status, 400);
  assert.equal((await save('model', { modes: ['Online appointments'], bookingApproval: true }, 7)).status, 200);
  assert.equal((await save('availability', { timezone: 'Asia/Dhaka', start: '09:00', end: '18:00', weekdays: ['Monday', 'Tuesday'], buffer: 10 }, 8)).status, 200);
  assert.equal((await save('team', { solo: true }, 10)).status, 200);
  assert.equal((await save('authority', { bookings: true, payments: true, messages: true, instructions: 'Keep answers concise.' }, 11)).status, 200);
  const prefs = await OwnerSettings.findOne({ owner_id: owner._id }).lean(); assert.equal(prefs.sections.assistant.instructions, 'Keep answers concise.');
  const check = await post('/check'); assert.equal(check.body.data.providerTested, false); assert.ok(check.body.data.checks.filter(row => row.required).every(row => row.passed)); assert.equal(check.body.data.checks.find(row => row.key === 'channels').passed, false);
  const complete = await post('/complete'); assert.equal(complete.status, 200, JSON.stringify(complete.body)); assert.equal(complete.body.data.channelsActivated, false);
  assert.equal((await BusinessSetup.findOne({ owner_id: owner._id })).step, 16); assert.equal((await NvOrganization.findOne({ owner_id: owner._id })).aiAgents.length, 0);
});
test('unavailable AI analysis returns an error instead of a fabricated business summary', async () => { const response = await post('/analyze', { content: 'This business provides appointments and local customer services from Monday to Friday.' }); assert.equal(response.status, 503); });

test('initialization repairs a registered legacy owner once and ignores foreign tenant fields', async () => {
  const legacy = await User.create({ name: 'Legacy Owner', businessName: 'Registered studio', email: 'legacy-setup@example.invalid', password: 'test-password', role: 'business_owner' });
  const bearer = jwt.sign({ _id: String(legacy._id), tokenVersion: 0 }, process.env.JWT_ACCESS_SECRET);
  const initialize = () => request(app).post('/setup/initialize').set('Authorization', `Bearer ${bearer}`).send({ org_id: 'foreign', name: 'Untrusted name', status: 'active' });
  const responses = await Promise.all([initialize(), initialize()]);
  for (const response of responses) { assert.equal(response.status, 200, JSON.stringify(response.body)); assert.equal(response.body.data.requiresIdentity, false); }
  assert.equal(await NvOrganization.countDocuments({ owner_id: legacy._id }), 1);
  const org = await NvOrganization.findOne({ owner_id: legacy._id });
  assert.equal(org.name, 'Registered studio'); assert.equal(org.status, 'onboarding');
  org.name = 'Confirmed studio'; await org.save();
  await initialize(); assert.equal((await NvOrganization.findById(org._id)).name, 'Confirmed studio');
  org.status = 'suspended'; await org.save();
  assert.equal((await initialize()).status, 403);
  assert.equal(await NvOrganization.countDocuments({ owner_id: legacy._id }), 1);
  assert.equal((await request(app).post('/setup/initialize').set('Authorization', `Bearer ${staffToken}`)).status, 403);
  const unnamed = await request(app).post('/setup/initialize').set('Authorization', `Bearer ${otherToken}`);
  assert.equal(unnamed.body.data.requiresIdentity, true);
});
