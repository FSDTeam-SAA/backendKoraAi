import express from 'express';
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import multer from 'multer';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../errors/AppError.js';
import { resolveTenant } from '../utils/novyaTenancy.js';
import { requireFreshAuth } from '../middleware/freshAuth.js';
import { sendEmail, otpEmailTemplate } from '../utils/sendEmail.js';
import { validTimezone, dateKey, appointmentDay, occupancyForDay, shiftDay } from '../utils/businessOverview.js';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import Appointment from '../model/appointment.model.js';
import '../model/customer.model.js';
import Attendance from '../model/attendance.model.js';
import { attendanceScope, attendanceDto } from '../utils/customerTime.js';
import Leave from '../model/leave.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { BusinessTeamProfile as Profile, BusinessTeamFile as File } from '../model/businessTeam.model.js';
import { logAudit } from '../utils/novyaHelpers.js';
import { effectiveEntitlements, assertEntitlement } from '../utils/novyaEntitlements.js';
// Capabilities the Front Desk dashboard needs (desk.operate unlocks it; the rest scope its pages).
const FRONT_DESK_PERMISSIONS = ['desk.operate', 'calendar.read', 'calendar.write', 'customers.read', 'customers.write', 'office.read', 'office.write', 'finances.read', 'finances.write', 'inbox.read', 'inbox.write'];
const EMPLOYEE_PERMISSIONS = ['business.read', 'calendar.read', 'tasks.read', 'tasks.write', 'inbox.read', 'inbox.write', 'customers.read'];
const NEW_EMPLOYEE_PERMISSIONS = ['business.read', 'calendar.read', 'tasks.read', 'inbox.read'];
// While Front Desk is on, the employee's own grants are kept beside the desk set as `own:<permission>`
// markers (no permission check matches them), so removing Front Desk restores exactly what they had.
const OWN = 'own:';
const ownGrants = membership => {
  const permissions = membership?.permissions || [], marked = permissions.filter(p => p.startsWith(OWN)).map(p => p.slice(OWN.length));
  if (membership?.role !== 'front_desk') return permissions.filter(p => EMPLOYEE_PERMISSIONS.includes(p));
  return marked.length || permissions.includes(`${OWN}none`) ? marked.filter(p => EMPLOYEE_PERMISSIONS.includes(p)) : NEW_EMPLOYEE_PERMISSIONS;
};
const withFrontDesk = own => [...new Set([...own, ...FRONT_DESK_PERMISSIONS, ...(own.length ? own.map(p => OWN + p) : [`${OWN}none`])])];
// Each active team login uses a plan seat (`users`). Without an active plan, subscription checks elsewhere apply.
async function assertSeatAvailable(tenant) {
  const { entitlements } = await effectiveEntitlements(tenant.org);
  if (entitlements.state === 'temporarily_restricted') return;
  const active = await NvMembership.countDocuments({ org_id: tenant.orgId, status: 'active' });
  try { assertEntitlement(entitlements, 'users', active + 1); } catch (error) { if (error.statusCode === 402) throw new AppError(402, `Your plan includes ${entitlements.limits.users} team logins and all are in use. Upgrade the plan, add seats, or turn off app access for someone first.`); throw error; }
}
const r = express.Router(), days =['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const text = (v, max = 200) => typeof v === 'string' ? v.trim().slice(0, max) : '';
const validId = id => { if (!mongoose.isValidObjectId(id)) throw new AppError(400, 'Invalid employee identifier'); return id; };
const send = (res, data) => res.json({ success: true, data });
r.use(catchAsync(async (req, _res, next) => { if (req.user?.role !== 'business_owner') throw new AppError(403, 'Business owner required'); req.tenant = await resolveTenant(req, 'team.read'); if (!req.tenant.owner) throw new AppError(403, 'Organization owner required'); next(); }));
async function employeeFor(req) { const employee = await Employee.findOne({ _id: validId(req.params.id), owner_id: req.tenant.ownerId }).populate('userId', 'name email phoneNumber profileImage isBlocked tokenVersion createdAt'); if (!employee) throw new AppError(404, 'Employee not found'); return employee; }
const timeMinutes = value => { const [h, m] = String(value).split(':').map(Number); return h * 60 + m; };
function workingHours(value) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(value?.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value?.end) || timeMinutes(value.start) >= timeMinutes(value.end)) throw new AppError(400, 'Choose valid working hours with an end after the start'); return { start: value.start, end: value.end }; }
function dayOffs(value) { if (!Array.isArray(value) || value.some(day => !days.includes(day))) throw new AppError(400, 'Invalid days off'); return [...new Set(value)]; }
const dateValue = value => { if (!value) return undefined; const d = new Date(value); if (!Number.isFinite(d.getTime())) throw new AppError(400, 'Invalid date'); return d; };
function profileData(body, tenant) {
  if (body.location_id && !tenant.org.locations.some(l => String(l._id) === String(body.location_id))) throw new AppError(400, 'Unknown location');
  const data = Object.fromEntries(['location_id', 'firstName', 'lastName', 'language', 'street', 'postalCode', 'city', 'country', 'emergencyContact', 'employmentType'].map(key => [key, text(body[key], 300)]));
  for (const key of ['weeklyHours', 'hourlyRate']) { if (body[key] !== '' && body[key] !== undefined) { const value = Number(body[key]); if (!Number.isFinite(value) || value < 0 || key === 'weeklyHours' && value > 168) throw new AppError(400, 'Invalid employment hours or rate'); data[key] = value; } }
  data.dateOfBirth = dateValue(body.dateOfBirth); data.startDate = dateValue(body.startDate); data.skills = (Array.isArray(body.skills) ? body.skills : []).map(value => text(value, 50)).filter(Boolean).slice(0, 30); data.internalNote = text(body.internalNote, 10000);
  if (body.notifications) data.notifications = Object.fromEntries(['scheduleChanges', 'appointments', 'teamMessages', 'marketing'].map(key => [key, body.notifications[key] === true])); return data;
}
function appointmentScope(t, userIds) { return { employee: { $in: userIds }, $or: [{ org_id: t.orgId }, { org_id: null, createdBy: { $in: [t.ownerId, ...userIds] } }] }; }
async function snapshot(req) {
  const t = req.tenant, employees = await Employee.find({ owner_id: t.ownerId }).populate('userId', 'name email phoneNumber profileImage isBlocked').lean(), ids = employees.map(e => e.userId?._id).filter(Boolean), timezone = validTimezone(req.user.timezone), today = dateKey(new Date(), timezone);
  const timeScope = await attendanceScope(t.orgId, ids);
  const [appointments, attendance, profiles] = await Promise.all([Appointment.find({ ...appointmentScope(t, ids), appointmentDate: { $gte: new Date(`${shiftDay(today, -1)}T00:00:00Z`), $lt: new Date(`${shiftDay(today, 2)}T00:00:00Z`) } }).lean(), Attendance.find({ $and: [timeScope, { $or: [{ date: today }, { isActiveSession: true }] }] }).sort({ isActiveSession: -1 }).lean(), Profile.find({ org_id: t.orgId }).select('-notes -history').lean()]);
  for (const row of attendance) { const live = attendanceDto(row); row.totalWorkedMinutes = live.workedMinutes; row.totalBreakMinutes = live.breakMinutes; }
  const map = new Map(profiles.map(p => [String(p.employee_id), p]));
  return employees.map(employee => { const own = appointments.filter(a => String(a.employee) === String(employee.userId?._id) && appointmentDay(a, timezone) === today); return { ...employee, profile: map.get(String(employee._id)) || {}, todayAppointments: own.filter(a => a.status !== 'cancelled').length, utilization: occupancyForDay(own, [employee], today, timezone).percent, attendance: attendance.find(a => String(a.userId) === String(employee.userId?._id)) || null }; });
}
r.get('/', catchAsync(async (req, res) => send(res, { employees: await snapshot(req), locations: req.tenant.org.locations.map(l => ({ _id: String(l._id), name: l.name })) })));
async function invite(req, employee, profile) {
  if (employee.userId.isBlocked) throw new AppError(409, 'Enable employee access before sending an invitation');
  const user = await User.findById(employee.userId._id), code = String(crypto.randomInt(100000, 1000000)); user.setResetPasswordOTP(code); await user.save();
  let status = 'sent'; try { await sendEmail(user.email, 'Your NOVYA employee account', otpEmailTemplate(code, 'employee account password setup')); } catch { status = 'failed'; user.clearResetPasswordOTP(); await user.save(); }
  profile.invitation = { status, at: new Date(), channel: 'email' }; await profile.save(); return { status, channel: 'email', message: status === 'sent' ? 'Password setup code sent. It expires in 5 minutes.' : 'Profile saved; email delivery failed. Check SMTP configuration and retry the invitation.' };
}
r.post('/', requireFreshAuth, catchAsync(async (req, res) => {
  const body = req.body, name = text(`${body.firstName || ''} ${body.lastName || ''}`), email = text(body.email, 254).toLowerCase(), phone = text(body.phoneNumber, 50); if (!name || !email || !phone || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(400, 'Name, valid email and phone are required');
  if (await User.exists({ email })) throw new AppError(409, 'Email is already registered');
  if (body.appAccess !== false) await assertSeatAvailable(req.tenant);
  const hours = workingHours(body.workingHours || { start: '09:00', end: '18:00' }), daysOff = dayOffs(body.daysOff || ['sunday']), data = profileData(body, req.tenant), session = await mongoose.startSession(); let employee, profile;
  try { await session.withTransaction(async () => {
    const [user] = await User.create([{ name, email, phoneNumber: phone, password: crypto.randomBytes(32).toString('base64url'), role: 'employee', addedBy: req.user._id, businessOwnerId: req.user._id, verificationInfo: { verified: true }, isBlocked: body.appAccess === false }], { session });
    [employee] = await Employee.create([{ userId: user._id, owner_id: req.user._id, position: text(body.position) || 'Employee', workingHours: hours, daysOff, status: 'off', koraGoAccess: body.koraGoAccess === true }], { session });
    [profile] = await Profile.create([{ org_id: req.tenant.orgId, employee_id: employee._id, ...data, history: [{ actor: req.user._id, action: 'Employee profile created' }] }], { session });
    await NvMembership.create([{ org_id: req.tenant.orgId, user_id: user._id, role: 'employee', status: body.appAccess === false ? 'revoked' : 'active', permissions: ['business.read', 'calendar.read', 'tasks.read', 'inbox.read'], invitedBy: req.user._id }], { session });
  }); } finally { await session.endSession(); }
  const populated = await Employee.findById(employee._id).populate('userId', 'name email phoneNumber isBlocked'); const invitation = body.sendInvitation === false || body.appAccess === false ? { status: 'not_sent', message: 'Employee profile saved. Invitation not sent.' } : await invite(req, populated, profile); send(res, { employee: populated, invitation });
}));
r.get('/:id', catchAsync(async (req, res) => {
  const employee = await employeeFor(req), userId = employee.userId?._id, now = new Date(), month = new Date(now.getFullYear(), now.getMonth(), 1), since = new Date(now.getTime() - 30 * 86400000);
  const [profile, appointments, attendance, leaves, membership, files] = await Promise.all([Profile.findOne({ employee_id: employee._id, org_id: req.tenant.orgId }).lean(), Appointment.find({ ...appointmentScope(req.tenant, [userId]), appointmentDate: { $gte: since } }).populate('customer', 'name').populate('client', 'name').sort({ appointmentDate: 1, startTime: 1 }).limit(500).lean(), Attendance.find({ ...(await attendanceScope(req.tenant.orgId, [userId])), date: { $gte: since.toISOString().slice(0, 10) } }).lean(), Leave.find({ user: userId, endDate: { $gte: now } }).lean(), NvMembership.findOne({ org_id: req.tenant.orgId, user_id: userId }).select('permissions status').lean(), File.find({ org_id: req.tenant.orgId, employee_id: employee._id }).lean()]);
  const recent = appointments.filter(a => a.appointmentDate >= month), done = recent.filter(a => a.status === 'completed'), minutes = attendance.reduce((sum, a) => sum + (a.totalWorkedMinutes || 0), 0);
  send(res, { employee, profile: profile || {}, appointments, attendance, leaves, membership, files, metrics: { monthAppointments: recent.filter(a => a.status !== 'cancelled').length, completed: done.length, noShows: recent.filter(a => a.status === 'no_show').length, hoursWorked: Math.round(minutes / 60 * 10) / 10, rating: employee.avgRating > 0 ? employee.avgRating : null }, generatedAt: now });
}));
r.patch('/:id', requireFreshAuth, catchAsync(async (req, res) => {
  const employee = await employeeFor(req), body = req.body, data = profileData(body, req.tenant), name = text(`${body.firstName || ''} ${body.lastName || ''}`), email = text(body.email, 254).toLowerCase(); if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AppError(400, 'Name and valid email are required'); if (await User.exists({ email, _id: { $ne: employee.userId._id } })) throw new AppError(409, 'Email is already registered');
  if (body.appAccess !== false && employee.userId.isBlocked) await assertSeatAvailable(req.tenant);
  const hours = workingHours(body.workingHours), off = dayOffs(body.daysOff), session = await mongoose.startSession();
  try { await session.withTransaction(async () => {
    employee.position = text(body.position) || 'Employee'; employee.workingHours = hours; employee.daysOff = off; employee.koraGoAccess = body.koraGoAccess === true; await employee.save({ session });
    const blocked = body.appAccess === false; await User.updateOne({ _id: employee.userId._id }, { $set: { name, email, phoneNumber: text(body.phoneNumber, 50), isBlocked: blocked }, ...(blocked !== employee.userId.isBlocked ? { $inc: { tokenVersion: 1 } } : {}) }, { session });
    await Profile.findOneAndUpdate({ employee_id: employee._id, org_id: req.tenant.orgId }, { $set: data, $push: { history: { actor: req.user._id, action: 'Employee profile updated', at: new Date() } } }, { upsert: true, session });
    await NvMembership.updateOne({ org_id: req.tenant.orgId, user_id: employee.userId._id }, { $set: { status: blocked ? 'revoked' : 'active' }, $setOnInsert: { role: 'employee', permissions: ['business.read', 'calendar.read', 'tasks.read', 'inbox.read'] } }, { upsert: true, session });
  }); } finally { await session.endSession(); } send(res, { saved: true });
}));
r.post('/:id/invite', requireFreshAuth, catchAsync(async (req, res) => { const employee = await employeeFor(req); const profile = await Profile.findOneAndUpdate({ employee_id: employee._id, org_id: req.tenant.orgId }, { $setOnInsert: { firstName: employee.userId.name } }, { upsert: true, returnDocument: 'after' }); if (profile.invitation?.at && Date.now() - profile.invitation.at.getTime() < 60000) throw new AppError(429, 'Wait one minute before resending'); send(res, await invite(req, employee, profile)); }));
r.post('/:id/revoke-sessions', requireFreshAuth, catchAsync(async (req, res) => { const employee = await employeeFor(req); await User.updateOne({ _id: employee.userId._id }, { $inc: { tokenVersion: 1 }, $set: { refreshToken: '' } }); send(res, { revoked: true }); }));
r.patch('/:id/status', catchAsync(async (req, res) => { const employee = await employeeFor(req); if (!['working', 'on_break', 'on_leave', 'off'].includes(req.body.status)) throw new AppError(400, 'Invalid employee status'); employee.status = req.body.status; await employee.save(); send(res, employee); }));
r.post('/:id/notes', catchAsync(async (req, res) => { const employee = await employeeFor(req), body = text(req.body.body, 5000); if (!body) throw new AppError(400, 'Note is required'); send(res, await Profile.findOneAndUpdate({ employee_id: employee._id, org_id: req.tenant.orgId }, { $push: { notes: { body, author: req.user._id, at: new Date() } } }, { upsert: true, returnDocument: 'after' })); }));
r.patch('/:id/permissions', requireFreshAuth, catchAsync(async (req, res) => { const employee = await employeeFor(req), allowed = ['business.read', 'calendar.read', 'tasks.read', 'tasks.write', 'inbox.read', 'inbox.write', 'customers.read']; if (!Array.isArray(req.body.permissions) || req.body.permissions.some(value => !allowed.includes(value))) throw new AppError(400, 'Unsupported employee permission'); const current = await NvMembership.findOne({ org_id: req.tenant.orgId, user_id: employee.userId._id }).lean(), desk = current?.role === 'front_desk'; const permissions = desk ? withFrontDesk([...new Set(req.body.permissions)]) : [...new Set(req.body.permissions)]; send(res, await NvMembership.findOneAndUpdate({ org_id: req.tenant.orgId, user_id: employee.userId._id }, { $set: { permissions, role: desk ? 'front_desk' : 'employee', status: employee.userId.isBlocked ? 'revoked' : 'active' } }, { upsert: true, returnDocument: 'after' })); }));
// Front Desk access: the employee signs in to the Front Desk dashboard with their own login.
r.patch('/:id/front-desk', requireFreshAuth, catchAsync(async (req, res) => {
  if (typeof req.body.enabled !== 'boolean') throw new AppError(400, 'enabled must be true or false');
  const employee = await employeeFor(req); if (employee.userId.isBlocked && req.body.enabled) throw new AppError(409, 'Enable employee access before granting Front Desk');
  const current = await NvMembership.findOne({ org_id: req.tenant.orgId, user_id: employee.userId._id }).lean(), own = current ? ownGrants(current) : NEW_EMPLOYEE_PERMISSIONS;
  // Granting adds the desk set and remembers the employee's own grants; removing restores them.
  const permissions = req.body.enabled ? withFrontDesk(own) : own;
  const membership = await NvMembership.findOneAndUpdate({ org_id: req.tenant.orgId, user_id: employee.userId._id }, { $set: { permissions, role: req.body.enabled ? 'front_desk' : 'employee', status: employee.userId.isBlocked ? 'revoked' : 'active' } }, { upsert: true, returnDocument: 'after' });
  if (!req.body.enabled) await User.updateOne({ _id: employee.userId._id }, { $inc: { tokenVersion: 1 } });
  await logAudit(req, { action: req.body.enabled ? 'Front Desk access granted' : 'Front Desk access removed', category: 'access', entityType: 'NvMembership', entityId: membership._id });
  send(res, membership);
}));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
r.post('/:id/files', (req, res, next) => upload.single('file')(req, res, error => error ? next(new AppError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, 'File must be 5 MB or smaller')) : next()), catchAsync(async (req, res) => { const employee = await employeeFor(req); if (!req.file || !/\.(pdf|png|jpe?g|docx|xlsx|txt)$/i.test(req.file.originalname)) throw new AppError(400, 'Choose PDF, image, Office or text file'); if (await File.countDocuments({ org_id: req.tenant.orgId, employee_id: employee._id }) >= 20) throw new AppError(400, 'Maximum 20 files per employee'); const row = await File.create({ org_id: req.tenant.orgId, employee_id: employee._id, filename: text(req.file.originalname).replace(/[\r\n"\\/]/g, '_'), bytes: req.file.size, mime: req.file.mimetype, content: req.file.buffer }); const output = row.toObject(); delete output.content; send(res, output); }));
r.get('/:id/files/:fileId', catchAsync(async (req, res) => { const employee = await employeeFor(req), file = await File.findOne({ _id: validId(req.params.fileId), employee_id: employee._id, org_id: req.tenant.orgId }).select('+content'); if (!file) throw new AppError(404, 'File not found'); res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`); res.send(file.content); }));
r.post('/:id/photo', (req, res, next) => upload.single('file')(req, res, error => error ? next(new AppError(413, 'Photo must be 5 MB or smaller')) : next()), catchAsync(async (req, res) => { const employee = await employeeFor(req), file = req.file; if (!file) throw new AppError(400, 'Choose a JPEG or PNG'); const png = file.buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])), jpg = file.buffer[0] === 255 && file.buffer[1] === 216 && file.buffer[2] === 255; if (!png && !jpg) throw new AppError(400, 'Only valid JPEG and PNG photos are supported'); await Profile.findOneAndUpdate({ employee_id: employee._id, org_id: req.tenant.orgId }, { $set: { photo: { mime: png ? 'image/png' : 'image/jpeg', data: file.buffer } } }, { upsert: true }); send(res, { saved: true }); }));
r.get('/:id/photo', catchAsync(async (req, res) => { const employee = await employeeFor(req), profile = await Profile.findOne({ employee_id: employee._id, org_id: req.tenant.orgId }).select('+photo.data'); if (!profile?.photo?.data) return send(res, null); send(res, { url: `data:${profile.photo.mime};base64,${profile.photo.data.toString('base64')}` }); }));
export default r;
