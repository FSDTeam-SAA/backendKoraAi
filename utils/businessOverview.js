const DAY = 86400000;
const active = new Set(['upcoming', 'rescheduled', 'started', 'ongoing']);
export const shiftDay = (key, amount) => new Date(Date.parse(`${key}T00:00:00Z`) + amount * DAY).toISOString().slice(0, 10);
export function validDay(key) {
  return typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) && !Number.isNaN(Date.parse(key)) && new Date(key).toISOString().slice(0, 10) === key;
}
export function validTimezone(value) {
  try { new Intl.DateTimeFormat('en', { timeZone: value }).format(); return value || 'UTC'; } catch { return 'UTC'; }
}
export function dateKey(date, timezone = 'UTC') {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(date));
  const part = key => parts.find(p => p.type === key)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export const monday = key => shiftDay(key, -((new Date(key).getUTCDay() + 6) % 7));
export const changePercent = (now, before) => before > 0 ? Math.round((now - before) / before * 100) : null;
const timeMinutes = value => { const [h, m] = String(value || '').split(':').map(Number); return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null; };
export function appointmentDay(appointment, timezone) {
  return appointment.startsAt ? dateKey(appointment.startsAt, timezone) : new Date(appointment.appointmentDate).toISOString().slice(0, 10);
}
function appointmentMinutes(appointment, timezone) {
  if (!appointment.startsAt) return [timeMinutes(appointment.startTime), timeMinutes(appointment.endTime)];
  const minute = date => { const parts = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(date)); return Number(parts.find(p => p.type === 'hour')?.value) * 60 + Number(parts.find(p => p.type === 'minute')?.value); };
  const start = minute(appointment.startsAt), end = appointment.endsAt ? minute(appointment.endsAt) : timeMinutes(appointment.endTime);
  return [start, end !== null && end < start ? 1440 : end];
}
// Count occupied minutes once even when appointments overlap, and exclude time outside a shift.
export function occupancyForDay(appointments, employees, day, timezone) {
  const weekday = new Date(day).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
  let capacity = 0, occupied = 0;
  for (const employee of employees) {
    if (employee.daysOff?.map(d => d.toLowerCase()).includes(weekday) || employee.status === 'on_leave') continue;
    const start = timeMinutes(employee.workingHours?.start), end = timeMinutes(employee.workingHours?.end);
    if (start === null || end === null || end <= start) continue;
    capacity += end - start;
    const id = String(employee.userId?._id || employee.userId);
    const intervals = appointments.filter(a => String(a.employee?._id || a.employee) === id && a.status !== 'cancelled' && a.status !== 'no_show' && appointmentDay(a, timezone) === day)
      .map(a => appointmentMinutes(a, timezone)).filter(([s, e]) => s !== null && e !== null && e > s)
      .map(([s, e]) => [Math.max(s, start), Math.min(e, end)]).filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
    let until = start;
    for (const [s, e] of intervals) { occupied += Math.max(0, e - Math.max(s, until)); until = Math.max(until, e); }
  }
  return { percent: capacity ? Math.round(occupied / capacity * 100) : null, occupiedMinutes: occupied, capacityMinutes: capacity };
}
export function buildOverview({ appointments = [], employees = [], today, weekStart, timezone = 'UTC' }) {
  const currentWeek = monday(today), previousWeek = shiftDay(currentWeek, -7);
  const booked = appointments.filter(a => a.status !== 'cancelled');
  const byDay = key => booked.filter(a => appointmentDay(a, timezone) === key);
  const todayRows = byDay(today), thisWeek = booked.filter(a => { const d = appointmentDay(a, timezone); return d >= currentWeek && d < shiftDay(currentWeek, 7); });
  const lastWeek = booked.filter(a => { const d = appointmentDay(a, timezone); return d >= previousWeek && d < currentWeek; });
  const days = Array.from({ length: 7 }, (_, i) => { const date = shiftDay(weekStart, i); return { date, count: byDay(date).length }; });
  const occupancy = occupancyForDay(appointments, employees, today, timezone);
  return {
    today, timezone, weekStart, days,
    kpis: { today: todayRows.length, remaining: todayRows.filter(a => active.has(a.status)).length, todayChange: changePercent(todayRows.length, byDay(shiftDay(today, -7)).length), week: thisWeek.length, weekChange: changePercent(thisWeek.length, lastWeek.length), activeStaff: employees.filter(e => ['working', 'on_break'].includes(e.status)).length, totalStaff: employees.length, onLeave: employees.filter(e => e.status === 'on_leave').length, occupancy: occupancy.percent, occupiedMinutes: occupancy.occupiedMinutes, capacityMinutes: occupancy.capacityMinutes },
    trends: Array.from({ length: 7 }, (_, i) => { const date = shiftDay(currentWeek, i); return { date, count: byDay(date).length, occupancy: occupancyForDay(appointments, employees, date, timezone).percent }; }),
    schedule: appointments.filter(a => { const d = appointmentDay(a, timezone); return d >= weekStart && d < shiftDay(weekStart, 7); }).map(a => ({ _id: String(a._id), date: appointmentDay(a, timezone), startTime: a.startsAt ? new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(a.startsAt)) : a.startTime, endTime: a.endTime, customer: a.customer?.name || a.client?.name || a.title || 'Appointment', employee: a.employee?.name || '', service: a.serviceSnapshot?.name || a.service || '', status: a.status })).sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)),
  };
}
