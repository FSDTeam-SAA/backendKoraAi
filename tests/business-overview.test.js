import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import Appointment from '../model/appointment.model.js';
import Customer from '../model/customer.model.js';
import Activity from '../model/activity.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvLiveEvent } from '../model/novyaLive.model.js';
import { NvConversation } from '../model/novyaKora.model.js';
import router from '../route/businessOverview.route.js';
import { protect } from '../middleware/auth.middleware.js';
import { buildOverview, dateKey, monday, occupancyForDay, shiftDay, validDay } from '../utils/businessOverview.js';

test('date-only and canonical appointments use the correct business day across midnight', () => {
  assert.equal(dateKey('2026-10-14T20:00:00Z', 'Asia/Dhaka'), '2026-10-15');
  assert.equal(monday('2026-10-18'), '2026-10-12');
  assert.equal(validDay('2026-02-30'), false);
  assert.equal(validDay('2026-10-15'), true);
  const data = buildOverview({ today: '2026-10-15', weekStart: '2026-10-12', timezone: 'Asia/Dhaka', appointments: [{ _id: 'one', appointmentDate: '2026-10-14', startsAt: '2026-10-14T20:00:00Z', endsAt: '2026-10-14T20:30:00Z', status: 'upcoming', customer: { name: 'Guest' }, employee: { name: 'Staff' } }, { _id: 'two', appointmentDate: '2026-10-15', startTime: '10:00', endTime: '11:00', status: 'cancelled' }] });
  assert.equal(data.kpis.today, 1); assert.equal(data.kpis.remaining, 1); assert.equal(data.kpis.todayChange, null);
  assert.equal(data.schedule[0].date, '2026-10-15'); assert.equal(data.schedule[0].startTime, '02:00');
});
test('occupancy merges overlaps, clips shifts and excludes cancelled bookings and days off', () => {
  const employee = { userId: 'staff', workingHours: { start: '09:00', end: '17:00' }, daysOff: ['sunday'], status: 'working' };
  const appointment = (startTime, endTime, status = 'upcoming') => ({ employee: 'staff', appointmentDate: '2026-10-15', startTime, endTime, status });
  const result = occupancyForDay([appointment('08:30', '10:00'), appointment('09:30', '11:00'), appointment('12:00', '13:00', 'cancelled'), appointment('16:30', '18:00')], [employee], '2026-10-15', 'UTC');
  assert.deepEqual(result, { percent: 31, occupiedMinutes: 150, capacityMinutes: 480 });
  assert.equal(occupancyForDay([], [employee], '2026-10-18', 'UTC').percent, null);
  assert.equal(occupancyForDay([], [], '2026-10-15', 'UTC').percent, null);
});

let db, app, owner, foreign, staff, org, foreignOrg, ownerToken, foreignToken, employeeToken;
const oldSecret = process.env.JWT_ACCESS_SECRET, oldGemini = process.env.GEMINI_API_KEY;
const today = dateKey(new Date(), 'UTC');
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'isolated-overview-tests-secret-32characters';
  process.env.GEMINI_API_KEY = '';
  db = await MongoMemoryServer.create(); await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  owner = await User.create({ name: 'Owner', email: 'overview-owner@example.invalid', password: 'test-only-password', role: 'business_owner', timezone: 'UTC' });
  foreign = await User.create({ name: 'Other', email: 'overview-other@example.invalid', password: 'test-only-password', role: 'business_owner' });
  staff = await User.create({ name: 'Mia', email: 'overview-staff@example.invalid', password: 'test-only-password', role: 'employee' });
  await Employee.create({ userId: staff._id, owner_id: owner._id, status: 'working', workingHours: { start: '09:00', end: '17:00' }, daysOff: [] });
  org = await NvOrganization.create({ org_code: 'ORG-OVERVIEW', name: 'Our business', owner_id: owner._id, status: 'active' });
  foreignOrg = await NvOrganization.create({ org_code: 'ORG-OVERVIEW-OTHER', name: 'Other business', owner_id: foreign._id, status: 'active' });
  const appointment = { employee: staff._id, createdBy: owner._id, appointmentDate: new Date(`${today}T00:00:00Z`), service: 'Consultation', endTime: '12:00' };
  await Appointment.create([{ ...appointment, org_id: org._id, startTime: '09:00', endTime: '10:00' }, { ...appointment, startTime: '10:00', endTime: '11:00' }, { ...appointment, org_id: foreignOrg._id, startTime: '11:00', title: 'Private foreign appointment' }]);
  await Activity.create([{ user_id: owner._id, action: 'Owner update' }, { user_id: foreign._id, action: 'Private foreign activity' }]);
  await NvLiveEvent.create([{ org_id: org._id, text: 'Our live update' }, { org_id: foreignOrg._id, text: 'Private foreign event' }]);
  await Customer.create([{ owner_id: owner._id, name: 'Our overdue customer', lastAppointment: new Date(Date.now() - 50 * 86400000) }, { owner_id: foreign._id, name: 'Foreign overdue customer', lastAppointment: new Date(Date.now() - 50 * 86400000) }]);
  const token = user => jwt.sign({ _id: String(user._id), tokenVersion: 0 }, process.env.JWT_ACCESS_SECRET);
  ownerToken = token(owner); foreignToken = token(foreign); employeeToken = token(staff);
  app = express(); app.use(express.json()); app.use('/overview', protect, router); app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
}, { timeout: 120000 });
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); if (oldSecret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = oldSecret; if (oldGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldGemini; });
test('overview combines canonical and legacy own bookings without leaking a foreign organization', async () => {
  const response = await request(app).get(`/overview?org_id=${foreignOrg._id}`).set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(response.status, 200, JSON.stringify(response.body));
  assert.equal(response.body.data.kpis.today, 2); assert.equal(response.body.data.kpis.occupancy, 25);
  assert.equal(response.body.data.followUpCustomers, 1); assert.equal(response.body.data.businessName, 'Our business');
  assert.equal(response.body.data.recentActivity.length, 2); assert.ok(!JSON.stringify(response.body).includes('Private foreign'));
});
test('selected weeks, invalid dates and missing authentication behave explicitly', async () => {
  const response = await request(app).get(`/overview?weekStart=${shiftDay(monday(today), 14)}`).set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(response.status, 200); assert.equal(response.body.data.schedule.length, 0); assert.equal(response.body.data.kpis.today, 2);
  assert.equal((await request(app).get('/overview?weekStart=2026-02-30').set('Authorization', `Bearer ${ownerToken}`)).status, 400);
  assert.equal((await request(app).get('/overview')).status, 401);
  assert.equal((await request(app).get('/overview').set('Authorization', `Bearer ${employeeToken}`)).status, 403);
});
test('search treats regular-expression characters literally and retains tenant boundaries', async () => {
  const result = await request(app).get('/overview/search?q=Consultation').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(result.status, 200); assert.equal(result.body.data.appointments.length, 2);
  const literal = await request(app).get('/overview/search?q=.*').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(literal.status, 200); assert.equal(literal.body.data.appointments.length, 0);
  const employee = await request(app).get('/overview/search?q=Mia').set('Authorization', `Bearer ${ownerToken}`);
  assert.equal(employee.body.data.employees.length, 1); assert.equal(employee.body.data.appointments.length, 2);
});
test('Kora rejects foreign conversations and reports unavailable AI without recording fake replies', async () => {
  const conversation = await NvConversation.create({ conv_code: 'CNV-OVERVIEW-FOREIGN', owner_id: foreign._id });
  const foreignAttempt = await request(app).post('/overview/chat').set('Authorization', `Bearer ${ownerToken}`).send({ conversationId: String(conversation._id), message: 'Summarize my day' });
  assert.equal(foreignAttempt.status, 404);
  const unavailable = await request(app).post('/overview/chat').set('Authorization', `Bearer ${ownerToken}`).send({ message: 'Summarize my day' });
  assert.equal(unavailable.status, 503); assert.equal(await NvConversation.countDocuments({ owner_id: owner._id }), 0);
  assert.equal((await request(app).post('/overview/chat').set('Authorization', `Bearer ${foreignToken}`).send({ message: ' ' })).status, 400);
});
