import AppError from '../errors/AppError.js';
import { hasCapability } from './novyaTenancy.js';
import { validTimezone } from './businessOverview.js';
import Employee from '../model/employee.model.js';
import Leave from '../model/leave.model.js';
import User from '../model/user.model.js';
import Appointment from '../model/appointment.model.js';
import { OwnerSettings } from '../model/businessOwnerSettings.model.js';
// A business that has not set up locations still runs one Front Desk at an implicit main location.
export const DEFAULT_DESK_LOCATION = 'main';
export const deskLocations = org => (org.locations || []).length ? org.locations.filter(l => l.active !== false) : [{ _id: DEFAULT_DESK_LOCATION, name: 'Main location' }];
// Records without a location (created before locations existed) belong to the whole organization.
const UNASSIGNED = ['', null, DEFAULT_DESK_LOCATION];
export const deskLocationScope = (tenant, field = 'location_id') => tenant.locationIds.length ? { [field]: { $in: [...tenant.locationIds, ...UNASSIGNED] } } : {};
export function deskCapability(tenant, permission) {
  if (!tenant.owner && !hasCapability(tenant.membership?.permissions, permission)) throw new AppError(403, 'Organization capability not granted');
}
export function deskLocation(tenant, value) {
  if (!deskLocations(tenant.org).some(l => String(l._id) === String(value)) || tenant.locationIds.length && !tenant.locationIds.includes(String(value))) throw new AppError(403, 'Location not granted');
  return String(value);
}
export const taskTransitions = { open: ['in_progress', 'cancelled'], in_progress: ['blocked', 'deferred', 'completed', 'cancelled'], blocked: ['in_progress', 'cancelled'], deferred: ['in_progress', 'cancelled'] };
export function requireRevision(body, record) {
  if (!Number.isInteger(body.revision) || body.revision !== record.__v) throw new AppError(409, 'Record changed. Refresh before saving; your draft is preserved.');
}
// Customers and services the owner created before the organization record existed have no org_id.
export const deskOwned = tenant => ({ $or: [{ org_id: tenant.orgId }, { org_id: null, owner_id: tenant.ownerId }] });
// Legacy appointments have no org_id; like the owner calendar, they belong to the owner and the owner's team.
export async function deskAppointmentOwnership(tenant) {
  const team = await Employee.find({ owner_id: tenant.ownerId }).select('userId').lean();
  return { $or: [{ org_id: tenant.orgId }, { org_id: null, $or: [{ createdBy: tenant.ownerId }, { employee: { $in: team.map(e => e.userId).filter(Boolean) } }] }] };
}
export async function deskTimezone(ownerId) {
  const [user, settings] = await Promise.all([User.findById(ownerId).select('timezone').lean(), OwnerSettings.findOne({ owner_id: ownerId }).select('sections.language.timezone').lean()]);
  return validTimezone(user?.timezone || settings?.sections?.language?.timezone || 'UTC');
}
const toMinutes = value => { const [h, m] = String(value).split(':').map(Number); return h * 60 + m; };
export function wallClock(date, timezone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'long', hourCycle: 'h23' }).formatToParts(new Date(date)).map(part => [part.type, part.value]));
  return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday.toLowerCase(), minutes: Number(p.hour) * 60 + Number(p.minute) };
}
// Converts a business wall-clock date and time to an instant in the business timezone.
export function wallTime(day, time, timezone) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return null;
  const target = Date.parse(`${day}T${time}:00Z`); let candidate = target;
  for (let i = 0; i < 4; i++) { const p = wallClock(candidate, timezone), offset = target - Date.parse(`${p.day}T${p.time}:00Z`); if (!offset) return new Date(candidate); candidate += offset; }
  return null;
}
// Legacy appointments store a date plus wall-clock strings; the owner calendar reads them the same way.
export function deskAppointmentTimes(row, timezone) {
  if (row.startsAt) return { startsAt: new Date(row.startsAt), endsAt: row.endsAt ? new Date(row.endsAt) : null };
  if (!row.appointmentDate || !row.startTime) return null;
  const day = new Date(row.appointmentDate).toISOString().slice(0, 10), startsAt = wallTime(day, row.startTime, timezone);
  return startsAt ? { startsAt, endsAt: row.endTime ? wallTime(day, row.endTime, timezone) : null } : null;
}
export function presentAppointment(row, timezone) {
  if (!row || row.startsAt) return row;
  const times = deskAppointmentTimes(row, timezone);
  return { ...row, ...(times || {}), legacySchedule: true };
}
// Without availability rules the owner's team schedule applies: working hours, days off and approved leave.
export async function assertTeamSchedule({ tenant, employee, start, end, timezone }) {
  const a = wallClock(start, timezone), z = wallClock(end, timezone);
  if (a.day !== z.day && !(z.time === '00:00' && +end - +start <= 86400000)) throw new AppError(409, 'An appointment must start and end on the same day');
  const record = await Employee.findOne({ userId: employee, owner_id: tenant.ownerId }).select('workingHours daysOff').lean();
  // Team-schedule bookings belong to the owner's team; anyone else needs NOVYA availability rules first.
  if (!record) throw new AppError(409, 'This person has no team schedule. Choose a team member, or ask the business owner to set their availability.');
  if ((record.daysOff || []).map(day => String(day).toLowerCase()).includes(a.weekday)) throw new AppError(409, `This employee does not work on ${a.weekday[0].toUpperCase()}${a.weekday.slice(1)}s`);
  const hours = record.workingHours || {}, endMinutes = a.day === z.day ? z.minutes : 1440;
  if (hours.start && hours.end && (a.minutes < toMinutes(hours.start) || endMinutes > toMinutes(hours.end))) throw new AppError(409, `Outside this employee's working hours (${hours.start}-${hours.end}, ${timezone})`);
  if (await Leave.exists({ user: employee, status: 'Approved', startDate: { $lte: new Date(`${a.day}T23:59:59.999Z`) }, endDate: { $gte: new Date(`${a.day}T00:00:00.000Z`) } })) throw new AppError(409, 'This employee is on approved leave that day');
}
// Reservation blocks only cover canonical bookings, so legacy bookings of the same employee are checked here too.
export async function assertNoOverlap({ employee, start, end, timezone, excludeId = null }) {
  const rows = await Appointment.find({ $and: [{ employee, status: { $in: ['upcoming', 'started', 'ongoing', 'rescheduled'] }, ...(excludeId ? { _id: { $ne: excludeId } } : {}) }, { $or: [{ startsAt: { $lt: end }, endsAt: { $gt: start } }, { startsAt: null, appointmentDate: { $gte: new Date(+start - 2 * 86400000), $lt: new Date(+end + 2 * 86400000) } }] }] }).select('startsAt endsAt appointmentDate startTime endTime').lean();
  if (rows.some(row => { const t = deskAppointmentTimes(row, timezone); return t?.startsAt && t.endsAt && t.startsAt < end && t.endsAt > start; })) throw new AppError(409, 'This employee already has an appointment at that time. Choose another time.');
}
