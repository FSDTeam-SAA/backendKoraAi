import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import User from '../model/user.model.js';
import Inbox from '../model/inbox.model.js';
import Mail from '../model/mail.model.js';
import inboxRouter from '../route/inbox.route.js';
import mailRouter from '../route/mail.route.js';
let db, app, owner, other, staff, second, foreign, token, foreignToken, mail;
const oldSecret = process.env.JWT_ACCESS_SECRET;
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'isolated-inbox-test-secret'; db = await MongoMemoryServer.create(); await mongoose.connect(db.getUri());
  const make = (name, role = 'business_owner', businessOwnerId) => User.create({ name, email: `${name.toLowerCase()}@example.invalid`, role, businessOwnerId, addedBy: businessOwnerId, password: 'test-password' });
  owner = await make('InboxOwner'); other = await make('InboxOther'); staff = await make('InboxStaff', 'employee', owner._id); second = await make('InboxSecond', 'employee', owner._id); foreign = await make('InboxForeign', 'employee', other._id);
  const sign = user => jwt.sign({ _id: String(user._id), tokenVersion: 0 }, process.env.JWT_ACCESS_SECRET); token = sign(owner); foreignToken = sign(other);
  mail = await Mail.create({ from: staff._id, to: [owner._id], toEmails: [owner.email], subject: 'Owner-only email', body: 'A real message to our business.', isReadBy: [] });
  await Mail.create({ from: foreign._id, to: [other._id], toEmails: [other.email], subject: 'Foreign secret mail', body: 'Other business only.' });
  app = express(); app.use(express.json()); app.use('/inbox', inboxRouter); app.use('/mail', mailRouter); app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
}, { timeout: 120000 });
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); if (oldSecret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = oldSecret; });
const get = (path, bearer = token) => request(app).get(path).set('Authorization', `Bearer ${bearer}`);
const post = (path, values, bearer = token) => request(app).post(path).set('Authorization', `Bearer ${bearer}`).send(values);
const update = (values, bearer = token) => request(app).put(`/mail/${mail._id}`).set('Authorization', `Bearer ${bearer}`).send(values);

test('recipient search intersects business permission scope and exact recipient deep links', async () => {
  const own = await get('/inbox/recipients?q=InboxStaff'); assert.equal(own.status, 200, JSON.stringify(own.body)); assert.equal(own.body.data.length, 1); assert.equal(own.body.data[0]._id, String(staff._id));
  const foreignSearch = await get('/inbox/recipients?q=InboxForeign'); assert.equal(foreignSearch.body.data.length, 0);
  assert.equal((await get(`/inbox/recipients?recipientId=${foreign._id}`)).body.data.length, 0);
  assert.equal((await get(`/inbox/recipients?recipientId=${staff._id}`)).body.data[0]._id, String(staff._id));
  assert.equal((await get('/inbox/recipients?q=%5B')).status, 200);
});
test('groups validate every participant and send to the group without opening a direct conversation', async () => {
  assert.equal((await post('/inbox/group', { groupName: 'Forbidden', participantIds: [String(staff._id), String(foreign._id)] })).status, 403);
  const created = await post('/inbox/group', { groupName: 'Our Team', participantIds: [String(staff._id), String(second._id)] }); assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = created.body.data._id;
  const sent = await post('/inbox', { conversationId: id, content: 'Hello to the whole team.' }); assert.equal(sent.status, 201, JSON.stringify(sent.body)); assert.equal(sent.body.data.conversationId, id);
  assert.equal(await Inbox.countDocuments({ isGroup: false }), 0); assert.equal((await Inbox.findById(id)).messages.length, 1);
  assert.equal((await post('/inbox', { conversationId: id, content: 'Foreign attempt' }, foreignToken)).status, 404);
  assert.equal((await Inbox.findById(id)).messages.length, 1);
});
test('mail folders and metadata are per user and validated without sending email', async () => {
  assert.equal((await get('/mail')).body.data.mails.length, 1); assert.equal((await update({ action: 'archive' })).status, 200);
  assert.equal((await get('/mail')).body.data.mails.length, 0); assert.equal((await get('/mail?type=archive')).body.data.mails.length, 1);
  assert.equal((await update({ action: 'unarchive' })).status, 200);
  assert.equal((await update({ action: 'snooze', until: new Date(Date.now() + 86400000).toISOString() })).status, 200);
  assert.equal((await get('/mail')).body.data.mails.length, 0); assert.equal((await get('/mail?type=snoozed')).body.data.mails.length, 1);
  assert.equal((await update({ action: 'unsnooze' })).status, 200);
  assert.equal((await update({ action: 'snooze', until: 'not-a-date' })).status, 400);
  assert.equal((await update({ action: 'label', label: 'Customers' })).status, 200);
  assert.equal((await get('/mail?type=labels&label=Customers')).body.data.mails.length, 1);
  assert.equal((await get('/mail?type=labels&label=Customers', foreignToken)).body.data.mails.length, 0);
  assert.equal((await update({ action: 'archive' }, foreignToken)).status, 403);
  assert.equal((await update({ action: 'label', label: 'Unknown' })).status, 400);
  assert.equal((await get('/mail?search=%5B&limit=999&page=-2')).status, 200);
});
test('mail read/unread, trash and restore do not change another participant mailbox', async () => {
  assert.equal((await update({ markAsRead: true })).status, 200);
  assert.ok((await Mail.findById(mail._id)).isReadBy.some(id => String(id) === String(owner._id)));
  assert.equal((await update({ markAsRead: false })).status, 200);
  assert.equal((await Mail.findById(mail._id)).isReadBy.length, 0);
  const deleted = await request(app).delete(`/mail/${mail._id}`).set('Authorization', `Bearer ${token}`); assert.equal(deleted.status, 200);
  assert.equal((await get('/mail')).body.data.mails.length, 0); assert.equal((await get('/mail?type=trash')).body.data.mails.length, 1);
  assert.equal((await get('/mail?type=trash', foreignToken)).body.data.mails.length, 0);
  assert.equal((await update({ action: 'restore' })).status, 200); assert.equal((await get('/mail')).body.data.mails.length, 1);
});
