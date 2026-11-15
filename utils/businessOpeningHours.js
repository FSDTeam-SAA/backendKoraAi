import { OwnerSettings } from '../model/businessOwnerSettings.model.js';
import User from '../model/user.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import AppError from '../errors/AppError.js';
const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
function validTimezone(value, fallback = 'UTC') { try { new Intl.DateTimeFormat('en', { timeZone: value }); return value || fallback; } catch { return fallback; } }
export async function loadBusinessOpeningHours(ownerId, locationId, fallbackTimezone = 'UTC') {
  if (!ownerId) return null;
  const org = /^[a-f\d]{24}$/i.test(String(locationId || '')) ? await NvOrganization.findOne({ owner_id: ownerId }).select('locations').lean() : null;
  if (org && !org.locations.some(location => String(location._id) === String(locationId) && location.active)) return { weekly: {}, timezone: validTimezone(fallbackTimezone), disabled: true };
  const settings = await OwnerSettings.findOne({ owner_id: ownerId }).select('sections.hours sections.locationHours sections.language.timezone').lean();
  // Merely opening Settings must never silently apply default hours to an existing business.
  const weekly = { ...(settings?.sections?.hours || {}), ...(locationId ? settings?.sections?.locationHours?.[String(locationId)] || {} : {}) };
  if (!Object.keys(weekly).length) return null;
  const user = await User.findById(ownerId).select('timezone').lean();
  return { weekly, timezone: validTimezone(settings?.sections?.language?.timezone || user?.timezone, validTimezone(fallbackTimezone)) };
}
export function openingHoursForDate(policy, day) {
  if (!policy) return null;
  if (policy.disabled) return { closed: true };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day))) throw new AppError(400, 'Valid appointment day required');
  const value = policy.weekly[weekdays[new Date(`${day}T12:00:00Z`).getUTCDay()]];
  if (value === undefined || value === '') return null;
  if (value === 'closed') return { closed: true };
  const [start, end] = value.split('-'), minutes = value => { const [h, m] = value.split(':').map(Number); return h * 60 + m; };
  return { closed: false, startMinute: minutes(start), endMinute: minutes(end) };
}
export function insideBusinessOpeningHours(policy, start, end) {
  if (!policy) return true;
  const parts = date => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: policy.timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(date).map(p => [p.type, p.value]));
  const a = parts(start), b = parts(end), day = `${a.year}-${a.month}-${a.day}`, endDay = `${b.year}-${b.month}-${b.day}`, hours = openingHoursForDate(policy, day);
  if (!hours) return true;
  return !hours.closed && day === endDay && start < end && Number(a.hour) * 60 + Number(a.minute) + Number(a.second) / 60 + start.getUTCMilliseconds() / 60000 >= hours.startMinute && Number(b.hour) * 60 + Number(b.minute) + Number(b.second) / 60 + end.getUTCMilliseconds() / 60000 <= hours.endMinute;
}
export async function assertBusinessOpeningHours({ ownerId, locationId, start, end, timezone = 'UTC' }) {
  const policy = await loadBusinessOpeningHours(ownerId, locationId, timezone);
  if (!insideBusinessOpeningHours(policy, start, end)) throw new AppError(409, 'This time is outside the business location opening hours');
}
export async function assertBusinessWallClockHours({ ownerId, locationId, day, startMinute, endMinute }) {
  const policy = await loadBusinessOpeningHours(ownerId, locationId), hours = openingHoursForDate(policy, day);
  if (hours && (hours.closed || startMinute < hours.startMinute || endMinute > hours.endMinute)) throw new AppError(409, 'This time is outside the business location opening hours');
}
