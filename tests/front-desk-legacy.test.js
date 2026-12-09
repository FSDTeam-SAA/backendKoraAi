import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { protect } from '../middleware/auth.middleware.js';
import desk from '../route/frontDeskExperience.route.js';
import shifts from '../route/novyaDesk.route.js';
import customers from '../route/customer.route.js';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import Customer from '../model/customer.model.js';
import Service from '../model/service.model.js';
import Appointment from '../model/appointment.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { NvReservationBlock } from '../model/novyaBooking.model.js';

// A business that was set up before NOVYA organizations: no locations, no availability rules, and
// customers, services and appointments without org_id. Front Desk must still work on that data.
let app, token, org, owner, stylist, legacyCustomer, legacyService, legacyAppointment, day;
const original = process.env.JWT_ACCESS_SECRET;
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'front-desk-legacy-isolated-key';
  await mongoose.connect();
  const user = (name, email, role) => User.create({ name, email, role, password: 'Preview-Only-12345', verificationInfo: { verified: true } });
  owner = await user('Legacy Owner', 'legacy-owner@desk.example.invalid', 'business_owner');
  const operator = await user('Desk Operator', 'legacy-desk@desk.example.invalid', 'employee');
  stylist = await user('Team Stylist', 'legacy-stylist@desk.example.invalid', 'employee');
  org = await NvOrganization.create({ org_code: 'FD-LEGACY', owner_id: owner._id, name: 'Legacy Salon', status: 'active', locations: [] });
  await Employee.create({ userId: operator._id, owner_id: owner._id, workingHours: { start: '09:00', end: '17:00' }, daysOff: ['sunday'] });
  await Employee.create({ userId: stylist._id, owner_id: owner._id, workingHours: { start: '09:00', end: '17:00' }, daysOff: ['sunday'] });
  await NvMembership.create({ org_id: org._id, user_id: operator._id, role: 'front_desk', status: 'active', permissions: ['desk.operate', 'calendar.read', 'calendar.write', 'customers.read', 'customers.write'] });
  await NvMembership.create({ org_id: org._id, user_id: stylist._id, role: 'employee', status: 'active', permissions: ['calendar.read'] });
  legacyCustomer = await Customer.create({ owner_id: owner._id, name: 'Legacy Customer', email: 'legacy-customer@desk.example.invalid' });
  legacyService = await Service.create({ owner_id: owner._id, name: 'Legacy Cut', duration: 45, price: 30, isActive: true });
  day = new Date(); day.setUTCDate(day.getUTCDate() + 1); while (day.getUTCDay() === 0) day.setUTCDate(day.getUTCDate() + 1); day.setUTCHours(0, 0, 0, 0);
  legacyAppointment = await Appointment.create({ customer: legacyCustomer._id, employee: stylist._id, createdBy: owner._id, appointmentDate: day, startTime: '12:00', endTime: '13:00', service: 'Legacy Cut', title: 'Legacy Cut', status: 'upcoming' });
  token = jwt.sign({ _id: String(operator._id), tokenVersion: 0, auth_time: Math.floor(Date.now() / 1000) }, process.env.JWT_ACCESS_SECRET);
  app = express(); app.use(express.json()); app.use('/front-desk', protect, desk); app.use('/business/desk', protect, shifts); app.use('/customers', customers);
  app.use((err, _req, res, _next) => res.status(err.statusCode || 500).json({ message: err.message }));
}, { timeout: 120000 });
after(async () => { await mongoose.disconnect(); if (original === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = original; });
const call = (method, path, body) => { const req = request(app)[method](path).set('Authorization', 'Bearer ' + token).set('X-Organization-Id', String(org._id)); return body === undefined ? req : req.send(body); };
const at = (hour, minute = 0) => new Date(+day + (hour * 60 + minute) * 60000).toISOString();

test('an organization without locations offers one main station and shows the owner\'s existing records', async () => {
  const memberships = await call('get', '/front-desk/memberships'); assert.deepEqual(memberships.body.data[0].locations.map(l => l._id), ['main']);
  const context = await call('get', '/front-desk/context'); assert.equal(context.status, 200); assert.ok(context.body.data.services.some(s => s.name === 'Legacy Cut'));
  assert.equal((await call('post', '/business/desk/shifts', { deviceId: 'legacy-station', location_id: 'main' })).status, 201);
  const list = await call('get', '/front-desk/customers'); assert.ok(list.body.data.some(c => c.name === 'Legacy Customer'));
  const appointments = await call('get', `/front-desk/appointments?from=${encodeURIComponent(at(0))}&to=${encodeURIComponent(at(24))}`);
  const row = appointments.body.data.find(a => a._id === String(legacyAppointment._id)); assert.ok(row); assert.equal(row.startsAt, at(12)); assert.equal(row.legacySchedule, true);
});
test('team-schedule bookings respect working hours and legacy bookings and keep the owner calendar shape', async () => {
  const body = start => ({ customer_id: String(legacyCustomer._id), service_id: String(legacyService._id), employee: String(stylist._id), location: 'main', startsAt: start, operationId: 'legacy-' + start, confirm: true });
  assert.equal((await call('post', '/front-desk/appointments', body(at(12, 30)))).status, 409);
  assert.equal((await call('post', '/front-desk/appointments', body(at(16, 30)))).status, 409);
  const created = await call('post', '/front-desk/appointments', body(at(10))); assert.equal(created.status, 200, JSON.stringify(created.body));
  const saved = await Appointment.findById(created.body.data._id).lean();
  assert.equal(saved.org_id, null); assert.equal(saved.startsAt, null); assert.equal(saved.startTime, '10:00'); assert.equal(saved.endTime, '10:45');
  assert.equal(await NvReservationBlock.countDocuments({ appointment_id: saved._id }), 0);
  assert.equal((await call('post', '/front-desk/appointments', body(at(10, 15)))).status, 409);
});
test('legacy appointments can be rescheduled and checked in from the Front Desk', async () => {
  const moved = await call('post', `/front-desk/appointments/${legacyAppointment._id}/reschedule`, { customer_id: String(legacyCustomer._id), employee: String(stylist._id), location: '', startsAt: at(14), confirm: true, revision: 0 });
  assert.equal(moved.status, 200, JSON.stringify(moved.body)); assert.equal(moved.body.data.startTime, '14:00'); assert.equal(moved.body.data.endTime, '15:00'); assert.equal(moved.body.data.status, 'rescheduled');
  const checkedIn = await call('post', `/front-desk/appointments/${legacyAppointment._id}/state`, { status: 'started', confirm: true, revision: moved.body.data.__v });
  assert.equal(checkedIn.status, 200, JSON.stringify(checkedIn.body)); assert.equal(checkedIn.body.data.status, 'started');
});
test('Front Desk cannot bypass its reduced customer view through the generic customer API', async () => {
  assert.equal((await call('get', '/customers')).status, 403);
  assert.equal((await call('get', `/customers/${legacyCustomer._id}/history`)).status, 403);
  assert.equal((await call('delete', `/customers/${legacyCustomer._id}`)).status, 403);
});
