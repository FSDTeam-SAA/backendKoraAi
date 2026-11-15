import mongoose from 'mongoose';
const { Schema } = mongoose;
const oid = { type: Schema.Types.ObjectId, required: true };
const checklist = new Schema({ title: { type: String, required: true, maxlength: 200 }, completed: { type: Boolean, default: false } });
const taskDetail = new Schema({
  org_id: oid, task_id: { ...oid, unique: true }, priority: { type: String, enum: ['low', 'normal', 'high', 'urgent'], default: 'normal' },
  team: { type: String, maxlength: 120 }, checklist: [checklist], dependsOn: [{ type: Schema.Types.ObjectId, ref: 'NvBusinessTask' }],
  repeat: { type: String, enum: ['none', 'daily', 'weekly', 'monthly'], default: 'none' }, nextTask_id: Schema.Types.ObjectId,
  template_id: Schema.Types.ObjectId, comments: [{ text: { type: String, maxlength: 2000 }, author: Schema.Types.ObjectId, at: { type: Date, default: Date.now } }],
}, { timestamps: true });
const template = new Schema({ org_id: oid, title: { type: String, required: true }, data: Schema.Types.Mixed, createdBy: Schema.Types.ObjectId }, { timestamps: true });
const workflow = new Schema({ org_id: oid, owner_id: oid, kind: { type: String, default: 'create_customer' }, status: { type: String, enum: ['draft', 'completed'], default: 'draft' }, step: { type: Number, default: 1 }, data: Schema.Types.Mixed, customer_id: Schema.Types.ObjectId, task_id: Schema.Types.ObjectId, completedAt: Date, revision: { type: Number, default: 1 } }, { timestamps: true });
const asset = new Schema({ org_id: oid, entity: { type: String, enum: ['task', 'request'], required: true }, entity_id: oid, filename: String, mime: String, bytes: Number, content: { type: Buffer, select: false }, uploadedBy: Schema.Types.ObjectId }, { timestamps: true });
export const BusinessTaskDetail = mongoose.model('BusinessTaskDetail', taskDetail);
export const BusinessTaskTemplate = mongoose.model('BusinessTaskTemplate', template);
export const BusinessWorkflow = mongoose.model('BusinessWorkflow', workflow);
export const BusinessOperationAsset = mongoose.model('BusinessOperationAsset', asset);
export const BusinessRequestDraft = mongoose.model('BusinessRequestDraft', new Schema({ org_id: { ...oid, unique: true }, owner_id: oid, data: Schema.Types.Mixed }, { timestamps: true }));
