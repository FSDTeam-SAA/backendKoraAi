import express from 'express';
import mongoose from 'mongoose';
import AppError from '../errors/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { ownerContext } from '../controller/businessOverview.controller.js';
import { appointmentDay, dateKey, shiftDay, validDay, validTimezone } from '../utils/businessOverview.js';
import Appointment from '../model/appointment.model.js';
import Calendar from '../model/calendar.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvAvailabilityRule, NvReservationBlock } from '../model/novyaBooking.model.js';
import Service from '../model/service.model.js';
import { assertId } from '../utils/novyaHelpers.js';
import { bookingTimes, insideAvailability } from '../utils/novyaBooking.js';
import { assertBusinessOpeningHours } from '../utils/businessOpeningHours.js';
import { requireFreshAuth } from '../middleware/freshAuth.js';
import { updateAppointment } from '../controller/appointment.controller.js';
const r = express.Router();
export function businessWallTime(day, time, timezone) {
  if (!validDay(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new AppError(400, 'Choose a valid date and time');
  const target = Date.parse(`${day}T${time}:00Z`);
  let candidate = target;
  const local = value => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(value)).map(part => [part.type, part.value]));
  for (let i = 0; i < 4; i++) { const p = local(candidate), offset = target - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`); if (!offset) return new Date(candidate); candidate += offset; }
  throw new AppError(400, 'This local time does not exist because the timezone clock changes. Choose another time.');
}
async function ownedAppointment(req) {
  assertId(req.params.id); const context = await ownerContext(req);
  const row = await Appointment.findOne({ $and: [{ _id: req.params.id }, context.scope] });
  if (!row) throw new AppError(404, 'Appointment not found');
  return { row, context };
}
r.get('/appointments/:id', catchAsync(async (req, res) => {
  const { row, context } = await ownedAppointment(req); await row.populate([{ path: 'customer', select: 'name email phone profileImage' }, { path: 'client', select: 'name email phoneNumber profileImage' }, { path: 'employee', select: 'name email profileImage' }, { path: 'createdBy', select: 'name' }]);
  const timezone = validTimezone(req.user.timezone || 'UTC'), minute = value => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));
  const org = context.org ? await NvOrganization.findById(context.org._id).select('locations').lean() : null;
  res.json({ success: true, data: { ...row.toObject(), displayDate: appointmentDay(row, timezone), startTime: row.startsAt ? minute(row.startsAt) : row.startTime, endTime: row.endsAt ? minute(row.endsAt) : row.endTime, locationLabel: org?.locations.find(location => String(location._id) === row.location)?.name || row.location, service: row.serviceSnapshot?.name || row.service, timezone } });
}));
r.put('/appointments/:id', requireFreshAuth, catchAsync(async (req, res, next) => {
  const { row, context } = await ownedAppointment(req);
  // Bookings made through the dashboard's simple dialog have no org/instant fields; the
  // original update handler owns those (same field names, with its own conflict checks).
  if (!row.org_id || !row.startsAt) return updateAppointment(req, res, next);
  if (Object.keys(req.body).some(key => !['appointmentDate', 'startTime', 'endTime', 'status', 'title', 'color', 'bookingNotes', 'service', 'location'].includes(key))) throw new AppError(400, 'Unknown appointment field');
  if (req.body.service !== undefined && req.body.service !== (row.serviceSnapshot?.name || row.service) || req.body.location !== undefined && req.body.location !== row.location) throw new AppError(409, 'The booked service and location are fixed. Create a new booking to change them.');
  if (['completed', 'cancelled', 'no_show'].includes(row.status)) throw new AppError(409, 'This appointment is closed');
  const patch = {};
  for (const key of ['title', 'bookingNotes', 'color']) if (req.body[key] !== undefined) { if (typeof req.body[key] !== 'string' || req.body[key].length > (key === 'bookingNotes' ? 500 : 160)) throw new AppError(400, 'Invalid appointment details'); patch[key] = req.body[key].trim(); }
  const reschedule = !!(req.body.appointmentDate || req.body.startTime || req.body.endTime), cancel = req.body.status === 'cancelled';
  if (req.body.status !== undefined && !cancel) throw new AppError(400, 'Use appointment state actions for this transition');
  if (reschedule && cancel) throw new AppError(400, 'Choose either reschedule or cancellation');
  if ((reschedule || cancel) && !['upcoming', 'rescheduled'].includes(row.status)) throw new AppError(409, 'Only upcoming appointments can be changed');
  let times;
  if (reschedule) {
    const timezone = validTimezone(req.user.timezone || row.timezone || 'UTC');
    const start = businessWallTime(req.body.appointmentDate, req.body.startTime, timezone), requestedEnd = businessWallTime(req.body.appointmentDate, req.body.endTime, timezone);
    const service = await Service.findOne({ _id: row.service_id, org_id: row.org_id, isActive: true, archivedAt: null });
    if (!service) throw new AppError(409, 'The booked service is unavailable');
    times = bookingTimes(start, row.serviceSnapshot?.duration, service.bufferBefore, service.bufferAfter);
    if (times.end.getTime() !== requestedEnd.getTime()) throw new AppError(400, `The booked service duration is ${row.serviceSnapshot?.duration} minutes. Keep this duration when rescheduling.`);
    const rules = await NvAvailabilityRule.find({ org_id: row.org_id, staff_id: row.employee, location_id: row.location, active: true }).lean();
    const blockedEnd = new Date(times.blocks.at(-1).getTime() + 60000);
    if (!rules.some(rule => insideAvailability(rule, times.blocks[0], blockedEnd))) throw new AppError(409, 'The employee is unavailable at that time');
    await assertBusinessOpeningHours({ ownerId: context.org.owner_id, locationId: row.location, start: times.blocks[0], end: blockedEnd, timezone: row.timezone });
    patch.startsAt = times.start; patch.endsAt = times.end; patch.appointmentDate = new Date(`${times.start.toISOString().slice(0, 10)}T00:00:00Z`); patch.startTime = times.start.toISOString().slice(11, 16); patch.endTime = times.end.toISOString().slice(11, 16); patch.status = 'rescheduled';
  }
  if (cancel) { patch.status = 'cancelled'; patch.cancelledAt = new Date(); patch.cancelledBy = req.user._id; }
  if (!Object.keys(patch).length) throw new AppError(400, 'No changes supplied');
  const event = { action: cancel ? 'cancelled' : reschedule ? 'rescheduled' : 'updated', actor: String(req.user._id), at: new Date(), before: { startsAt: row.startsAt, endsAt: row.endsAt, status: row.status }, after: patch };
  if (reschedule || cancel) {
    const session = await mongoose.startSession();
    try { await session.withTransaction(async () => {
      const changed = await Appointment.updateOne({ _id: row._id, org_id: row.org_id, startsAt: row.startsAt, updatedAt: row.updatedAt, status: row.status }, { $set: patch, $push: { history: event } }, { session, runValidators: true });
      if (!changed.modifiedCount) throw new AppError(409, 'Appointment changed. Refresh before saving.');
      await NvReservationBlock.deleteMany({ appointment_id: row._id, org_id: row.org_id }, { session });
      if (reschedule) await NvReservationBlock.insertMany(times.blocks.map(at => ({ org_id: row.org_id, staff_id: row.employee, at, attempt_id: row.bookingAttempt_id, appointment_id: row._id })), { session });
    }); } catch (error) { if (error.code === 11000) throw new AppError(409, 'This appointment time was just booked. Choose another time.'); throw error; } finally { await session.endSession(); }
  } else { const result = await Appointment.updateOne({ _id: row._id, org_id: row.org_id, updatedAt: row.updatedAt }, { $set: patch, $push: { history: event } }, { runValidators: true }); if (!result.modifiedCount) throw new AppError(409, 'Appointment changed. Refresh before saving.'); }
  res.json({ success: true, data: { _id: row._id, ...patch } });
}));
r.get('/', catchAsync(async (req, res) => {
  const context = await ownerContext(req), timezone = validTimezone(req.user.timezone || 'UTC');
  const from = req.query.from, to = req.query.to;
  if (!validDay(from) || !validDay(to) || to < from || Date.parse(to) - Date.parse(from) > 93 * 86400000) throw new AppError(400, 'Choose a valid calendar range up to 93 days');
  const start = new Date(`${shiftDay(from, -1)}T00:00:00Z`), end = new Date(`${shiftDay(to, 2)}T00:00:00Z`);
  const range = { $or: [{ startsAt: { $gte: start, $lt: end } }, { startsAt: null, appointmentDate: { $gte: start, $lt: end } }] };
  const [appointments, events, org] = await Promise.all([
    Appointment.find({ $and: [context.scope, range] }).select('appointmentDate startsAt endsAt startTime endTime title customer client service serviceSnapshot.name employee status color').populate('customer', 'name').populate('client', 'name').populate('employee', 'name').sort({ startsAt: 1, appointmentDate: 1 }).limit(1001).lean(),
    Calendar.find({ user_id: req.user._id, related_appointment_id: null, start_time: { $lt: end }, end_time: { $gt: start } }).select('title start_time end_time notes color allDay').sort({ start_time: 1 }).limit(1001).lean(),
    NvOrganization.findOne({ owner_id: req.user._id }).select('integrations locations').lean(),
  ]);
  const minute = value => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));
  const rows = appointments.slice(0, 1000).map(row => ({ _id: String(row._id), date: appointmentDay(row, timezone), startTime: row.startsAt ? minute(row.startsAt) : row.startTime, endTime: row.endsAt ? minute(row.endsAt) : row.endTime, title: row.customer?.name || row.client?.name || row.title || 'Appointment', service: row.serviceSnapshot?.name || row.service || '', employeeId: String(row.employee?._id || ''), employeeName: row.employee?.name || '', status: row.status, color: row.color || '' })).filter(row => row.date >= from && row.date <= to);
  const blocks = events.slice(0, 1000).map(row => ({ _id: String(row._id), title: row.title, date: dateKey(row.start_time, timezone), endDate: dateKey(row.end_time, timezone), startTime: minute(row.start_time), endTime: minute(row.end_time), notes: row.notes, color: row.color, allDay: row.allDay }));
  res.json({ success: true, data: { timezone, today: dateKey(new Date(), timezone), appointments: rows, blocks, employees: context.employees.map(row => ({ _id: String(row._id), userId: String(row.userId?._id || ''), name: row.userId?.name || 'Team member', position: row.position, workingHours: row.workingHours, daysOff: row.daysOff })), integration: org?.integrations.find(row => ['google_calendar', 'google-calendar', 'googlecalendar'].includes(row.provider)) ? { provider: 'Google Calendar', status: org.integrations.find(row => ['google_calendar', 'google-calendar', 'googlecalendar'].includes(row.provider)).status } : { provider: 'Google Calendar', status: 'disconnected' }, locations: org?.locations || [], truncated: appointments.length > 1000 || events.length > 1000 } });
}));
export default r;
