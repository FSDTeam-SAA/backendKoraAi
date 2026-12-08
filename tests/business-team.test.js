import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import Appointment from '../model/appointment.model.js';
import Attendance from '../model/attendance.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { protect } from '../middleware/auth.middleware.js';
import nodemailer from 'nodemailer';
import router from '../route/businessTeam.route.js';
let db, app, owner, other, org, otherOrg, token, otherToken, employeeId, employeeUser;
const original = { secret: process.env.JWT_ACCESS_SECRET, smtpUser: process.env.SMTP_USER, smtpPass: process.env.SMTP_PASS };
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'isolated-business-team-tests-secret'; delete process.env.SMTP_USER; delete process.env.SMTP_PASS;
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); await mongoose.connect(db.getUri()); await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  owner = await User.create({ name: 'Team Owner', email: 'team-owner@example.invalid', password: 'test-password', role: 'business_owner' }); other = await User.create({ name: 'Other Owner', email: 'team-other@example.invalid', password: 'test-password', role: 'business_owner' });
  org = await NvOrganization.create({ org_code: 'TEAM-OUR', owner_id: owner._id, name: 'Our studio', status: 'active', locations: [{ name: 'Main studio' }] }); otherOrg = await NvOrganization.create({ org_code: 'TEAM-OTHER', owner_id: other._id, name: 'Other studio', status: 'active' });
  const sign = user => jwt.sign({ _id: String(user._id), tokenVersion: 0, auth_time: Math.floor(Date.now() / 1000) }, process.env.JWT_ACCESS_SECRET); token = sign(owner); otherToken = sign(other);
  app = express(); app.use(express.json()); app.use('/team', protect, router); app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
}, { timeout: 120000 });
after(async () => { await mongoose.disconnect(); await db?.stop(); for (const [key, value] of [['JWT_ACCESS_SECRET', original.secret], ['SMTP_USER', original.smtpUser], ['SMTP_PASS', original.smtpPass]]) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
const call = (method, path, body, bearer = token) => { const req = request(app)[method](`/team${path}`).set('Authorization', `Bearer ${bearer}`); return body === undefined ? req : req.send(body); };
const form = () => ({ firstName: 'Lena', lastName: 'Fischer', email: 'lena-team@example.invalid', phoneNumber: '+8801700000000', position: 'Stylist', location_id: String(org.locations[0]._id), workingHours: { start: '09:00', end: '18:00' }, daysOff: ['sunday'], employmentType: 'Full time', startDate: '2026-09-01', weeklyHours: 40, hourlyRate: 18.5, skills: ['Haircuts', 'Color'], appAccess: true, sendInvitation: false });
test('employee creation persists real metadata and reports email failure without claiming invitation sent', async () => {
  assert.equal((await request(app).get('/team')).status, 401);
  const invalid = await call('post', '/', { ...form(), location_id: String(otherOrg._id) }); assert.equal(invalid.status, 400);
  const created = await call('post', '/', { ...form(), sendInvitation: true }); assert.equal(created.status, 200, JSON.stringify(created.body)); assert.equal(created.body.data.invitation.status, 'failed');
  employeeId = created.body.data.employee._id; employeeUser = await User.findById(created.body.data.employee.userId._id); assert.equal(employeeUser.role, 'employee'); assert.equal(employeeUser.businessOwnerId.toString(), owner._id.toString()); assert.equal(employeeUser.resetPasswordOtp.code, null);
  const record = (await call('get', `/${employeeId}`)).body.data; assert.equal(record.profile.hourlyRate, 18.5); assert.deepEqual(record.profile.skills, ['Haircuts', 'Color']); assert.equal(record.profile.invitation.status, 'failed'); assert.equal(record.membership.status, 'active');
  assert.equal((await call('post', '/', form())).status, 409);
});
test('team overview and employee record only expose the owner’s appointments and employee data', async () => {
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  await Appointment.create({ org_id: org._id, employee: employeeUser._id, createdBy: owner._id, appointmentDate: today, startTime: '10:00', endTime: '11:00', status: 'completed', service: 'Haircut' });
  await Appointment.create({ org_id: org._id, employee: employeeUser._id, createdBy: owner._id, appointmentDate: today, startTime: '10:30', endTime: '11:30', service: 'Color' });
  await Appointment.create({ org_id: otherOrg._id, employee: employeeUser._id, createdBy: other._id, appointmentDate: today, startTime: '12:00', endTime: '13:00', service: 'Foreign secret service' });
  await Attendance.create({ userId: employeeUser._id, date: today.toISOString().slice(0, 10), totalWorkedMinutes: 330, isActiveSession: true });
  const overview = await call('get', '/'); assert.equal(overview.status, 200, JSON.stringify(overview.body)); const employee = overview.body.data.employees[0]; assert.equal(employee.todayAppointments, 2); if (today.getUTCDay() !== 0) assert.equal(employee.utilization, 17);
  const record = await call('get', `/${employeeId}`); assert.equal(record.status, 200, JSON.stringify(record.body)); assert.equal(record.body.data.appointments.length, 2); assert.equal(record.body.data.metrics.hoursWorked, 5.5); assert.ok(!JSON.stringify(record.body).includes('Foreign secret service'));
  assert.equal((await call('get', `/${employeeId}`, undefined, otherToken)).status, 404);
});
test('notes, private documents and permission changes persist with owner isolation', async () => {
  const note = await call('post', `/${employeeId}/notes`, { body: 'Mentors new stylists' }); assert.equal(note.status, 200); assert.equal(note.body.data.notes[0].body, 'Mentors new stylists');
  assert.equal((await call('patch', `/${employeeId}/permissions`, { permissions: ['*'] })).status, 400);
  const permission = await call('patch', `/${employeeId}/permissions`, { permissions: ['business.read', 'calendar.read'] }); assert.equal(permission.status, 200); assert.deepEqual(permission.body.data.permissions, ['business.read', 'calendar.read']);
  assert.equal((await call('patch', `/${employeeId}/status`, { status: 'on_break' })).status, 200); assert.equal((await Employee.findById(employeeId)).status, 'on_break'); assert.equal((await call('patch', `/${employeeId}/status`, { status: 'invalid' })).status, 400);
  const upload = await request(app).post(`/team/${employeeId}/files`).set('Authorization', `Bearer ${token}`).attach('file', Buffer.from('Private employee agreement'), 'agreement.txt'); assert.equal(upload.status, 200, JSON.stringify(upload.body)); assert.equal(upload.body.data.content, undefined);
  assert.equal((await call('get', `/${employeeId}/files/${upload.body.data._id}`, undefined, otherToken)).status, 404); assert.equal((await call('get', `/${employeeId}/files/${upload.body.data._id}`)).status, 200);
});
test('disable employee access revokes sessions while retaining historical employee records', async () => {
  const saved = await call('patch', `/${employeeId}`, { ...form(), appAccess: false, firstName: 'Lena Updated', internalNote: 'Senior team member' }); assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const user = await User.findById(employeeUser._id); assert.equal(user.isBlocked, true); assert.equal(user.tokenVersion, 1);
  const record = (await call('get', `/${employeeId}`)).body.data; assert.equal(record.membership.status, 'revoked'); assert.equal(record.profile.internalNote, 'Senior team member'); assert.equal(record.employee.userId.name, 'Lena Updated Fischer'); assert.equal(record.appointments.length, 2);
  assert.equal((await call('post', `/${employeeId}/revoke-sessions`, {})).status, 200); assert.equal((await User.findById(user._id)).tokenVersion, 2);
  assert.equal(await Employee.countDocuments({ _id: employeeId }), 1);
});
test('email adapter acknowledgement is recorded as sent and profile photo stays owner scoped', async () => {
  const transport = nodemailer.createTransport; let sent = 0;
  try {
    process.env.SMTP_USER = 'test-smtp-adapter'; process.env.SMTP_PASS = 'test-smtp-adapter'; nodemailer.createTransport = () => ({ sendMail: async () => { sent++; return { accepted: ['new-team@example.invalid'] }; } });
    const created = await call('post', '/', { ...form(), email: 'new-team@example.invalid', firstName: 'New', sendInvitation: true }); assert.equal(created.status, 200, JSON.stringify(created.body)); assert.equal(created.body.data.invitation.status, 'sent'); assert.equal(sent, 1);
    const user = await User.findById(created.body.data.employee.userId._id); assert.ok(user.resetPasswordOtp.code); assert.ok(!/^\d{6}$/.test(user.resetPasswordOtp.code));
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=', 'base64');
    const upload = await request(app).post(`/team/${employeeId}/photo`).set('Authorization', `Bearer ${token}`).attach('file', png, 'photo.png'); assert.equal(upload.status, 200, JSON.stringify(upload.body));
    const photo = await call('get', `/${employeeId}/photo`); assert.equal(photo.status, 200); assert.match(photo.body.data.url, /^data:image\/png;base64,/); assert.equal((await call('get', `/${employeeId}/photo`, undefined, otherToken)).status, 404);
  } finally { nodemailer.createTransport = transport; delete process.env.SMTP_USER; delete process.env.SMTP_PASS; }
});
test('team logins are limited by the plan seats once a plan is active', async () => {
  const { ensurePlanVersion } = await import('../utils/novyaEntitlements.js');
  const { default: Subscription } = await import('../model/subscription.model.js');
  const { NvMembership } = await import('../model/novyaMembership.model.js');
  // Without a plan the seat check does not apply (the subscription gate handles that state).
  const plan = await ensurePlanVersion('starter'); await Subscription.create({ owner_id: owner._id, org_id: org._id, planVersion_id: plan._id, status: 'active' });
  const seats = plan.limits.users; let active = await NvMembership.countDocuments({ org_id: org._id, status: 'active' }), n = 0;
  while (active < seats) { const made = await call('post', '/', { ...form(), email: `seat-${n++}@example.invalid`, sendInvitation: false }); assert.equal(made.status, 200, JSON.stringify(made.body)); active++; }
  const full = await call('post', '/', { ...form(), email: 'seat-over@example.invalid', sendInvitation: false }); assert.equal(full.status, 402); assert.match(full.body.message, /team logins/);
  const profileOnly = await call('post', '/', { ...form(), email: 'seat-profile@example.invalid', appAccess: false, sendInvitation: false }); assert.equal(profileOnly.status, 200, JSON.stringify(profileOnly.body));
  const reenable = await call('patch', `/${employeeId}`, { ...form(), appAccess: true }); assert.equal(reenable.status, 402);
  await Subscription.deleteMany({ org_id: org._id });
});
