import express from 'express';
import mongoose from 'mongoose';
import multer from 'multer';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../errors/AppError.js';
import { resolveTenant } from '../utils/novyaTenancy.js';
import { requireFreshAuth } from '../middleware/freshAuth.js';
import { NvBusinessTask, NvBusinessRequest } from '../model/novyaBusiness.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import Employee from '../model/employee.model.js';
import User from '../model/user.model.js';
import Customer from '../model/customer.model.js';
import Request from '../model/request.model.js';
import Leave from '../model/leave.model.js';
import { BusinessTaskDetail as Detail, BusinessTaskTemplate as Template, BusinessWorkflow as Workflow, BusinessOperationAsset as Asset, BusinessRequestDraft as RequestDraft } from '../model/businessOperations.model.js';
const r = express.Router();
const id = value => { if (!mongoose.isValidObjectId(value)) throw new AppError(400, 'Invalid record identifier'); return value; };
const text = (value, max = 2000) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const date = value => { if (!value) return undefined; const parsed = new Date(value); if (!Number.isFinite(parsed.getTime())) throw new AppError(400, 'Invalid date'); return parsed; };
const send = (res, data) => res.json({ success: true, data });
r.use(catchAsync(async (req, _res, next) => { if (req.user?.role !== 'business_owner') throw new AppError(403, 'Business owner required'); req.tenant = await resolveTenant(req, 'business.read'); if (!req.tenant.owner) throw new AppError(403, 'Organization owner required'); next(); }));
async function staffFor(t) {
  const [employees, memberships] = await Promise.all([Employee.find({ owner_id: t.ownerId }).populate('userId', 'name email').lean(), NvMembership.find({ org_id: t.orgId, status: 'active' }).populate('user_id', 'name email').lean()]);
  const owner = await User.findById(t.ownerId).select('name email').lean(); const map = new Map();
  if (owner) map.set(String(owner._id), { _id: String(owner._id), name: owner.name, role: 'Owner' });
  for (const member of memberships) if (member.user_id?._id) map.set(String(member.user_id._id), { _id: String(member.user_id._id), name: member.user_id.name, role: member.role });
  for (const employee of employees) if (employee.userId?._id) map.set(String(employee.userId._id), { _id: String(employee.userId._id), name: employee.userId.name, role: employee.position });
  return [...map.values()];
}
async function validateAssignment(t, body) {
  if (body.assignee_id && !(await staffFor(t)).some(s => s._id === String(body.assignee_id))) throw new AppError(400, 'Assignee is outside this organization');
  if (body.location_id && !t.org.locations.some(l => String(l._id) === String(body.location_id))) throw new AppError(400, 'Unknown location');
}
async function taskRecord(req, taskId = req.params.id) { const task = await NvBusinessTask.findOne({ _id: id(taskId), org_id: req.tenant.orgId }); if (!task) throw new AppError(404, 'Task not found'); return task; }
function taskFields(body) {
  const title = text(body.title, 200); if (!title) throw new AppError(400, 'Task title is required');
  return { title, description: text(body.description, 10000), assignee_id: body.assignee_id || undefined, location_id: text(body.location_id, 100), dueAt: date(body.dueAt), sharedDesk: !!body.sharedDesk };
}
async function detailFields(t, body, taskId) {
  const priority = body.priority || 'normal', repeat = body.repeat || 'none';
  if (!['low', 'normal', 'high', 'urgent'].includes(priority) || !['none', 'daily', 'weekly', 'monthly'].includes(repeat)) throw new AppError(400, 'Invalid task options');
  const checklist = (Array.isArray(body.checklist) ? body.checklist : []).slice(0, 50).map(item => ({ title: text(item.title, 200), completed: !!item.completed })).filter(item => item.title);
  const dependsOn = [...new Set((Array.isArray(body.dependsOn) ? body.dependsOn : []).map(String))].slice(0, 20);
  if (dependsOn.some(value => !mongoose.isValidObjectId(value) || value === String(taskId))) throw new AppError(400, 'Invalid task dependency');
  if (dependsOn.length !== await NvBusinessTask.countDocuments({ org_id: t.orgId, _id: { $in: dependsOn } })) throw new AppError(400, 'Dependency is outside this organization');
  // Existing dependencies must never reach the edited task, or completion could deadlock.
  if (taskId && dependsOn.length) {
    let frontier = dependsOn, seen = new Set();
    while (frontier.length) { if (frontier.includes(String(taskId))) throw new AppError(400, 'Circular task dependency'); const rows = await Detail.find({ org_id: t.orgId, task_id: { $in: frontier } }).select('dependsOn').lean(); frontier = rows.flatMap(row => row.dependsOn.map(String)).filter(value => !seen.has(value)); for (const value of frontier) seen.add(value); if (seen.size > 1000) throw new AppError(400, 'Dependency graph is too large'); }
  }
  return { priority, repeat, checklist, dependsOn, team: text(body.team, 120) };
}
r.get('/context', catchAsync(async (req, res) => send(res, { staff: await staffFor(req.tenant), ownerId: String(req.tenant.ownerId), locations: req.tenant.org.locations.map(l => ({ _id: String(l._id), name: l.name })), timezone: req.tenant.org.timezone || 'UTC' })));
r.get('/customers/search', catchAsync(async (req, res) => {
  const query = text(req.query.q, 254); if (query.length < 3) return send(res, []); const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  send(res, await Customer.find({ owner_id: req.tenant.ownerId, $or: [{ name: { $regex: escaped, $options: 'i' } }, { email: query.toLowerCase() }, { phone: query }] }).select('name email phone').limit(5).lean());
}));
r.get('/customers/:id', catchAsync(async (req, res) => { const customer = await Customer.findOne({ _id: id(req.params.id), owner_id: req.tenant.ownerId }); if (!customer) throw new AppError(404, 'Customer not found'); send(res, customer); }));
r.get('/tasks', catchAsync(async (req, res) => {
  const [tasks, details, templates] = await Promise.all([NvBusinessTask.find({ org_id: req.tenant.orgId }).sort({ createdAt: -1 }).limit(1000).lean(), Detail.find({ org_id: req.tenant.orgId }).select('-comments').lean(), Template.find({ org_id: req.tenant.orgId }).lean()]);
  const map = new Map(details.map(d => [String(d.task_id), d])); send(res, { items: tasks.map(task => ({ ...task, details: map.get(String(task._id)) || { priority: 'normal', checklist: [], dependsOn: [], repeat: 'none' } })), templates, total: await NvBusinessTask.countDocuments({ org_id: req.tenant.orgId }) });
}));
r.post('/tasks', catchAsync(async (req, res) => { await validateAssignment(req.tenant, req.body); const fields = taskFields(req.body), details = await detailFields(req.tenant, req.body); const session = await mongoose.startSession(); let task; try { await session.withTransaction(async () => { [task] = await NvBusinessTask.create([{ ...fields, org_id: req.tenant.orgId, createdBy: req.user._id, source: 'manual', history: [{ actor_id: req.user._id, at: new Date(), status: 'open', reason: 'Task created' }] }], { session }); await Detail.create([{ ...details, org_id: req.tenant.orgId, task_id: task._id }], { session }); }); } finally { await session.endSession(); } send(res, task); }));
r.post('/tasks/templates', catchAsync(async (req, res) => { await validateAssignment(req.tenant, req.body); const fields = taskFields(req.body), details = await detailFields(req.tenant, req.body); send(res, await Template.create({ org_id: req.tenant.orgId, title: fields.title, data: { ...fields, ...details }, createdBy: req.user._id })); }));
r.get('/tasks/:id', catchAsync(async (req, res) => { const task = await taskRecord(req); const [details, attachments] = await Promise.all([Detail.findOne({ task_id: task._id, org_id: req.tenant.orgId }).lean(), Asset.find({ org_id: req.tenant.orgId, entity: 'task', entity_id: task._id }).lean()]); send(res, { ...task.toObject(), details: details || { priority: 'normal', checklist: [], dependsOn: [], repeat: 'none', comments: [] }, attachments }); }));
r.patch('/tasks/:id', catchAsync(async (req, res) => { const task = await taskRecord(req); if (['completed', 'cancelled'].includes(task.status)) throw new AppError(409, 'Reopen this task before editing'); await validateAssignment(req.tenant, req.body); const fields = taskFields(req.body), details = await detailFields(req.tenant, req.body, task._id); Object.assign(task, fields); await task.save(); await Detail.findOneAndUpdate({ task_id: task._id, org_id: req.tenant.orgId }, { $set: details }, { upsert: true, returnDocument: 'after', runValidators: true }); send(res, task); }));
r.patch('/tasks/:id/checklist', catchAsync(async (req, res) => { const task = await taskRecord(req); if (['completed', 'cancelled'].includes(task.status)) throw new AppError(409, 'Task is closed'); const details = await Detail.findOne({ org_id: req.tenant.orgId, task_id: task._id }); const item = details?.checklist.id(req.body.itemId); if (!item) throw new AppError(404, 'Checklist item not found'); item.completed = req.body.completed === true; await details.save(); send(res, details); }));
r.post('/tasks/:id/comments', catchAsync(async (req, res) => { const task = await taskRecord(req), comment = text(req.body.text); if (!comment) throw new AppError(400, 'Comment is required'); send(res, await Detail.findOneAndUpdate({ org_id: req.tenant.orgId, task_id: task._id }, { $push: { comments: { text: comment, author: req.user._id, at: new Date() } } }, { upsert: true, returnDocument: 'after' })); }));
r.post('/tasks/:id/status', catchAsync(async (req, res) => {
  const task = await taskRecord(req), status = req.body.status; if (!['open', 'in_progress', 'blocked', 'deferred', 'completed', 'cancelled'].includes(status)) throw new AppError(400, 'Invalid task status');
  const session = await mongoose.startSession(); let nextTask;
  try { await session.withTransaction(async () => {
    const current = await NvBusinessTask.findOne({ _id: task._id, org_id: req.tenant.orgId }).session(session); const details = await Detail.findOne({ org_id: req.tenant.orgId, task_id: task._id }).session(session);
    if (current.status === status) return;
    if (status === 'completed' && details) { if (details.checklist.some(item => !item.completed)) throw new AppError(409, 'Complete every checklist item first'); if (await NvBusinessTask.exists({ org_id: req.tenant.orgId, _id: { $in: details.dependsOn }, status: { $ne: 'completed' } }).session(session)) throw new AppError(409, 'Complete the dependency tasks first'); }
    current.status = status; current.history.push({ actor_id: req.user._id, at: new Date(), status, reason: text(req.body.reason, 500) || 'Status updated' }); await current.save({ session });
    if (status === 'completed' && details?.repeat && details.repeat !== 'none' && !details.nextTask_id) {
      const due = new Date(current.dueAt || Date.now()); if (details.repeat === 'monthly') { const day = due.getUTCDate(); due.setUTCDate(1); due.setUTCMonth(due.getUTCMonth() + 1); const lastDay = new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() + 1, 0)).getUTCDate(); due.setUTCDate(Math.min(day, lastDay)); } else due.setUTCDate(due.getUTCDate() + (details.repeat === 'weekly' ? 7 : 1));
      [nextTask] = await NvBusinessTask.create([{ org_id: current.org_id, title: current.title, description: current.description, assignee_id: current.assignee_id, location_id: current.location_id, dueAt: due, source: 'recurring', createdBy: req.user._id, history: [{ actor_id: req.user._id, at: new Date(), status: 'open', reason: 'Next recurring occurrence' }] }], { session });
      await Detail.create([{ org_id: current.org_id, task_id: nextTask._id, priority: details.priority, team: details.team, repeat: details.repeat, checklist: details.checklist.map(item => ({ title: item.title, completed: false })) }], { session }); details.nextTask_id = nextTask._id; await details.save({ session });
    }
  }); } finally { await session.endSession(); } send(res, { task: await taskRecord(req), nextTaskId: nextTask?._id });
}));
function normalizeRequest(row, source) {
  if (source === 'business') return { ...row, source, requester: row.requestedBy?.name || 'Kora / Business', requesterId: row.requestedBy?._id, category: row.proposal?.category || row.kind, reason: row.proposal?.reason || '', isAi: !row.requestedBy, dueAt: row.expiresAt };
  if (source === 'leave') return { ...row, source, title: `${row.leaveType} · ${row.user?.name || 'Employee'}`, kind: 'employee', category: 'Employee', requester: row.user?.name || 'Employee', requesterId: row.user?._id, status: row.status.toLowerCase(), proposal: { reason: row.reason, from: row.startDate, to: row.endDate, days: row.totalDays }, decision: row.reviewedBy ? { by: row.reviewedBy, at: row.updatedAt, reason: row.reviewNote } : undefined, isAi: false };
  return { ...row, source, title: `${row.type.replaceAll('_', ' ')} · ${row.employees_id?.name || 'Employee'}`, kind: 'employee', category: 'Employee', requester: row.employees_id?.name || 'Employee', requesterId: row.employees_id?._id, proposal: { reason: row.reason, from: row.dateRange?.from, to: row.dateRange?.to, durationMinutes: row.durationMinutes }, decision: row.status !== 'pending' ? { at: row.updatedAt, reason: row.adminNote } : undefined, isAi: false };
}
async function requestRecord(req) {
  const { source, id: recordId } = req.params; id(recordId); let row;
  if (source === 'business') row = await NvBusinessRequest.findOne({ _id: recordId, org_id: req.tenant.orgId }).populate('requestedBy', 'name').lean();
  else if (source === 'employee') row = await Request.findOne({ _id: recordId, owner_id: req.tenant.ownerId }).populate('employees_id', 'name').lean();
  else if (source === 'leave') { const staffIds = await Employee.find({ owner_id: req.tenant.ownerId }).distinct('userId'); row = await Leave.findOne({ _id: recordId, user: { $in: staffIds } }).populate('user', 'name').lean(); }
  if (!row) throw new AppError(404, 'Request not found'); return normalizeRequest(row, source);
}
r.get('/requests', catchAsync(async (req, res) => {
  const staffIds = await Employee.find({ owner_id: req.tenant.ownerId }).distinct('userId');
  const [business, employee, leave, totals] = await Promise.all([NvBusinessRequest.find({ org_id: req.tenant.orgId }).populate('requestedBy', 'name').sort({ createdAt: -1 }).limit(1000).lean(), Request.find({ owner_id: req.tenant.ownerId }).populate('employees_id', 'name').sort({ createdAt: -1 }).limit(1000).lean(), Leave.find({ user: { $in: staffIds } }).populate('user', 'name').sort({ createdAt: -1 }).limit(1000).lean(), Promise.all([NvBusinessRequest.countDocuments({ org_id: req.tenant.orgId }), Request.countDocuments({ owner_id: req.tenant.ownerId }), Leave.countDocuments({ user: { $in: staffIds } })])]);
  const items = [...business.map(row => normalizeRequest(row, 'business')), ...employee.map(row => normalizeRequest(row, 'employee')), ...leave.map(row => normalizeRequest(row, 'leave'))].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)); send(res, { items, total: totals.reduce((a, b) => a + b, 0) });
}));
r.get('/request-draft', catchAsync(async (req, res) => send(res, await RequestDraft.findOne({ org_id: req.tenant.orgId }).lean())));
r.put('/request-draft', catchAsync(async (req, res) => { const body = req.body; const data = { title: text(body.title, 200), reason: text(body.reason, 5000), category: text(body.category, 30), requesterId: text(body.requesterId, 30), from: text(body.from, 40), to: text(body.to, 40), priority: text(body.priority, 20), location_id: text(body.location_id, 40), note: text(body.note), expiresAt: text(body.expiresAt, 40) }; send(res, await RequestDraft.findOneAndUpdate({ org_id: req.tenant.orgId }, { $set: { owner_id: req.user._id, data } }, { upsert: true, returnDocument: 'after' })); }));
r.post('/requests', catchAsync(async (req, res) => {
  const body = req.body, title = text(body.title, 200), reason = text(body.reason, 5000); if (!title || !reason) throw new AppError(400, 'Title and reason are required');
  const category = body.category || 'Employee'; if (!['Employee', 'Publishing', 'Finance', 'Access', 'Automation'].includes(category)) throw new AppError(400, 'Invalid request category');
  await validateAssignment(req.tenant, { assignee_id: body.requesterId, location_id: body.location_id }); const from = date(body.from), to = date(body.to); if (from && to && to < from) throw new AppError(400, 'End date must follow start date');
  const row = await NvBusinessRequest.create({ org_id: req.tenant.orgId, title, kind: 'manual', requestedBy: body.requesterId || req.user._id, proposal: { category, reason, from, to, priority: ['normal', 'high', 'urgent'].includes(body.priority) ? body.priority : 'normal', location_id: body.location_id || '', note: text(body.note), execution: 'Manual approval records a decision; domain actions require their separate workflow.' }, expiresAt: date(body.expiresAt) }); await RequestDraft.deleteOne({ org_id: req.tenant.orgId }); send(res, row);
}));
r.get('/requests/:source/:id', catchAsync(async (req, res) => { const row = await requestRecord(req); row.files = await Asset.find({ org_id: req.tenant.orgId, entity: 'request', entity_id: row._id }).lean(); send(res, row); }));
r.post('/requests/:source/:id/decision', requireFreshAuth, catchAsync(async (req, res) => {
  const row = await requestRecord(req), action = req.body.decision, reason = text(req.body.reason); if (!['approve', 'reject', 'changes', 'withdraw'].includes(action)) throw new AppError(400, 'Explicit decision required'); if (row.status !== 'pending') throw new AppError(409, 'Request already decided');
  if (row.dueAt && new Date(row.dueAt) <= new Date()) throw new AppError(409, 'Request expired');
  if (action === 'changes' && !reason) throw new AppError(400, 'Describe the changes required');
  if (row.source === 'business') {
    if (action === 'approve' && String(row.requesterId) === String(req.user._id)) throw new AppError(403, 'An independent approver is required');
    if (action === 'approve' && row.kind !== 'manual') throw new AppError(409, 'Use the domain execution endpoint for this request');
    const status = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : action === 'withdraw' ? 'withdrawn' : 'pending';
    const update = action === 'changes' ? { $set: { 'proposal.changesRequested': reason, 'proposal.changesRequestedAt': new Date() } } : { $set: { status, decision: { by: req.user._id, at: new Date(), reason }, result: { status, executionRequired: action === 'approve', message: action === 'approve' ? 'Decision saved. No external action has been executed.' : reason } } };
    const changed = await NvBusinessRequest.updateOne({ _id: row._id, org_id: req.tenant.orgId, status: 'pending' }, update); if (!changed.modifiedCount) throw new AppError(409, 'Request changed; reload before deciding');
  } else {
    if (!['approve', 'reject'].includes(action)) throw new AppError(400, 'Employee requests support approval or rejection');
    const status = action === 'approve' ? 'approved' : 'rejected';
    const filter = { _id: row._id, ...(row.source === 'employee' ? { owner_id: req.tenant.ownerId, status: 'pending' } : { user: row.requesterId, status: 'Pending' }) };
    const update = row.source === 'employee' ? { status, adminNote: reason } : { status: status[0].toUpperCase() + status.slice(1), reviewedBy: req.user._id, reviewNote: reason };
    const changed = await (row.source === 'employee' ? Request : Leave).updateOne(filter, { $set: update }); if (!changed.modifiedCount) throw new AppError(409, 'Request already decided');
  }
  send(res, await requestRecord(req));
}));
r.get('/workflows', catchAsync(async (req, res) => send(res, await Workflow.find({ org_id: req.tenant.orgId }).sort({ updatedAt: -1 }).limit(500).lean())));
r.post('/workflows/customer', catchAsync(async (req, res) => send(res, await Workflow.create({ org_id: req.tenant.orgId, owner_id: req.user._id, data: {}, step: 1 }))));
r.get('/workflows/:id', catchAsync(async (req, res) => { const row = await Workflow.findOne({ _id: id(req.params.id), org_id: req.tenant.orgId }); if (!row) throw new AppError(404, 'Workflow not found'); send(res, row); }));
const customerData = body => ({ name: text(body.name, 200), company: text(body.company, 200), email: text(body.email, 254).toLowerCase(), phone: text(body.phone, 50), customerType: text(body.customerType, 50), source: text(body.source, 120), contactChannel: ['email', 'phone', 'whatsapp'].includes(body.contactChannel) ? body.contactChannel : 'email', language: text(body.language, 80), tags: (Array.isArray(body.tags) ? body.tags : []).map(value => text(value, 50)).filter(Boolean).slice(0, 30), location: text(body.location, 300), address: text(body.address, 500), notes: text(body.notes, 10000), followUp: body.followUp === true, followUpAt: date(body.followUpAt)?.toISOString(), assignee_id: body.assignee_id || '' });
r.patch('/workflows/:id', catchAsync(async (req, res) => {
  const data = customerData(req.body.data || {}); if (data.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) throw new AppError(400, 'Invalid email address'); await validateAssignment(req.tenant, data);
  const row = await Workflow.findOneAndUpdate({ _id: id(req.params.id), org_id: req.tenant.orgId, status: 'draft', revision: req.body.revision }, { $set: { data, step: Math.min(3, Math.max(1, Number(req.body.step) || 1)) }, $inc: { revision: 1 } }, { returnDocument: 'after' }); if (!row) throw new AppError(409, 'Draft changed or completed. Reload the workflow.'); send(res, row);
}));
r.post('/workflows/:id/complete', catchAsync(async (req, res) => {
  const draft = await Workflow.findOne({ _id: id(req.params.id), org_id: req.tenant.orgId }); if (!draft) throw new AppError(404, 'Workflow not found'); if (draft.status === 'completed') return send(res, draft);
  const data = customerData(draft.data || {}); if (!data.name) throw new AppError(400, 'Customer name is required'); if (data.followUp && (!data.followUpAt || new Date(data.followUpAt) <= new Date())) throw new AppError(400, 'Choose a future follow-up date'); await validateAssignment(req.tenant, data);
  const session = await mongoose.startSession(); try { await session.withTransaction(async () => {
    const claimed = await Workflow.findOneAndUpdate({ _id: draft._id, org_id: req.tenant.orgId, status: 'draft', revision: draft.revision }, { $set: { status: 'completed', completedAt: new Date() } }, { session, returnDocument: 'after' }); if (!claimed) throw new AppError(409, 'Workflow already changed');
    const [customer] = await Customer.create([{ owner_id: req.user._id, org_id: req.tenant.orgId, name: data.name, email: data.email, phone: data.phone, location: data.location, tags: data.tags, notes: [data.company && `Company: ${data.company}`, data.source && `Source: ${data.source}`, data.language && `Language: ${data.language}`, data.address, data.notes].filter(Boolean).join('\n'), preferences: { contactChannel: data.contactChannel } }], { session });
    claimed.customer_id = customer._id;
    if (data.followUp) { const [task] = await NvBusinessTask.create([{ org_id: req.tenant.orgId, operationId: `workflow-follow-up-${draft._id}`, title: `Follow up with ${data.name}`, description: data.notes, assignee_id: data.assignee_id || req.user._id, dueAt: data.followUpAt, source: 'workflow', links: [`customer:${customer._id}`], createdBy: req.user._id }], { session }); claimed.task_id = task._id; }
    await claimed.save({ session });
  }); } finally { await session.endSession(); } send(res, await Workflow.findById(draft._id));
}));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 }, fileFilter: (_req, file, done) => done(null, /\.(pdf|png|jpe?g|webp|docx|xlsx|txt)$/i.test(file.originalname)) });
async function assetEntity(req) {
  const entity = req.query.entity, entityId = req.query.id; id(entityId); if (!['task', 'request'].includes(entity)) throw new AppError(400, 'Invalid attachment target');
  const Model = entity === 'task' ? NvBusinessTask : NvBusinessRequest; if (!await Model.exists({ _id: entityId, org_id: req.tenant.orgId })) throw new AppError(404, 'Attachment target not found'); return { entity, entity_id: entityId };
}
r.post('/assets', (req, res, next) => upload.single('file')(req, res, error => error ? next(new AppError(error.code === 'LIMIT_FILE_SIZE' ? 413 : 400, error.code === 'LIMIT_FILE_SIZE' ? 'Attachment must be 5 MB or smaller' : 'Attachment upload failed')) : next()), catchAsync(async (req, res) => {
  const target = await assetEntity(req); if (!req.file) throw new AppError(400, 'Choose a supported PDF, image, Office document or text file');
  if (await Asset.countDocuments({ org_id: req.tenant.orgId, ...target }) >= 10) throw new AppError(400, 'Maximum 10 attachments per record');
  const file = await Asset.create({ org_id: req.tenant.orgId, ...target, filename: text(req.file.originalname, 200).replace(/[\r\n"\\/]/g, '_'), mime: req.file.mimetype, bytes: req.file.size, content: req.file.buffer, uploadedBy: req.user._id }); const output = file.toObject(); delete output.content; send(res, output);
}));
r.get('/assets/:id', catchAsync(async (req, res) => { const file = await Asset.findOne({ _id: id(req.params.id), org_id: req.tenant.orgId }).select('+content'); if (!file) throw new AppError(404, 'Attachment not found'); res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`); res.send(file.content); }));
export default r;
