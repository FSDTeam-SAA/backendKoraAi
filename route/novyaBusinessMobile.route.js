import express from 'express';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../errors/AppError.js';
import { assertId } from '../utils/novyaHelpers.js';
import { mobileIdentity } from '../controller/mobileIdentity.controller.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvBusinessTask } from '../model/novyaBusiness.model.js';
import User from '../model/user.model.js';
import Appointment from '../model/appointment.model.js';
import { dateKey, shiftDay, validDay, validTimezone } from '../utils/businessOverview.js';
import { businessWallTime } from './businessSchedule.route.js';
import { BusinessTaskDetail } from '../model/businessOperations.model.js';
import { taskWorkflow, mobileTaskView } from '../utils/businessTaskWorkflow.js';
import customerMobileTime from './customerMobileTime.route.js';

const r = express.Router();
const allowed = (scope, key) => scope.permissions.some(p => p === '*' || p === key || p === `${key.split('.')[0]}.*`);
const requireCapability = (req, key) => { if (!allowed(req.mobile, key)) throw new AppError(403, `Missing permission: ${key}`); };
r.use(catchAsync(async (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  const identity = await mobileIdentity(req.user);
  if (identity.product !== 'kora_go') throw new AppError(403, 'Customer mobile membership required');
  const id = req.headers['x-organization-id'];
  if (!id && identity.organizations.length !== 1) throw new AppError(400, 'Select an organization');
  if (id) assertId(id, 'organization');
  req.mobile = identity.organizations.find(org => org.id === (id || identity.organizations[0].id));
  if (!req.mobile) throw new AppError(403, 'Organization access not granted');
  req.org = await NvOrganization.findById(req.mobile.id).select('owner_id name').lean();
  if (!req.org) throw new AppError(403, 'Organization unavailable');
  next();
}));
r.use('/time', customerMobileTime);
function range(req, home = false) {
  const from = (home ? req.query.date : req.query.from) || dateKey(new Date(), validTimezone(req.user.timezone));
  const to = home ? from : req.query.to || from;
  if (!validDay(from) || !validDay(to) || from < '1900-01-01' || to > '2100-12-31' || to < from || Date.parse(to) - Date.parse(from) > 61 * 86400000) throw new AppError(400, 'Choose a valid range of up to 62 days');
  return { from, to };
}
async function appointmentScope(req) {
  // Legacy records have no organization: include only unambiguous owner-created records.
  const sources = [{ org_id: req.org._id }];
  if (await NvOrganization.countDocuments({ owner_id: req.org.owner_id }) === 1) sources.push({ org_id: null, createdBy: req.org.owner_id });
  const conditions = [{ $or: sources }];
  if (req.mobile.experience === 'employee') conditions.push({ employee: req.user._id });
  if (req.query.staffId) {
    assertId(req.query.staffId, 'employee');
    if (req.mobile.experience === 'employee' && String(req.user._id) !== req.query.staffId) throw new AppError(403, 'Only your own schedule is available');
    conditions.push({ employee: req.query.staffId });
  }
  if (req.query.locationId) {
    if (!req.mobile.locations.some(l => l.id === req.query.locationId)) throw new AppError(403, 'Location access not granted');
    conditions.push({ location: req.query.locationId });
  } else if (req.mobile.locations.length) conditions.push({ location: { $in: req.mobile.locations.map(l => l.id) } });
  else conditions.push({ location: { $in: [null, ''] } });
  return { $and: conditions };
}
async function appointments(req, period = {}, id) {
  const scope = await appointmentScope(req);
  if (id) scope.$and.push({ _id: id });
  else {
    const bounds = { $gte: new Date(`${shiftDay(period.from, -2)}T00:00:00Z`), $lt: new Date(`${shiftDay(period.to, 3)}T00:00:00Z`) };
    scope.$and.push({ $or: [{ startsAt: bounds }, { startsAt: null, appointmentDate: bounds }] });
  }
  const customerAccess = allowed(req.mobile, 'customers.read'), timezone = validTimezone(req.user.timezone);
  const query = Appointment.find(scope).select('appointmentDate startTime endTime startsAt endsAt timezone title service serviceSnapshot.name status location employee customer client bookingNotes __v').populate('employee', 'name').limit(1001);
  if (customerAccess) query.populate('customer', 'name').populate('client', 'name');
  const rows = await query.lean();
  if (rows.length > 1000) throw new AppError(413, 'Too many appointments. Choose a shorter period or location filter.');
  const owner = await User.findById(req.org.owner_id).select('timezone').lean();
  const minute = at => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
  return rows.map(row => {
    let start = row.startsAt, end = row.endsAt, timeUnavailable = false;
    if (!start) {
      const day = new Date(row.appointmentDate).toISOString().slice(0, 10), zone = validTimezone(row.timezone || owner?.timezone);
      try {
        start = businessWallTime(day, row.startTime, zone);
        end = businessWallTime(day, row.endTime, zone);
      } catch {
        // Preserve an explicit source-data issue rather than failing the full schedule.
        start = null; end = null; timeUnavailable = true;
      }
    }
    return { id: String(row._id), date: start ? dateKey(start, timezone) : new Date(row.appointmentDate).toISOString().slice(0, 10), startTime: start ? minute(start) : null, endTime: end ? minute(end) : null, startsAt: start ? new Date(start).toISOString() : null, endsAt: end ? new Date(end).toISOString() : null, timeUnavailable, service: row.serviceSnapshot?.name || row.service || 'Appointment', status: row.status, locationId: row.location || null, location: req.mobile.locations.find(l => l.id === row.location)?.name || null, employee: req.mobile.experience === 'owner' ? row.employee?.name || null : null, customer: customerAccess ? row.customer?.name || row.client?.name || null : null, version: row.__v || 0, ...(id && customerAccess ? { notes: row.bookingNotes || '' } : {}) };
  }).filter(row => id || row.date >= period.from && row.date <= period.to).sort((a, b) => (a.startsAt || `${a.date}~`).localeCompare(b.startsAt || `${b.date}~`));
}
function taskScope(req) {
  const scope = { org_id: req.org._id, assignee_id: req.user._id };
  if (req.query.locationId) {
    if (!req.mobile.locations.some(l => l.id === req.query.locationId)) throw new AppError(403, 'Location access not granted');
    scope.location_id = req.query.locationId;
  } else scope.$or = [{ location_id: { $in: req.mobile.locations.map(l => l.id) } }, { location_id: null }, { location_id: '' }];
  return scope;
}
const taskDto = task => ({ id: String(task._id), title: task.title, status: task.status, dueAt: task.dueAt || null, version: task.__v || 0 });
async function taskView(req, task) {
  const details = await BusinessTaskDetail.findOne({ org_id: req.org._id, task_id: task._id }).lean();
  const remainingDependencies = details?.dependsOn.length ? details.dependsOn.length - await NvBusinessTask.countDocuments({ org_id: req.org._id, _id: { $in: details.dependsOn }, status: 'completed' }) : 0;
  const remainingChecklist = details?.checklist.filter(item => !item.completed).length || 0;
  const view = mobileTaskView(task, details, task.status !== 'cancelled' && allowed(req.mobile, 'tasks.read') && allowed(req.mobile, 'tasks.write'));
  return { ...view, remainingChecklist, remainingDependencies, actions: view.actions.filter(action => action !== 'completed' || !remainingChecklist && !remainingDependencies) };
}
r.get('/home', catchAsync(async (req, res) => {
  const period = range(req, true), calendar = allowed(req.mobile, 'calendar.read'), tasks = allowed(req.mobile, 'tasks.read');
  const schedule = calendar ? await appointments(req, period) : [];
  const work = tasks ? await NvBusinessTask.find({ ...taskScope(req), status: { $nin: ['completed', 'cancelled'] } }).sort({ dueAt: 1, _id: 1 }).limit(101).lean() : [];
  res.json({ success: true, data: { organization: { id: req.mobile.id, name: req.mobile.name }, experience: req.mobile.experience, date: period.from, timezone: validTimezone(req.user.timezone), generatedAt: new Date(), capabilities: { calendar, tasks, timeReview: String(req.org.owner_id) === String(req.user._id), taskWrite: allowed(req.mobile, 'tasks.read') && allowed(req.mobile, 'tasks.write') }, appointments: schedule, tasks: work.slice(0, 100).map(taskDto), tasksTruncated: work.length > 100 } });
}));
r.get('/schedule', catchAsync(async (req, res) => {
  requireCapability(req, 'calendar.read'); const period = range(req);
  res.json({ success: true, data: { ...period, timezone: validTimezone(req.user.timezone), generatedAt: new Date(), appointments: await appointments(req, period) } });
}));
r.get('/appointments/:id', catchAsync(async (req, res) => {
  requireCapability(req, 'calendar.read'); assertId(req.params.id);
  const row = (await appointments(req, {}, req.params.id))[0];
  if (!row) throw new AppError(404, 'Appointment not found');
  res.json({ success: true, data: { ...row, timezone: validTimezone(req.user.timezone) } });
}));
r.get('/tasks/:id', catchAsync(async (req, res) => {
  requireCapability(req, 'tasks.read'); assertId(req.params.id);
  const task = await NvBusinessTask.findOne({ ...taskScope(req), _id: req.params.id }).lean();
  if (!task) throw new AppError(404, 'Own task not found');
  res.json({ success: true, data: await taskView(req, task) });
}));
r.get('/tasks', catchAsync(async (req, res) => {
  requireCapability(req, 'tasks.read');
  const filter = req.query.status || 'open', page = Number(req.query.page || 1), limit = Number(req.query.limit || 25);
  if (!['open', 'completed', 'all'].includes(filter) || !Number.isInteger(page) || page < 1 || page > 10000 || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new AppError(400, 'Choose a valid task filter and page');
  const scope = { ...taskScope(req), ...(filter === 'completed' ? { status: 'completed' } : filter === 'open' ? { status: { $nin: ['completed', 'cancelled'] } } : {}) };
  const [tasks, total] = await Promise.all([NvBusinessTask.find(scope).sort({ updatedAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(), NvBusinessTask.countDocuments(scope)]);
  res.json({ success: true, data: { tasks: tasks.map(taskDto), page, pages: Math.ceil(total / limit), total } });
}));
r.patch('/tasks/:id', catchAsync(async (req, res) => {
  requireCapability(req, 'tasks.read'); requireCapability(req, 'tasks.write'); assertId(req.params.id);
  const body = req.body;
  if (!body || typeof body !== 'object' || Array.isArray(body) || Object.keys(body).some(key => !['action', 'status', 'itemId', 'completed', 'reason', 'expectedRevision', 'operationId'].includes(key)) || !/^[a-f0-9]{64}$/.test(body.expectedRevision || '') || typeof body.operationId !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(body.operationId) || (body.reason !== undefined && (typeof body.reason !== 'string' || body.reason.length > 500))) throw new AppError(400, 'Task revision and a unique operation ID are required');
  if (body.action === 'checklist') {
    assertId(body.itemId);
    if (typeof body.completed !== 'boolean' || body.status !== undefined) throw new AppError(400, 'Choose a checklist item and completion state');
  } else if (body.action !== 'status' || !['open', 'in_progress', 'blocked', 'deferred', 'completed'].includes(body.status) || body.itemId !== undefined || body.completed !== undefined) throw new AppError(400, 'Invalid mobile task action');
  const result = await taskWorkflow({ scope: { ...taskScope(req), _id: req.params.id }, orgId: req.org._id, actorId: req.user._id, ...body, reason: body.reason?.trim() || '', mobile: true });
  const current = await NvBusinessTask.findOne({ ...taskScope(req), _id: req.params.id }).lean();
  if (!current) throw new AppError(404, 'Own task not found');
  res.json({ success: true, data: { task: await taskView(req, current), nextTaskId: result.nextTaskId, replayed: result.replayed } });
}));
export default r;
