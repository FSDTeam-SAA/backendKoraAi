import crypto from 'node:crypto';
import mongoose from 'mongoose';
import AppError from '../errors/AppError.js';
import { NvBusinessTask } from '../model/novyaBusiness.model.js';
import { BusinessTaskDetail as Detail } from '../model/businessOperations.model.js';

const operationSchema = new mongoose.Schema({
  org_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  actor_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  task_id: { type: mongoose.Schema.Types.ObjectId, required: true },
  operationId: { type: String, required: true },
  fingerprint: { type: String, required: true },
  nextTask_id: mongoose.Schema.Types.ObjectId,
}, { timestamps: true });
operationSchema.index({ org_id: 1, actor_id: 1, operationId: 1 }, { unique: true });
export const BusinessTaskOperation = mongoose.models.BusinessTaskOperation || mongoose.model('BusinessTaskOperation', operationSchema);
const hash = value => crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
export function taskRevision(task, details) {
  return hash({ task: [String(task._id), task.__v, task.updatedAt, task.title, task.description, String(task.assignee_id), task.location_id, task.status, task.dueAt], details: details ? [details.updatedAt, details.__v, details.priority, details.repeat, details.nextTask_id, details.dependsOn.map(String), details.checklist.map(i => ({ id: String(i._id), title: i.title, completed: i.completed }))] : null });
}
export const mobileTaskActions = task => task.status === 'cancelled' ? [] : task.status === 'completed' ? ['open'] : ['open', 'in_progress', 'blocked', 'deferred', 'completed'].filter(status => status !== task.status);
export function mobileTaskView(task, details, canWrite) {
  return { id: String(task._id), title: task.title, description: task.description || '', status: task.status, dueAt: task.dueAt || null, revision: taskRevision(task, details), priority: details?.priority || 'normal', repeat: details?.repeat || 'none', source: task.source || 'manual', dependencyCount: details?.dependsOn?.length || 0, checklist: (details?.checklist || []).map(item => ({ id: String(item._id), title: item.title, completed: item.completed })), canWrite, actions: canWrite ? mobileTaskActions(task) : [] };
}

// Both desktop and mobile use the same parent-task lock and completion rules.
export async function taskWorkflow({ scope, orgId, actorId, action, status, itemId, completed, reason = '', expectedRevision, operationId, mobile = false }) {
  if (operationId) await BusinessTaskOperation.init();
  const fingerprint = hash({ task: String(scope._id), action, status, itemId, completed, reason, expectedRevision });
  let output;
  try {
    await mongoose.connection.transaction(async session => {
      let task = await NvBusinessTask.findOne(scope).session(session);
      if (!task) throw new AppError(404, 'Task not found');
      let details = await Detail.findOne({ org_id: orgId, task_id: task._id }).session(session);
      const previous = operationId ? await BusinessTaskOperation.findOne({ org_id: orgId, actor_id: actorId, operationId }).session(session) : null;
      if (previous) {
        if (previous.fingerprint !== fingerprint) throw new AppError(409, 'This operation ID belongs to a different task action');
        output = { task, details, nextTaskId: previous.nextTask_id || null, replayed: true }; return;
      }
      if (expectedRevision && expectedRevision !== taskRevision(task, details)) throw new AppError(409, 'Task changed. Reload before updating.');
      if (mobile && (action === 'status' ? !mobileTaskActions(task).includes(status) : ['completed', 'cancelled'].includes(task.status))) throw new AppError(409, 'Reopen the task before making this change.');
      // Claim the same document for every checklist/status mutation. Transactions
      // retry write conflicts; a mobile revision is rechecked on that retry.
      task = await NvBusinessTask.findOneAndUpdate({ ...scope, __v: task.__v, updatedAt: task.updatedAt }, { $inc: { __v: 1 } }, { returnDocument: 'after', session });
      if (!task) throw new AppError(409, 'Task changed. Reload before updating.');
      let nextTaskId = details?.nextTask_id || null;
      if (action === 'checklist') {
        if (['completed', 'cancelled'].includes(task.status)) throw new AppError(409, 'Task is closed');
        const item = details?.checklist.id(itemId);
        if (!item) throw new AppError(404, 'Checklist item not found');
        if (item.completed !== completed) {
          item.completed = completed;
          await details.save({ session });
          task.history.push({ actor_id: actorId, at: new Date(), status: task.status, reason: [`Checklist ${item.title}: ${completed ? 'completed' : 'reopened'}`, reason].filter(Boolean).join(' — ') });
          await task.save({ session });
        }
      } else if (action === 'status') {
        if (!['open', 'in_progress', 'blocked', 'deferred', 'completed', 'cancelled'].includes(status)) throw new AppError(400, 'Invalid task status');
        if (status === 'completed' && details) {
          if (details.checklist.some(item => !item.completed)) throw new AppError(409, 'Complete every checklist item first');
          const dependencies = details.dependsOn || [];
          if (await NvBusinessTask.countDocuments({ org_id: orgId, _id: { $in: dependencies }, status: 'completed' }).session(session) !== dependencies.length) throw new AppError(409, 'Complete the dependency tasks first');
        }
        if (task.status !== status) {
          task.status = status;
          task.history.push({ actor_id: actorId, at: new Date(), status, reason: reason || 'Status updated' });
          await task.save({ session });
          if (status === 'completed' && details?.repeat && details.repeat !== 'none' && !details.nextTask_id) {
            const due = new Date(task.dueAt || Date.now());
            if (details.repeat === 'monthly') { const day = due.getUTCDate(); due.setUTCDate(1); due.setUTCMonth(due.getUTCMonth() + 1); due.setUTCDate(Math.min(day, new Date(Date.UTC(due.getUTCFullYear(), due.getUTCMonth() + 1, 0)).getUTCDate())); }
            else due.setUTCDate(due.getUTCDate() + (details.repeat === 'weekly' ? 7 : 1));
            const [next] = await NvBusinessTask.create([{ org_id: orgId, title: task.title, description: task.description, assignee_id: task.assignee_id, location_id: task.location_id, dueAt: due, source: 'recurring', createdBy: actorId, history: [{ actor_id: actorId, at: new Date(), status: 'open', reason: 'Next recurring occurrence' }] }], { session });
            await Detail.create([{ org_id: orgId, task_id: next._id, priority: details.priority, team: details.team, repeat: details.repeat, checklist: details.checklist.map(item => ({ title: item.title, completed: false })) }], { session });
            details.nextTask_id = next._id; await details.save({ session }); nextTaskId = next._id;
          }
        }
      } else throw new AppError(400, 'Unknown task action');
      if (operationId) await BusinessTaskOperation.create([{ org_id: orgId, actor_id: actorId, task_id: task._id, operationId, fingerprint, nextTask_id: nextTaskId }], { session });
      output = { task, details, nextTaskId, replayed: false };
    });
  } catch (error) {
    if (error.code === 11000) throw new AppError(409, 'This operation was already used. Reload the task.');
    throw error;
  }
  return output;
}
