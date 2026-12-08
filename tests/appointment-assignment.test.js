import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import Customer from '../model/customer.model.js';
import Leave from '../model/leave.model.js';
import { protect } from '../middleware/auth.middleware.js';
import { getAvailableSlots, createAppointment, updateAppointment } from '../controller/appointment.controller.js';
import { initSocket } from '../utils/socket.js';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
let db, app, owner, otherOwner, alice, bob, stranger, customer, ownerToken, aliceToken, day, nextDay;
const original = process.env.JWT_ACCESS_SECRET;
const sign = user => jwt.sign({ _id: String(user._id), tokenVersion: 0, auth_time: Math.floor(Date.now() / 1000) }, process.env.JWT_ACCESS_SECRET);
const key = date => date.toISOString().slice(0, 10);

before(async () => {
  process.env.JWT_ACCESS_SECRET = 'isolated-assignment-access-secret';
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  initSocket({ use() {}, on() {}, to() { return { emit() {} }; } });
  const base = new Date(Date.now() + 10 * 86400000); base.setUTCHours(12, 0, 0, 0);
  day = key(base); nextDay = key(new Date(base.getTime() + 86400000));
  owner = await User.create({ name: 'Assign Owner', email: 'assign-owner@example.invalid', password: 'test-password', role: 'business_owner', timezone: 'UTC' });
  otherOwner = await User.create({ name: 'Other Owner', email: 'assign-other@example.invalid', password: 'test-password', role: 'business_owner', timezone: 'UTC' });
  alice = await User.create({ name: 'Alice Staff', email: 'assign-alice@example.invalid', password: 'test-password', role: 'employee', businessOwnerId: owner._id });
  bob = await User.create({ name: 'Bob Staff', email: 'assign-bob@example.invalid', password: 'test-password', role: 'employee', businessOwnerId: owner._id });
  stranger = await User.create({ name: 'Foreign Staff', email: 'assign-stranger@example.invalid', password: 'test-password', role: 'employee', businessOwnerId: otherOwner._id });
  await Employee.create({ owner_id: owner._id, userId: alice._id, workingHours: { start: '09:00', end: '18:00' }, daysOff: [] });
  // Bob does not work the day after `day`.
  await Employee.create({ owner_id: owner._id, userId: bob._id, workingHours: { start: '10:00', end: '16:00' }, daysOff: [WEEKDAYS[new Date(`${nextDay}T12:00:00Z`).getUTCDay()]] });
  await Employee.create({ owner_id: otherOwner._id, userId: stranger._id, daysOff: [] });
  customer = await Customer.create({ owner_id: owner._id, name: 'Assignment customer' });
  ownerToken = sign(owner); aliceToken = sign(alice);
  app = express(); app.use(express.json());
  app.get('/slots', protect, getAvailableSlots); app.post('/appointments', protect, createAppointment); app.put('/appointments/:id', protect, updateAppointment);
  app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
}, { timeout: 180000 });
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); if (original === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = original; });

const create = (employee, appointmentDate, startTime, endTime) => request(app).post('/appointments').set('Authorization', `Bearer ${ownerToken}`).send({ customer: customer._id, employee: employee._id, appointmentDate, startTime, endTime });
const slots = (employee, date) => request(app).get(`/slots?employee=${employee._id}&date=${date}`).set('Authorization', `Bearer ${ownerToken}`);

test('appointments respect the employee working hours, days off and approved leave', async () => {
  const late = await create(alice, day, '18:30', '19:00'); assert.equal(late.status, 400); assert.match(late.body.message, /working hours/);
  const off = await create(bob, nextDay, '11:00', '11:30'); assert.equal(off.status, 400); assert.match(off.body.message, /does not work/);
  assert.deepEqual((await slots(bob, nextDay)).body.data.availableRanges, []);
  await Leave.create({ user: alice._id, startDate: new Date(`${nextDay}T00:00:00Z`), endDate: new Date(`${nextDay}T00:00:00Z`), leaveType: 'Sick Leave', reason: 'Test leave', totalDays: 1, status: 'Approved' });
  const leave = await create(alice, nextDay, '10:00', '10:30'); assert.equal(leave.status, 400); assert.match(leave.body.message, /leave/);
  assert.deepEqual((await slots(alice, nextDay)).body.data.availableRanges, []);
  const pending = await Leave.create({ user: bob._id, startDate: new Date(`${day}T00:00:00Z`), endDate: new Date(`${day}T00:00:00Z`), leaveType: 'Casual Leave', reason: 'Pending only', totalDays: 1, status: 'Pending' });
  const ok = await create(bob, day, '10:00', '10:30'); assert.equal(ok.status, 201, JSON.stringify(ok.body));
  await Leave.deleteOne({ _id: pending._id });
});

test('the owner can hand an upcoming appointment to another team member, with the same checks', async () => {
  const booked = await create(alice, day, '13:00', '13:30'); assert.equal(booked.status, 201, JSON.stringify(booked.body));
  const id = booked.body.data._id, put = (token, body) => request(app).put(`/appointments/${id}`).set('Authorization', `Bearer ${token}`).send(body);
  assert.equal((await put(aliceToken, { employee: String(bob._id) })).status, 403);
  assert.equal((await put(ownerToken, { employee: String(stranger._id) })).status, 403);
  const outside = await put(ownerToken, { employee: String(bob._id), appointmentDate: day, startTime: '16:30', endTime: '17:00' });
  assert.equal(outside.status, 400); assert.match(outside.body.message, /working hours/);
  const clash = await put(ownerToken, { employee: String(bob._id), appointmentDate: day, startTime: '10:15', endTime: '10:45' });
  assert.equal(clash.status, 400); assert.match(clash.body.message, /overlaps/);
  const moved = await put(ownerToken, { employee: String(bob._id) });
  assert.equal(moved.status, 200, JSON.stringify(moved.body)); assert.equal(String(moved.body.data.employee._id), String(bob._id));
  assert.equal(moved.body.data.startTime, '13:00');
  const back = await put(ownerToken, { employee: String(alice._id), appointmentDate: day, startTime: '14:00', endTime: '14:30' });
  assert.equal(back.status, 200, JSON.stringify(back.body)); assert.equal(String(back.body.data.employee._id), String(alice._id)); assert.equal(back.body.data.status, 'rescheduled');
});
