import AppError from '../errors/AppError.js';
const field = (key, label, type = 'text', value = '', extra = {}) => ({ key, label, type, default: value, ...extra });
const select = (key, label, options, value = options[0]) => field(key, label, 'select', value, { options });
const number = (key, label, value, min, max) => field(key, label, 'number', value, { min, max });
const toggle = (key, label, value = false) => field(key, label, 'boolean', value);
const section = (scope, title, description, fields, note = '') => ({ scope, title, description, fields, note });

export const ownerSettingsSchema = {
  brand: section('workspace', 'Brand Identity & Voice', 'Keep your identity, writing style and brand guidance in one place.', [
    field('displayName', 'Brand name'), field('tagline', 'Tagline'), field('primaryColor', 'Primary color', 'color', '#6667ff'), field('accentColor', 'Accent color', 'color', '#61baff'),
    field('logoUrl', 'Logo URL', 'url'), select('tone', 'Brand voice', ['Professional', 'Friendly', 'Confident', 'Warm']), field('guidelines', 'Brand guidelines', 'textarea'), field('avoid', 'Words and phrases to avoid', 'textarea'),
  ]),
  hours: section('workspace', 'Opening Hours', 'Set the default weekly opening hours. Location overrides can be saved on each location.', ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(key => field(key, key[0].toUpperCase() + key.slice(1), 'hours', key === 'sunday' ? 'closed' : '09:00-18:00'))),
  assistant: section('workspace', 'AI & Assistant', 'Define the business instructions and approval boundaries used with Kora.', [
    field('name', 'Assistant name', 'text', 'Kora'), select('tone', 'Response tone', ['Professional', 'Friendly', 'Warm', 'Concise']), select('language', 'Response language', ['English', 'German', 'Czech', 'Bengali']),
    field('instructions', 'Business instructions', 'textarea'), toggle('useKnowledge', 'Use published business knowledge', true),
    toggle('approvalBookings', 'Require booking approval', true), toggle('approvalPayments', 'Require payment approval', true), toggle('approvalMessages', 'Require approval before external messages', true),
  ], 'Approval defaults are recorded here. Operational approval workflows remain enforced by each action endpoint; these preferences never grant additional permissions.'),
  notificationRules: section('workspace', 'Business Notifications', 'Choose the operational alerts your business wants to receive.', [toggle('requests', 'New approval requests', true), toggle('handover', 'Human handover', true), toggle('booking', 'Booking changes', true), toggle('integration', 'Integration failures', true), select('digest', 'Digest preference', ['Off', 'Daily', 'Weekly']), field('recipient', 'Operations email', 'email')], 'Delivery depends on the configured notification provider. Saving preferences does not connect email, SMS or push services.'),
  sync: section('workspace', 'Integration Activity & Sync', 'Manage the preferred retry limits for future integration jobs.', [number('retryAttempts', 'Retry attempts', 3, 0, 10), number('timeoutSeconds', 'Timeout in seconds', 30, 5, 300), toggle('failureAlerts', 'Notify on integration failure', true)], 'These are saved defaults. Provider retry schedules are controlled by the existing delivery worker; this screen does not retry provider events.'),
  retention: section('workspace', 'Retention & Residency', 'Document your retention policy and data processing requirements.', [number('customerMonths', 'Customer record retention in months', 24, 1, 120), number('conversationMonths', 'Conversation retention in months', 12, 1, 120), number('auditDays', 'Audit retention in days', 365, 30, 3650), field('residencyRequirement', 'Required processing region', 'text', 'EU'), field('legalBasis', 'Legal basis and retention exceptions', 'textarea')], 'Policy record only. Storage residency and automatic deletion require an infrastructure retention service; saving this policy does not move or erase data.'),
  consent: section('workspace', 'Consent Management', 'Record your consent notices and the defaults for newly collected information.', [toggle('marketingOptIn', 'Ask for explicit marketing consent', true), toggle('recordingNotice', 'Require a call recording notice', true), toggle('analyticsNotice', 'Show analytics consent notice', true), field('privacyUrl', 'Privacy notice URL', 'url'), field('consentText', 'Consent notice', 'textarea')], 'Existing customer consent is never changed in bulk by this form. Importing customers keeps marketing consent off.'),
  boundaries: section('workspace', 'Access Boundaries', 'Document access review requirements for the organization.', [toggle('reviewDelegation', 'Review delegated access regularly', true), number('reviewDays', 'Access review interval in days', 90, 1, 365), field('reviewContact', 'Access review contact', 'email'), field('policy', 'Internal access policy', 'textarea')], 'Permissions and location boundaries are enforced by memberships. Manage actual grants under Team & Permissions.'),
  creative: section('workspace', 'Creative Settings', 'Default creative brief preferences.', [select('review', 'Approval before publication', ['Required', 'Optional']), field('formats', 'Preferred export formats', 'text', 'PNG, PDF'), toggle('brand', 'Include saved brand guidance', true)], 'These defaults are stored for future creation. Workspace creation tools are outside the requested dashboard scope.'),
  automations: section('workspace', 'Automations Settings', 'Document safe execution defaults.', [select('mode', 'Default execution mode', ['Require approval', 'Preview only']), number('historyDays', 'Preferred history in days', 90, 1, 365), toggle('failureAlerts', 'Failure alerts', true)], 'Workflow execution and billing limits remain enforced by the automation service.'),
  website: section('workspace', 'Website Settings', 'Store publishing and tracking preferences.', [select('publication', 'Publishing approval', ['Required', 'Optional']), toggle('consent', 'Consent before analytics', true), field('domain', 'Preferred domain'), field('seo', 'Default description', 'textarea')], 'Domain registration, DNS verification and site publication require a provider and are not performed by this form.'),
  media: section('workspace', 'Media Settings', 'Set the organization media handling preferences.', [select('visibility', 'Default visibility', ['Private', 'Team']), field('formats', 'Preferred formats', 'text', 'PNG, JPG, MP4'), toggle('approval', 'Review before sharing externally', true)]),
  marketing: section('workspace', 'Marketing Settings', 'Record campaign consent and review defaults.', [toggle('consent', 'Require marketing opt-in', true), toggle('approval', 'Require campaign approval', true), field('sender', 'Preferred sender name'), field('replyTo', 'Preferred reply-to email', 'email')], 'These preferences do not send campaigns or register a sender.'),
  office: section('workspace', 'Office Settings', 'Default document and collaboration preferences.', [select('visibility', 'Default document visibility', ['Private', 'Team']), toggle('approval', 'Approve before external sharing', true), field('signature', 'Default signature', 'textarea')]),
  management: section('workspace', 'Management Settings', 'Default customer and appointment preferences.', [number('appointmentMinutes', 'Default appointment duration in minutes', 60, 5, 480), toggle('bookingApproval', 'Require booking approval', true), select('customerVisibility', 'Customer record visibility', ['Assigned team', 'All team'])], 'Booking validation and employee access continue to use their own operational rules.'),
  finances: section('workspace', 'Finances Settings', 'Record invoice presentation defaults.', [field('currency', 'Default currency', 'text', 'EUR'), number('paymentDays', 'Preferred payment term in days', 14, 0, 365), field('invoiceNote', 'Default invoice note', 'textarea'), toggle('approval', 'Require payment approval', true)], 'Existing invoices and tax amounts are not recalculated by changing defaults.'),
  profile: section('global', 'Profile', 'Your personal details and contact information.', [field('name', 'Full name'), field('phoneNumber', 'Phone number'), field('jobTitle', 'Job title'), field('bio', 'About you', 'textarea')]),
  notifications: section('global', 'Personal Notifications', 'Choose which updates you want to receive.', [toggle('email', 'Email notifications', true), toggle('push', 'Push notifications', true), toggle('requests', 'Approval requests', true), toggle('product', 'Product updates'), toggle('security', 'Security alerts', true), select('digest', 'Digest frequency', ['Off', 'Daily', 'Weekly'])], 'Notification channel delivery requires a configured provider and device permission.'),
  schedule: section('global', 'Notification Schedule', 'Save your quiet hours and preferred notification schedule.', [toggle('quietHours', 'Enable quiet hours'), field('quietStart', 'Quiet hours start', 'time', '22:00'), field('quietEnd', 'Quiet hours end', 'time', '07:00'), select('days', 'Delivery days', ['Every day', 'Weekdays', 'Weekends']), toggle('urgentBypass', 'Allow urgent security alerts', true)], 'Scheduling preferences are recorded; the current delivery service does not yet enforce quiet hours.'),
  appearance: section('global', 'Appearance', 'Choose the interface theme and density.', [select('theme', 'Theme', ['Dark', 'Light']), select('density', 'Density', ['Comfortable', 'Compact']), toggle('reduceMotion', 'Reduce motion')]),
  accessibility: section('global', 'Accessibility', 'Adjust motion, contrast and reading preferences.', [toggle('reduceMotion', 'Reduce motion'), toggle('highContrast', 'High contrast'), number('textScale', 'Text size in percent', 100, 90, 130), toggle('underlineLinks', 'Underline content links')]),
  language: section('global', 'Language & Region', 'Choose your language, timezone and regional formats.', [select('language', 'Language', ['English', 'German', 'Czech']), field('timezone', 'Timezone', 'timezone', 'UTC'), select('dateFormat', 'Date format', ['DD.MM.YYYY', 'DD/MM/YYYY', 'MM/DD/YYYY', 'YYYY-MM-DD']), select('numberFormat', 'Number format', ['1,234.56', '1.234,56'])]),
  personalAi: section('global', 'Personal AI', 'Tell Kora how you prefer to receive answers.', [select('responseLength', 'Response length', ['Concise', 'Balanced', 'Detailed']), select('tone', 'Preferred tone', ['Professional', 'Friendly', 'Warm']), field('instructions', 'Personal instructions', 'textarea'), toggle('usePreferences', 'Use these preferences in Assistant', true)]),
  memory: section('global', 'Memory & Privacy', 'Control how your stored conversation history is used.', [toggle('useHistory', 'Use recent conversation history in Assistant', true), toggle('useBusinessKnowledge', 'Use business knowledge in Assistant', true)], 'Conversation history stays in your account until archived. The application does not train its own model on these records.'),
};
export function sectionDefaults(key) { return Object.fromEntries(ownerSettingsSchema[key].fields.map(f => [f.key, f.default])); }
export function validateSection(key, value) {
  const schema = ownerSettingsSchema[key];
  if (!schema) throw new AppError(404, 'Settings section not found');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'Settings must be an object');
  const fields = new Map(schema.fields.map(f => [f.key, f]));
  if (Object.keys(value).some(k => !fields.has(k))) throw new AppError(400, 'Unknown settings field');
  const result = {};
  for (const [key, raw] of Object.entries(value)) {
    const f = fields.get(key); let v = raw;
    if (f.type === 'boolean') { if (typeof v !== 'boolean') throw new AppError(400, `${f.label} must be true or false`); }
    else if (f.type === 'number') { if (typeof v !== 'number' || !Number.isInteger(v) || v < f.min || v > f.max) throw new AppError(400, `${f.label} must be between ${f.min} and ${f.max}`); }
    else {
      if (typeof v !== 'string' || v.length > (f.type === 'textarea' ? 6000 : 500)) throw new AppError(400, `Invalid ${f.label}`);
      v = v.trim();
      if (f.options && !f.options.includes(v)) throw new AppError(400, `Invalid ${f.label}`);
      if (f.type === 'email' && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) throw new AppError(400, `Invalid ${f.label}`);
      if (f.type === 'url' && v) { try { const u = new URL(v); if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) throw 0; } catch { throw new AppError(400, `Invalid ${f.label}`); } }
      if (f.type === 'color' && !/^#[a-f\d]{6}$/i.test(v)) throw new AppError(400, 'Use a six-digit hex color');
      if (f.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new AppError(400, 'Use a valid time');
      if (f.type === 'hours' && v !== 'closed') { if (!/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/.test(v) || v.slice(0, 5) >= v.slice(6)) throw new AppError(400, `${f.label}: use closed or HH:MM-HH:MM, with closing after opening`); }
      if (f.type === 'timezone') { try { new Intl.DateTimeFormat('en', { timeZone: v }); } catch { throw new AppError(400, 'Invalid timezone'); } }
    }
    result[key] = v;
  }
  return result;
}

export async function ownerAssistantPreferences(ownerId) {
  const { OwnerSettings } = await import('../model/businessOwnerSettings.model.js');
  const doc = await OwnerSettings.findOne({ owner_id: ownerId }).lean();
  const s = doc?.sections || {};
  return { business: { ...sectionDefaults('assistant'), ...s.assistant }, personal: { ...sectionDefaults('personalAi'), ...s.personalAi }, memory: { ...sectionDefaults('memory'), ...s.memory }, brand: { ...sectionDefaults('brand'), ...s.brand } };
}
