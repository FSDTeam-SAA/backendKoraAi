import 'dotenv/config';
import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import Customer from '../model/customer.model.js';
import Appointment from '../model/appointment.model.js';
import Request from '../model/request.model.js';
import Leave from '../model/leave.model.js';
import Notification from '../model/notification.model.js';
import Attendance from '../model/attendance.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { NvBusinessTask } from '../model/novyaBusiness.model.js';
import { BusinessTaskDetail } from '../model/businessOperations.model.js';
import { businessWallTime } from '../route/businessSchedule.route.js';
import { dateKey, shiftDay } from '../utils/businessOverview.js';

// Kora Go mobile demo: one owner, one organization, two employees with app access and
// realistic schedule/task/request data. Usage:
//   node scripts/seedKoraGoDemo.js            inspect only
//   node scripts/seedKoraGoDemo.js --apply    create (or refresh the schedule of) the demo
//   node scripts/seedKoraGoDemo.js --remove   delete everything this script created
const TZ = 'Europe/Berlin';
const ORG_CODE = 'KG-DEMO-FADE';
const SOURCE = 'kora-go-demo';
const people = {
  owner: { name: 'Andreas Mehlich', email: 'kora.owner@novya.example.test', role: 'business_owner', businessName: 'Fade Masters' },
  laura: { name: 'Laura Becker', email: 'kora.laura@novya.example.test', role: 'employee', position: 'Senior Barber' },
  jonas: { name: 'Jonas Weber', email: 'kora.jonas@novya.example.test', role: 'employee', position: 'Barber' },
};
const emails = Object.values(people).map(p => p.email);
const permissions = ['business.read', 'calendar.read', 'tasks.read', 'tasks.write', 'inbox.read', 'inbox.write', 'customers.read'];
const credentialsPath = new URL('../.env.demo-users.local', import.meta.url);
const mode = process.argv.includes('--remove') ? 'remove' : process.argv.includes('--apply') ? 'apply' : 'inspect';

async function remove() {
  const users = await User.find({ email: { $in: emails } }).select('_id').lean();
  const ids = users.map(u => u._id);
  const org = await NvOrganization.findOne({ org_code: ORG_CODE }).select('_id').lean();
  const result = {};
  if (org) {
    const tasks = await NvBusinessTask.find({ org_id: org._id }).distinct('_id');
    result.taskDetails = (await BusinessTaskDetail.deleteMany({ task_id: { $in: tasks } })).deletedCount;
    result.tasks = (await NvBusinessTask.deleteMany({ org_id: org._id })).deletedCount;
    result.memberships = (await NvMembership.deleteMany({ org_id: org._id })).deletedCount;
    result.appointments = (await Appointment.deleteMany({ org_id: org._id })).deletedCount;
    await NvOrganization.deleteOne({ _id: org._id });
  }
  result.customers = (await Customer.deleteMany({ owner_id: { $in: ids }, sampleKey: { $regex: '^kora-go-demo' } })).deletedCount;
  result.requests = (await Request.deleteMany({ owner_id: { $in: ids } })).deletedCount;
  result.leaves = (await Leave.deleteMany({ user: { $in: ids } })).deletedCount;
  result.notifications = (await Notification.deleteMany({ recipient: { $in: ids } })).deletedCount;
  result.attendance = (await Attendance.deleteMany({ userId: { $in: ids }, location_id: 'kora-go-demo' })).deletedCount;
  result.employees = (await Employee.deleteMany({ userId: { $in: ids } })).deletedCount;
  result.users = (await User.deleteMany({ _id: { $in: ids } })).deletedCount;
  console.log(JSON.stringify({ mode, removed: result }, null, 2));
}

async function ensureUser(profile, password, extra = {}) {
  let user = await User.findOne({ email: profile.email }).select('+password');
  if (user && (user.name !== profile.name || user.role !== profile.role)) throw new Error(`${profile.email} belongs to a different account; nothing was changed`);
  if (!user) user = await User.create({ name: profile.name, email: profile.email, role: profile.role, password, timezone: TZ, verificationInfo: { verified: true }, ...(profile.businessName ? { businessName: profile.businessName } : {}), ...extra });
  return { user, created: user.isNew === false && !!password };
}

async function apply() {
  let credentialText = '';
  try { credentialText = await readFile(credentialsPath, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const existing = await User.find({ email: { $in: emails } }).select('email').lean();
  const passwords = {};
  for (const [key, profile] of Object.entries(people)) {
    if (existing.some(u => u.email === profile.email)) continue;
    passwords[key] = `Kora-${randomBytes(6).toString('base64url')}-9a`;
  }
  const owner = (await ensureUser(people.owner, passwords.owner)).user;
  const laura = (await ensureUser(people.laura, passwords.laura, { addedBy: owner._id, businessOwnerId: owner._id })).user;
  const jonas = (await ensureUser(people.jonas, passwords.jonas, { addedBy: owner._id, businessOwnerId: owner._id })).user;

  let org = await NvOrganization.findOne({ org_code: ORG_CODE });
  if (org && String(org.owner_id) !== String(owner._id)) throw new Error('Demo organization code is used by another owner');
  if (!org) org = await NvOrganization.create({ org_code: ORG_CODE, name: 'Fade Masters', owner_id: owner._id, status: 'active', locations: [{ name: 'Bayreuth', city: 'Bayreuth', address: 'Maximilianstraße 12, 95444 Bayreuth' }] });
  const location = String(org.locations[0]._id);

  for (const [user, position, status] of [[laura, people.laura.position, 'off'], [jonas, people.jonas.position, 'working']]) {
    await Employee.updateOne({ userId: user._id, owner_id: owner._id }, { $set: { koraGoAccess: true, position }, $setOnInsert: { status, workingHours: { start: '09:00', end: '17:30' }, daysOff: ['sunday'] } }, { upsert: true });
    await NvMembership.updateOne({ org_id: org._id, user_id: user._id }, { $set: { role: 'employee', status: 'active', permissions, locationIds: [location] } }, { upsert: true });
  }

  const customerNames = ['Max Hoffmann', 'Lena Schulz', 'Tobias Klein', 'Mia Wagner', 'Felix Braun', 'Sophie Richter'];
  const customers = [];
  for (const name of customerNames) {
    const email = `${name.toLowerCase().replace(' ', '.')}@customer.example.test`;
    customers.push(await Customer.findOneAndUpdate({ owner_id: owner._id, email }, { $setOnInsert: { name, owner_id: owner._id, org_id: org._id, email, phone: '+49 921 000000', sampleKey: `${SOURCE}-${email}`, status: 'active' } }, { upsert: true, returnDocument: 'after' }));
  }

  // Refresh a rolling two-week schedule around today so the app always has current data.
  const today = dateKey(new Date(), TZ);
  await Appointment.deleteMany({ org_id: org._id, 'serviceSnapshot.demo': SOURCE });
  const services = [['Fade & Beard', 45, 35], ['Classic Cut', 30, 25], ['Hot Towel Shave', 30, 22], ['Kids Cut', 30, 18], ['Colour Refresh', 60, 49]];
  const slots = ['09:00', '10:00', '11:30', '13:30', '15:00', '16:30'];
  const rows = [];
  for (let offset = -7; offset <= 14; offset++) {
    const day = shiftDay(today, offset);
    if (new Date(`${day}T12:00:00Z`).getUTCDay() === 0) continue;
    [laura, jonas].forEach((employee, e) => {
      slots.forEach((slot, s) => {
        if ((offset + s + e) % 3 === 2) return;
        const [name, minutes, price] = services[(s + e + Math.abs(offset)) % services.length];
        const startsAt = businessWallTime(day, slot, TZ), endsAt = new Date(startsAt.getTime() + minutes * 60000);
        const end = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(endsAt);
        const customer = customers[(s * 2 + e + Math.abs(offset)) % customers.length];
        const past = offset < 0;
        rows.push({ org_id: org._id, employee: employee._id, createdBy: owner._id, customer: customer._id, title: `${name} · ${customer.name}`, service: name, serviceSnapshot: { name, duration: minutes, price, demo: SOURCE }, appointmentDate: new Date(`${day}T00:00:00Z`), startTime: slot, endTime: end, startsAt, endsAt, timezone: TZ, status: past ? (s === 4 ? 'no_show' : 'completed') : 'upcoming', location, bookingNotes: s === 0 ? 'Prefers a low skin fade, keep length on top.' : '' });
      });
    });
  }
  await Appointment.insertMany(rows);

  if (!await NvBusinessTask.exists({ org_id: org._id })) {
    const due = (days, time) => businessWallTime(shiftDay(today, days), time, TZ);
    const taskRows = [
      [laura, 'Restock wash station', 0, '12:00', ['Shampoo and conditioner', 'Clean towels', 'Disinfect bowls']],
      [laura, 'Confirm tomorrow\'s VIP booking', 0, '16:00', ['Call customer', 'Note preferences in booking']],
      [jonas, 'Clean and oil clippers', 0, '10:30', ['Remove blades', 'Clean with brush', 'Oil and reassemble']],
      [jonas, 'Update price board', 1, '09:30', ['Print new prices', 'Replace board in window']],
      [owner, 'Review weekly stock order', 1, '11:00', ['Check low-stock items', 'Approve supplier order']],
    ];
    for (const [assignee, title, days, time, checklist] of taskRows) {
      const task = await NvBusinessTask.create({ org_id: org._id, location_id: location, title, description: `${title} before the end of the shift.`, assignee_id: assignee._id, dueAt: due(days, time), createdBy: owner._id, history: [{ actor_id: owner._id, at: new Date(), status: 'open', reason: 'Task created' }] });
      await BusinessTaskDetail.create({ org_id: org._id, task_id: task._id, priority: days === 0 ? 'high' : 'normal', checklist: checklist.map(item => ({ title: item, completed: false })) });
    }
  }

  if (!await Request.exists({ owner_id: owner._id })) {
    const at = days => new Date(`${shiftDay(today, days)}T00:00:00Z`);
    await Request.create({ request_id: `REQ-${randomBytes(4).toString('hex')}`, employees_id: jonas._id, owner_id: owner._id, type: 'schedule_change', reason: 'Dentist appointment, can I start at 11:00 on Friday?', dateRange: { from: at(3), to: at(3) } });
    await Request.create({ request_id: `REQ-${randomBytes(4).toString('hex')}`, employees_id: laura._id, owner_id: owner._id, type: 'break_adjustment', reason: 'Longer lunch break for a course.', durationMinutes: 60, dateRange: { from: at(2), to: at(2) } });
  }
  if (!await Leave.exists({ user: { $in: [laura._id, jonas._id] } })) {
    await Leave.create({ user: laura._id, startDate: new Date(`${shiftDay(today, 10)}T00:00:00Z`), endDate: new Date(`${shiftDay(today, 14)}T00:00:00Z`), leaveType: 'Casual Leave', reason: 'Family holiday', totalDays: 5, status: 'Pending' });
  }
  if (!await Notification.exists({ recipient: { $in: [owner._id, laura._id, jonas._id] } })) {
    const note = (recipient, type, title, message) => ({ recipient, sender: owner._id, type, title, body: message, isRead: false });
    await Notification.insertMany([
      note(laura._id, 'appointment', 'New booking', 'Max Hoffmann booked Fade & Beard tomorrow at 09:00.'),
      note(laura._id, 'system', 'Schedule updated', 'Your Friday shift now starts at 09:00.'),
      note(jonas._id, 'appointment', 'Booking moved', 'Lena Schulz moved her appointment to 13:30.'),
      note(owner._id, 'leave', 'Leave request', 'Laura Becker requested 5 days of leave.'),
      note(owner._id, 'system', 'Low stock', 'Beard oil is below the minimum stock level.'),
    ]);
  }

  // Completed past shifts (last two weeks) so Time, Timesheet and Reports have history.
  if (!await Attendance.exists({ userId: { $in: [laura._id, jonas._id] }, location_id: SOURCE })) {
    const shifts = [];
    for (let offset = -13; offset <= -1; offset++) {
      const day = shiftDay(today, offset);
      if (new Date(`${day}T12:00:00Z`).getUTCDay() === 0) continue;
      [laura, jonas].forEach((user, i) => {
        const jitter = (Math.abs(offset) * 7 + i * 3) % 9;
        const start = businessWallTime(day, `08:${String(52 + jitter % 8).padStart(2, '0')}`, TZ);
        const end = businessWallTime(day, `17:${String(25 + jitter * 3).padStart(2, '0')}`, TZ);
        const breakMs = 30 * 60000;
        const worked = Math.round((end - start - breakMs) / 60000);
        shifts.push({ userId: user._id, org_id: org._id, timezone: TZ, location_id: SOURCE, date: day, sessions: [{ start, end, breakMilliseconds: breakMs }], checkInTime: start, checkOutTime: end, totalWorkedMinutes: worked, totalBreakMinutes: 30, isActiveSession: false, isOnBreak: false });
      });
    }
    await Attendance.insertMany(shifts);
  }

  if (Object.keys(passwords).length) {
    if (!credentialText) credentialText = '# Local demo credentials. Do not commit or share publicly.\n';
    credentialText += `\n# Kora Go mobile demo (${new Date().toISOString().slice(0, 10)})\n` + Object.entries(passwords).map(([key, password]) => `KORA_GO_${key.toUpperCase()}_EMAIL=${people[key].email}\nKORA_GO_${key.toUpperCase()}_PASSWORD=${password}`).join('\n') + '\n';
    await writeFile(credentialsPath, credentialText, { mode: 0o600 });
  }
  console.log(JSON.stringify({ mode, database: mongoose.connection.name, organization: { id: String(org._id), name: org.name, location }, users: { owner: owner.email, employees: [laura.email, jonas.email] }, appointments: rows.length, newCredentialsWritten: Object.keys(passwords), credentialsFile: '.env.demo-users.local' }, null, 2));
}

try {
  if (!process.env.MONGO_DB_URL) throw new Error('MONGO_DB_URL is not configured');
  if (mode !== 'inspect' && process.env.NODE_ENV === 'production') throw new Error('This development seed does not write to production');
  await mongoose.connect(process.env.MONGO_DB_URL, { serverSelectionTimeoutMS: 15000 });
  if (mode === 'remove') await remove();
  else if (mode === 'apply') await apply();
  else {
    const users = await User.find({ email: { $in: emails } }).select('email role').lean();
    console.log(JSON.stringify({ mode, database: mongoose.connection.name, existingUsers: users, organization: !!await NvOrganization.exists({ org_code: ORG_CODE }) }, null, 2));
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
