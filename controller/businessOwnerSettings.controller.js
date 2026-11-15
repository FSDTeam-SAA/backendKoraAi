import mongoose from 'mongoose';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../errors/AppError.js';
import { assertId } from '../utils/novyaHelpers.js';
import { NvOrganization, NvInvoice, NvUsageRecord } from '../model/novyaOrg.model.js';
import { NvUsageCounter, NvBillingPolicy } from '../model/novyaBilling.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { NvTenantAccess } from '../model/novyaTenantAccess.model.js';
import { NvProviderEvent, NvOutbox } from '../model/novyaProvider.model.js';
import { NvAudit } from '../model/novyaSettings.model.js';
import Subscription from '../model/subscription.model.js';
import SubscriptionPlan from '../model/subscriptionPlan.model.js';
import User from '../model/user.model.js';
import Customer from '../model/customer.model.js';
import Employee from '../model/employee.model.js';
import Appointment from '../model/appointment.model.js';
import { ownerContext } from './businessOverview.controller.js';
import { BusinessKnowledge } from '../model/businessKnowledge.model.js';
import { OwnerSettings, OwnerSettingsAudit, OwnerPrivacyRequest, OwnerCustomField, OwnerCustomFieldValues, OwnerDataJob } from '../model/businessOwnerSettings.model.js';
import { ownerSettingsSchema, sectionDefaults, validateSection } from '../utils/businessOwnerSettings.js';
import { planCatalog } from '../utils/novyaPlanCatalog.js';
import { effectiveEntitlements, assertEntitlement } from '../utils/novyaEntitlements.js';
import { isStripeConfigured } from '../utils/stripe.js';

const send = (res, data) => res.json({ success: true, data });
const audit = (req, action, section = '', detail = '') => OwnerSettingsAudit.create({ owner_id: req.user._id, action, section, detail });
const text = (value, label, max = 200, required = false) => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new AppError(400, `Invalid ${label}`);
  return value.trim();
};
async function orgFor(req, required = false) {
  const org = await NvOrganization.findOne({ owner_id: req.user._id });
  if (required && !org) throw new AppError(409, 'Complete business onboarding first');
  return org;
}
export const settingsOwner = catchAsync(async (req, _res, next) => {
  if (req.user?.role !== 'business_owner') throw new AppError(403, 'Business owner access required');
  const org = await orgFor(req);
  if (org && ['suspended', 'churned'].includes(org.status) && req.method !== 'GET') throw new AppError(403, 'Organization operations are restricted');
  next();
});
export const getOwnerPreferences = catchAsync(async (req, res) => {
  const settings = await OwnerSettings.findOne({ owner_id: req.user._id }).lean();
  send(res, Object.fromEntries(['appearance', 'accessibility', 'language'].map(key => [key, { ...sectionDefaults(key), ...settings?.sections?.[key] }])));
});
export const getOwnerSettings = catchAsync(async (req, res) => {
  const org = await orgFor(req), scope = org ? { org_id: org._id } : { _id: null };
  const [settings, subscription, invoices, counters, usage, policy, members, access, events, outbox, privacy, fields, jobs, changes, platformAudit, customers] = await Promise.all([
    OwnerSettings.findOne({ owner_id: req.user._id }).lean(),
    Subscription.findOne({ owner_id: req.user._id }).populate('plan_id', 'name slug price').select('-stripeCustomerId -stripeSubscriptionId').lean(),
    NvInvoice.find(scope).sort({ issuedAt: -1 }).limit(100).select('-stripeInvoiceId -stripePaymentIntentId').lean(),
    NvUsageCounter.find(scope).sort({ period: -1 }).limit(100).lean(),
    NvUsageRecord.find(scope).sort({ period: -1 }).limit(12).lean(),
    NvBillingPolicy.findOne(scope).select('onLimit monthlyCapEur overageConsent').lean(),
    NvMembership.find(scope).populate('user_id', 'name email mfa.enabled').select('user_id role status locationIds permissions expiresAt').lean(),
    NvTenantAccess.find(scope).populate('actor_id', 'name email').select('actor_id purpose scope status expiresAt createdAt').sort({ createdAt: -1 }).limit(50).lean(),
    NvProviderEvent.find(scope).select('provider kind status processedAt error createdAt').sort({ createdAt: -1 }).limit(50).lean(),
    NvOutbox.find(scope).select('kind status attempts nextAttemptAt error createdAt').sort({ createdAt: -1 }).limit(50).lean(),
    OwnerPrivacyRequest.find({ owner_id: req.user._id }).sort({ createdAt: -1 }).limit(100).lean(),
    OwnerCustomField.find({ owner_id: req.user._id }).sort({ createdAt: -1 }).lean(),
    OwnerDataJob.find({ owner_id: req.user._id }).sort({ createdAt: -1 }).limit(100).lean(),
    OwnerSettingsAudit.find({ owner_id: req.user._id }).sort({ createdAt: -1 }).limit(100).lean(),
    NvAudit.find({ actor_id: req.user._id }).select('action category entityType entityName createdAt').sort({ createdAt: -1 }).limit(100).lean(),
    Customer.countDocuments({ owner_id: req.user._id }),
  ]);
  const checkoutPlans = await SubscriptionPlan.find({ isActive: true, catalogVersion: 1 }).select('canonicalSlug monthlyPrice stripeMonthlyPriceId').lean();
  const paid = !!await Subscription.exists({ owner_id: req.user._id, stripeSubscriptionId: { $nin: ['', null] } });
  const values = Object.fromEntries(Object.keys(ownerSettingsSchema).map(key => [key, { ...sectionDefaults(key), ...settings?.sections?.[key] }]));
  // Existing profile is canonical. It must not be replaced by stale preference values.
  for (const key of ['name', 'phoneNumber', 'jobTitle', 'bio']) values.profile[key] = req.user[key] || '';
  if (req.user.timezone) values.language.timezone = req.user.timezone;
  send(res, {
    schema: ownerSettingsSchema, values, revision: settings?.revision || 0, locationHours: settings?.sections?.locationHours || {},
    profile: { name: req.user.name, email: req.user.email, phoneNumber: req.user.phoneNumber, profileImage: req.user.profileImage, mfaEnabled: !!req.user.mfa?.enabled, emailVerified: !!req.user.verificationInfo?.verified, createdAt: req.user.createdAt },
    organization: org ? { _id: org._id, name: org.name, legalName: org.legalName, industry: org.industry, country: org.country, region: org.region, locations: org.locations, legal: org.legal, integrations: org.integrations, aiAgents: org.aiAgents } : null,
    subscription, invoices, counters, usage, policy, members, access, events, outbox, privacy, fields, jobs: jobs.map(job => ({ ...job, errors: job.issues || [] })),
    audit: [...changes, ...platformAudit].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100), customers,
    plans: Object.values(planCatalog).map(plan => { const configured = checkoutPlans.find(item => item.canonicalSlug === plan.slug && item.monthlyPrice === plan.monthlyPrice && item.stripeMonthlyPriceId); return { ...plan, checkoutPlanId: configured ? String(configured._id) : null }; }), entitlements: org ? (await effectiveEntitlements(org)).entitlements : null,
    accounts: (req.user.emailProviders || []).map(p => ({ provider: p.provider, email: p.providerEmail, connectedAt: p.connectedAt })),
    capabilities: { stripe: isStripeConfigured(), paidSubscription: paid, oauthSignIn: false, perDeviceSessions: false, ownerApiKeys: false, outboundWebhooks: false, retentionWorker: false },
    currentSession: { signedInAt: req.auth?.auth_time ? new Date(req.auth.auth_time * 1000) : null, expiresAt: req.auth?.exp ? new Date(req.auth.exp * 1000) : null },
  });
});
export const updateOwnerSection = catchAsync(async (req, res) => {
  const section = req.params.section, values = validateSection(section, req.body.values);
  if (section === 'profile' && (!values.name || values.name.length < 2)) throw new AppError(400, 'Enter your full name');
  if (!Number.isInteger(req.body.revision) || req.body.revision < 0) throw new AppError(400, 'Settings revision is required');
  let doc;
  if (req.body.revision === 0) {
    try { doc = await OwnerSettings.create({ owner_id: req.user._id, sections: { [section]: values }, revision: 1 }); }
    catch (error) { if (error.code === 11000) throw new AppError(409, 'Settings changed. Reload before saving.'); throw error; }
  } else {
    doc = await OwnerSettings.findOneAndUpdate({ owner_id: req.user._id, revision: req.body.revision }, { $set: { [`sections.${section}`]: values }, $inc: { revision: 1 } }, { returnDocument: 'after' });
    if (!doc) throw new AppError(409, 'Settings changed. Reload before saving.');
  }
  if (section === 'profile') await User.updateOne({ _id: req.user._id }, { $set: Object.fromEntries(['name', 'phoneNumber', 'jobTitle', 'bio'].filter(k => values[k] !== undefined).map(k => [k, values[k]])) }, { runValidators: true });
  if (section === 'language') await User.updateOne({ _id: req.user._id }, { $set: { timezone: values.timezone, 'settings.interface.dateFormat': values.dateFormat, 'settings.interface.numberFormat': values.numberFormat } });
  if (section === 'appearance') await User.updateOne({ _id: req.user._id }, { $set: { 'settings.interface.theme': values.theme } });
  if (section === 'notifications') await User.updateOne({ _id: req.user._id }, { $set: { 'settings.notifications.email': values.email, 'settings.notifications.push': values.push } });
  await audit(req, 'Settings updated', section);
  send(res, { values, revision: doc.revision });
});
export const updateOwnerBusiness = catchAsync(async (req, res) => {
  const org = await orgFor(req, true), b = req.body;
  org.name = text(b.name, 'business name', 150, true); org.legalName = text(b.legalName || '', 'legal name');
  org.industry = text(b.industry || '', 'industry'); org.country = text(b.country || '', 'country', 80); org.region = text(b.region || '', 'region', 100);
  org.legal = { vatId: text(b.vatId || '', 'VAT ID', 80), address: text(b.address || '', 'business address', 400), signatory: text(b.signatory || '', 'signatory') };
  await org.save(); await User.updateOne({ _id: req.user._id }, { $set: { businessName: org.name, businessAddress: org.legal.address } });
  await audit(req, 'Business profile updated', 'business'); send(res, org);
});
export const saveOwnerLocation = catchAsync(async (req, res) => {
  const org = await orgFor(req, true), b = req.body;
  let location;
  if (req.params.id) { assertId(req.params.id); location = org.locations.id(req.params.id); if (!location) throw new AppError(404, 'Location not found'); }
  else {
    const { entitlements } = await effectiveEntitlements(org); assertEntitlement(entitlements, 'locations', org.locations.filter(l => l.active).length + 1);
    org.locations.push({ name: text(b.name, 'location name', 150, true) }); location = org.locations.at(-1);
  }
  location.name = text(b.name, 'location name', 150, true); location.city = text(b.city || '', 'city', 100); location.address = text(b.address || '', 'address', 400);
  if (typeof b.active !== 'boolean') throw new AppError(400, 'Location status is required');
  location.active = b.active; await org.save(); await audit(req, 'Location updated', 'locations', location.name); send(res, location);
});
export const saveLocationHours = catchAsync(async (req, res) => {
  const org = await orgFor(req, true); assertId(req.params.id);
  if (!org.locations.id(req.params.id)) throw new AppError(404, 'Location not found');
  const values = validateSection('hours', req.body.values);
  const settings = await OwnerSettings.findOneAndUpdate({ owner_id: req.user._id }, { $set: { [`sections.locationHours.${req.params.id}`]: values }, $inc: { revision: 1 } }, { upsert: true, returnDocument: 'after' });
  await audit(req, 'Location opening hours updated', 'locations'); send(res, { values, revision: settings.revision });
});
export const privacyCreate = catchAsync(async (req, res) => {
  const { kind } = req.body; if (!['export', 'erasure', 'rectification', 'restriction'].includes(kind)) throw new AppError(400, 'Invalid request type');
  const request = await OwnerPrivacyRequest.create({ owner_id: req.user._id, kind, subjectName: text(req.body.subjectName, 'subject name', 150, true), subjectEmail: text(req.body.subjectEmail || '', 'email', 200), note: text(req.body.note || '', 'note', 3000), dueAt: new Date(Date.now() + 30 * 86400000) });
  await audit(req, 'Privacy request received', 'privacyRequests', kind); send(res, request);
});
export const privacyUpdate = catchAsync(async (req, res) => {
  assertId(req.params.id); if (!['received', 'in_progress', 'completed', 'rejected'].includes(req.body.status)) throw new AppError(400, 'Invalid request status');
  const request = await OwnerPrivacyRequest.findOneAndUpdate({ _id: req.params.id, owner_id: req.user._id }, { $set: { status: req.body.status, note: text(req.body.note || '', 'note', 3000), completedAt: req.body.status === 'completed' ? new Date() : null } }, { returnDocument: 'after' });
  if (!request) throw new AppError(404, 'Privacy request not found');
  await audit(req, 'Privacy request status updated', 'privacyRequests', request.status); send(res, request);
});
export const customFieldSave = catchAsync(async (req, res) => {
  const b = req.body, label = text(b.label, 'field label', 80, true), key = text(b.key, 'field key', 60, true);
  if (!/^[a-z][a-z0-9_]*$/.test(key) || !['customer', 'appointment', 'team'].includes(b.entity) || !['text', 'number', 'date', 'checkbox', 'select'].includes(b.kind) || typeof b.required !== 'boolean' || typeof b.archived !== 'boolean') throw new AppError(400, 'Invalid custom field');
  const options = b.options || []; if (!Array.isArray(options) || options.length > 30 || options.some(v => typeof v !== 'string' || !v.trim() || v.length > 80) || (b.kind === 'select' && !options.length)) throw new AppError(400, 'Provide up to 30 non-empty options');
  let field;
  try {
    if (req.params.id) { assertId(req.params.id); field = await OwnerCustomField.findOneAndUpdate({ _id: req.params.id, owner_id: req.user._id }, { $set: { label, key, entity: b.entity, kind: b.kind, required: b.required, archived: b.archived, options } }, { returnDocument: 'after' }); if (!field) throw new AppError(404, 'Custom field not found'); }
    else field = await OwnerCustomField.create({ owner_id: req.user._id, label, key, entity: b.entity, kind: b.kind, required: b.required, archived: b.archived, options });
  } catch (error) { if (error.code === 11000) throw new AppError(409, 'This field key already exists for the selected record type'); throw error; }
  await audit(req, 'Custom field definition saved', 'customFields', label); send(res, field);
});
function mappedRows(rows, mapping) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 2000 || !mapping || typeof mapping !== 'object') throw new AppError(400, 'Provide 1 to 2,000 rows and a field mapping');
  const allowed = ['name', 'email', 'phone', 'notes'];
  if (Object.keys(mapping).some(k => !allowed.includes(k)) || !mapping.name || Object.values(mapping).some(v => typeof v !== 'string' || v.length > 150 || ['__proto__', 'constructor', 'prototype'].includes(v))) throw new AppError(400, 'Map a name column and valid optional columns');
  const errors = [], seen = new Set();
  const normalized = rows.map((row, index) => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new AppError(400, 'Invalid import row');
    const record = { _id: new mongoose.Types.ObjectId() };
    for (const key of allowed) { const value = mapping[key] ? row[mapping[key]] : ''; record[key] = typeof value === 'string' ? value.trim() : String(value ?? '').trim(); if (record[key].length > (key === 'notes' ? 3000 : 200)) errors.push({ row: index + 2, field: key, message: 'Value is too long' }); }
    if (!record.name) errors.push({ row: index + 2, field: 'name', message: 'Name is required' });
    if (record.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) errors.push({ row: index + 2, field: 'email', message: 'Invalid email address' });
    record.email = record.email.toLowerCase();
    if (record.email && seen.has(record.email)) errors.push({ row: index + 2, field: 'email', message: 'Duplicate email in this file' });
    if (record.email) seen.add(record.email);
    return record;
  });
  return { normalized, errors };
}
export const validateImport = catchAsync(async (req, res) => {
  const { normalized, errors } = mappedRows(req.body.rows, req.body.mapping);
  const existing = new Set((await Customer.find({ owner_id: req.user._id, email: { $in: normalized.map(r => r.email).filter(Boolean) } }).select('email').lean()).map(r => r.email.toLowerCase()));
  normalized.forEach((row, index) => { if (row.email && existing.has(row.email)) errors.push({ row: index + 2, field: 'email', message: 'Email already exists in your customers' }); });
  const job = await OwnerDataJob.create({ owner_id: req.user._id, filename: text(req.body.filename || 'customers.csv', 'filename', 150), kind: 'import', status: errors.length ? 'invalid' : 'validated', rows: normalized, mapping: req.body.mapping, issues: errors.slice(0, 300), total: normalized.length });
  await audit(req, 'Customer import validated', 'imports', `${normalized.length} rows; ${errors.length} validation issues`); send(res, { ...job.toObject(), errors: job.issues, rows: normalized.slice(0, 20) });
});
export const runImport = catchAsync(async (req, res) => {
  assertId(req.params.id); const scope = { _id: req.params.id, owner_id: req.user._id, kind: 'import' };
  const job = await OwnerDataJob.findOne(scope).select('+rows'); if (!job) throw new AppError(404, 'Import not found');
  if (job.status === 'completed') return send(res, { _id: job._id, status: job.status, total: job.total, imported: job.imported, completedAt: job.completedAt });
  if (job.status !== 'validated') throw new AppError(409, 'Only a validated import can be run');
  const claimed = await OwnerDataJob.findOneAndUpdate({ ...scope, status: 'validated' }, { $set: { status: 'processing' } }, { returnDocument: 'after' });
  if (!claimed) throw new AppError(409, 'Import is already running');
  try {
    const org = await orgFor(req);
    if (await Customer.exists({ owner_id: req.user._id, email: { $in: job.rows.map(row => row.email).filter(Boolean) }, _id: { $nin: job.rows.map(row => row._id) } })) throw new AppError(409, 'Customers changed after validation. Validate the file again.');
    // Stable server-generated record ids prevent duplicates if a confirmed request is replayed.
    await Customer.bulkWrite(job.rows.map(row => ({ updateOne: { filter: { _id: row._id, owner_id: req.user._id }, update: { $setOnInsert: { ...row, owner_id: req.user._id, org_id: org?._id || null, marketingConsent: false, status: 'active' } }, upsert: true } })));
    job.status = 'completed'; job.imported = job.rows.length; job.completedAt = new Date(); await job.save();
    await audit(req, 'Customer import completed', 'imports', `${job.imported} records`);
    send(res, { _id: job._id, status: job.status, total: job.total, imported: job.imported, completedAt: job.completedAt });
  } catch (error) { await OwnerDataJob.updateOne(scope, { $set: { status: 'failed' } }); throw error; }
});
export const exportOwnerData = catchAsync(async (req, res) => {
  const kind = req.query.kind || 'customers'; if (!['customers', 'personal', 'business', 'audit'].includes(kind)) throw new AppError(400, 'Invalid export type');
  const org = await orgFor(req); let records;
  if (kind === 'customers') records = await Customer.find({ owner_id: req.user._id }).select('-__v').lean();
  if (kind === 'audit') records = [...await OwnerSettingsAudit.find({ owner_id: req.user._id }).lean(), ...await NvAudit.find({ actor_id: req.user._id }).select('action category entityType entityName createdAt').lean()].sort((a, b) => b.createdAt - a.createdAt);
  if (kind === 'personal') records = { profile: { name: req.user.name, email: req.user.email, phoneNumber: req.user.phoneNumber, bio: req.user.bio, jobTitle: req.user.jobTitle }, preferences: await OwnerSettings.findOne({ owner_id: req.user._id }).lean(), customFieldDefinitions: await OwnerCustomField.find({ owner_id: req.user._id }).lean(), customFieldValues: await OwnerCustomFieldValues.find({ owner_id: req.user._id }).lean() };
  if (kind === 'business') records = { organization: org ? { name: org.name, legalName: org.legalName, industry: org.industry, country: org.country, locations: org.locations, legal: org.legal } : null, customers: await Customer.find({ owner_id: req.user._id }).lean(), knowledge: await BusinessKnowledge.find({ owner_id: req.user._id }).lean(), privacyRequests: await OwnerPrivacyRequest.find({ owner_id: req.user._id }).lean(), customFieldDefinitions: await OwnerCustomField.find({ owner_id: req.user._id }).lean(), customFieldValues: await OwnerCustomFieldValues.find({ owner_id: req.user._id }).lean() };
  const total = Array.isArray(records) ? records.length : 1;
  await OwnerDataJob.create({ owner_id: req.user._id, filename: `novya-${kind}.json`, kind: 'export', status: 'completed', total, completedAt: new Date() });
  await audit(req, 'Data exported', 'exports', kind);
  res.setHeader('Content-Type', 'application/json'); res.setHeader('Content-Disposition', `attachment; filename="novya-${kind}.json"`);
  res.send(JSON.stringify({ exportedAt: new Date(), kind, records }, null, 2));
});
export const revokeOwnerSessions = catchAsync(async (req, res) => {
  const user = await User.findById(req.user._id).select('+password');
  if (typeof req.body.password !== 'string' || !await user.comparePassword(req.body.password)) throw new AppError(400, 'Current password is incorrect');
  user.tokenVersion += 1; user.refreshToken = ''; await user.save(); await audit(req, 'All account sessions revoked', 'security');
  send(res, { signInRequired: true });
});
export const disconnectOwnerEmail = catchAsync(async (req, res) => {
  const provider = req.params.provider;
  if (!['gmail', 'outlook'].includes(provider)) throw new AppError(400, 'Unsupported email provider');
  await User.updateOne({ _id: req.user._id }, { $pull: { emailProviders: { provider } } });
  await audit(req, 'Email service disconnected', 'accounts', provider); send(res, { disconnected: true });
});
async function customFieldRecord(req) {
  const { entity, id } = req.params; assertId(id);
  let exists;
  if (entity === 'customer') exists = await Customer.exists({ _id: id, owner_id: req.user._id });
  else if (entity === 'team') exists = await Employee.exists({ _id: id, owner_id: req.user._id });
  else if (entity === 'appointment') { const { scope } = await ownerContext(req); exists = await Appointment.exists({ $and: [{ _id: id }, scope] }); }
  else throw new AppError(400, 'Invalid record type');
  if (!exists) throw new AppError(404, 'Record not found');
  return { owner_id: req.user._id, entity, record_id: id };
}
export const customFieldValuesGet = catchAsync(async (req, res) => {
  const scope = await customFieldRecord(req), [fields, record] = await Promise.all([OwnerCustomField.find({ owner_id: req.user._id, entity: req.params.entity, archived: false }).sort({ createdAt: 1 }).lean(), OwnerCustomFieldValues.findOne(scope).lean()]);
  send(res, { fields, values: Object.fromEntries(fields.filter(field => record?.values?.[String(field._id)] !== undefined).map(field => [String(field._id), record.values[String(field._id)]])), revision: record?.revision || 0 });
});
export const customFieldValuesSave = catchAsync(async (req, res) => {
  const scope = await customFieldRecord(req), fields = await OwnerCustomField.find({ owner_id: req.user._id, entity: req.params.entity, archived: false }).lean(), values = req.body.values;
  if (!Number.isInteger(req.body.revision) || req.body.revision < 0 || !values || typeof values !== 'object' || Array.isArray(values)) throw new AppError(400, 'Field values and revision are required');
  if (Object.keys(values).some(key => !fields.some(field => String(field._id) === key))) throw new AppError(400, 'Unknown or archived custom field');
  const result = {};
  for (const field of fields) {
    const key = String(field._id), value = values[key], empty = value === undefined || value === null || value === '' || (typeof value === 'string' && !value.trim());
    if (empty) { if (field.required) throw new AppError(400, `${field.label} is required`); continue; }
    if (field.kind === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) throw new AppError(400, `${field.label} must be a number`);
    if (field.kind === 'checkbox' && typeof value !== 'boolean') throw new AppError(400, `${field.label} must be true or false`);
    if (['text', 'select', 'date'].includes(field.kind) && (typeof value !== 'string' || value.length > 4000)) throw new AppError(400, `Invalid ${field.label}`);
    if (field.kind === 'select' && !field.options.includes(value)) throw new AppError(400, `Choose a valid option for ${field.label}`);
    if (field.kind === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) throw new AppError(400, `Use a valid date for ${field.label}`);
    result[key] = typeof value === 'string' ? value.trim() : value;
  }
  let record;
  if (req.body.revision === 0) {
    try { record = await OwnerCustomFieldValues.create({ ...scope, values: result }); } catch (error) { if (error.code === 11000) throw new AppError(409, 'Custom values changed. Reload before saving.'); throw error; }
  } else { record = await OwnerCustomFieldValues.findOneAndUpdate({ ...scope, revision: req.body.revision }, { $set: { values: result }, $inc: { revision: 1 } }, { returnDocument: 'after' }); if (!record) throw new AppError(409, 'Custom values changed. Reload before saving.'); }
  await audit(req, 'Custom record values updated', 'customFields', req.params.entity); send(res, { values: record.values, revision: record.revision });
});
