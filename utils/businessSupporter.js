import AppError from '../errors/AppError.js';

export const supporterLanguages = ['en', 'de', 'bn', 'cs', 'fr', 'es', 'it', 'pt', 'ar', 'hi', 'nl', 'pl', 'tr'];
const text = (max = 1000) => ({ type: 'text', max });
const flag = { type: 'boolean' };
const choice = (...values) => ({ type: 'choice', values });
const number = (min, max) => ({ type: 'number', min, max });
const list = (kind, max = 30) => ({ type: 'list', kind, max });
export const supporterSchema = {
  voice: { voice: choice('nova', 'avery', 'mila', 'jonas'), tone: choice('warm', 'professional', 'relaxed', 'energetic', 'custom'), instructions: text(1000), speed: number(0.5, 2), responseLength: number(1, 5), pauseLength: number(0, 3), interruptions: flag, repeatDetails: flag, previewScript: text(1000) },
  hours: { timezone: text(80), weekly: list('weekly', 7), exceptions: list('exception'), afterHoursAnswer: flag, afterHoursBooking: flag, afterHoursForwarding: choice('none', 'emergency', 'all'), awayMessage: text(1000) },
  knowledge: { approvedOnly: flag, mentionUncertainty: flag, askMissingContext: flag, unsupported: choice('handover', 'clarify', 'decline'), createSuggestions: flag },
  appointments: { enabled: flag, serviceIds: list('id', 100), staffIds: list('id', 100), minimumNoticeHours: number(0, 720), bufferBeforeMinutes: number(0, 180), bufferAfterMinutes: number(0, 180), maximumAdvanceDays: number(1, 365), rescheduling: flag, cancellationNoticeHours: number(0, 720), noShowWarning: flag, confirmationMessage: flag, verification: choice('phone_match', 'ask_details', 'staff_approval') },
  emergency: { rules: list('emergency', 20), calmAndConcise: flag, noProfessionalAdvice: flag, prioritySummary: flag, emergencyContact: text(160), notificationEmail: text(254) },
  forwarding: { routes: list('route', 10), ringSeconds: number(5, 120), humanRequest: flag, confidenceThreshold: number(0, 100), complaint: flag, shareSummary: flag, shareCustomer: flag, fallback: choice('voicemail', 'inbox', 'end') },
  languages: { primary: choice(...supporterLanguages), supported: list('language', 13), autoDetect: flag, mirrorCustomer: flag, fallback: choice('offer_primary', 'offer_english', 'handover'), handover: flag, remember: flag },
  greeting: { opening: text(1500), closing: text(1500), nodes: list('node', 12), confidenceThreshold: number(0, 100), unknownIntent: choice('clarify', 'handover') },
  welcome: { standard: text(1500), returning: text(1500), away: text(1500), continueContext: flag, firstResponseDelaySeconds: number(0, 60), disclosure: choice('always', 'first_conversation'), privacyUrl: text(2000) },
  style: { tone: choice('warm', 'professional', 'relaxed', 'playful', 'custom'), instructions: text(1000), responseLength: choice('short', 'balanced', 'detailed'), emoji: choice('none', 'minimal', 'friendly'), paragraphs: choice('short_blocks', 'single', 'bullets'), firstName: flag, mirrorLanguage: flag, abbreviations: flag },
  media: { images: flag, pdf: flag, voice: choice('transcribe', 'handover', 'reject'), video: choice('handover', 'reject'), imageUnderstanding: flag, documentExtraction: flag, retentionDays: number(0, 365), outgoingDocumentIds: list('id', 100) },
  handover: { humanRequest: flag, confidenceThreshold: number(0, 100), complaint: flag, vip: flag, routes: list('route', 10), outsideHours: choice('inbox', 'next_open', 'emergency'), fullHistory: flag, aiSummary: flag },
  availability: { timezone: text(80), weekly: list('weekly', 7), exceptions: list('exception'), alwaysReceive: flag, sendAwayMessage: flag, awayBooking: flag, awayHandover: choice('inbox', 'next_open', 'emergency'), typingDelaySeconds: number(0, 30), maximumWaitSeconds: number(1, 120) },
  flow: { nodes: list('node', 12), confidenceThreshold: number(0, 100), unknownIntent: choice('clarify', 'handover') },
};
export const supporterSections = { phone: ['voice', 'greeting', 'hours', 'appointments', 'forwarding', 'languages', 'knowledge', 'emergency'], whatsapp: ['welcome', 'style', 'appointments', 'media', 'handover', 'availability', 'languages', 'knowledge', 'flow'] };
const weekly = () => ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day, index) => ({ day, enabled: index < 5, start: '09:00', end: '18:00' }));
const nodes = channel => [{ id: 'incoming', label: channel === 'phone' ? 'Incoming Call' : 'New Message', action: 'trigger', instruction: 'Start a new conversation', next: ['welcome'] }, { id: 'welcome', label: channel === 'phone' ? 'Greeting' : 'Welcome', action: 'greet', instruction: 'Identify the business and greet the customer', next: ['intent'] }, { id: 'intent', label: 'Identify Intent', action: 'intent', instruction: 'Ask one clarifying question when needed', next: ['booking', 'answer', 'handover'] }, { id: 'booking', label: 'Book Appointment', action: 'booking', instruction: 'Use the booking rules and available calendar slots', next: ['end'] }, { id: 'answer', label: 'Answer Question', action: 'answer', instruction: 'Use only approved knowledge', next: ['end'] }, { id: 'handover', label: 'Human Handover', action: 'handover', instruction: 'Pass context to the configured team route', next: ['end'] }, { id: 'end', label: channel === 'phone' ? 'End' : 'Follow-up', action: 'end', instruction: 'Confirm the outcome and close', next: [] }];
export function defaultSupporter(channel, timezone = 'UTC', business = '') {
  const all = {
    voice: { voice: 'nova', tone: 'warm', instructions: '', speed: 1, responseLength: 2, pauseLength: 1, interruptions: true, repeatDetails: true, previewScript: `Hello, this is the digital assistant${business ? ` from ${business}` : ''}. How can I help you today?` },
    hours: { timezone, weekly: weekly(), exceptions: [], afterHoursAnswer: false, afterHoursBooking: false, afterHoursForwarding: 'none', awayMessage: 'We are currently closed. Please leave a message and our team will get back to you.' },
    knowledge: { approvedOnly: true, mentionUncertainty: true, askMissingContext: true, unsupported: 'handover', createSuggestions: false },
    appointments: { enabled: false, serviceIds: [], staffIds: [], minimumNoticeHours: 2, bufferBeforeMinutes: 10, bufferAfterMinutes: 10, maximumAdvanceDays: 90, rescheduling: true, cancellationNoticeHours: 24, noShowWarning: true, confirmationMessage: true, verification: 'phone_match' },
    emergency: { rules: [{ title: 'Medical emergency', action: 'emergency_notice', enabled: true }, { title: 'Threat or danger', action: 'handover', enabled: true }, { title: 'Payment fraud', action: 'block_and_handover', enabled: true }, { title: 'Harassment', action: 'warn_and_end', enabled: true }], calmAndConcise: true, noProfessionalAdvice: true, prioritySummary: true, emergencyContact: '', notificationEmail: '' },
    forwarding: { routes: [], ringSeconds: 20, humanRequest: true, confidenceThreshold: 70, complaint: true, shareSummary: true, shareCustomer: true, fallback: 'inbox' },
    languages: { primary: 'en', supported: ['en'], autoDetect: true, mirrorCustomer: true, fallback: 'offer_english', handover: true, remember: false },
    greeting: { opening: `Hello, you have reached ${business || 'our business'}. I am your digital assistant. How can I help?`, closing: 'Thank you for calling. Have a great day!', nodes: nodes(channel), confidenceThreshold: 80, unknownIntent: 'handover' },
    welcome: { standard: `Hi! I am the digital assistant${business ? ` from ${business}` : ''}. How can I help you today?`, returning: 'Welcome back, {{first_name}}! How can I help?', away: 'We have received your message. Our team will reply during opening hours.', continueContext: true, firstResponseDelaySeconds: 3, disclosure: 'always', privacyUrl: '' },
    style: { tone: 'warm', instructions: 'Friendly, direct and helpful.', responseLength: 'short', emoji: 'minimal', paragraphs: 'short_blocks', firstName: true, mirrorLanguage: true, abbreviations: false },
    media: { images: false, pdf: false, voice: 'handover', video: 'handover', imageUnderstanding: false, documentExtraction: false, retentionDays: 0, outgoingDocumentIds: [] },
    handover: { humanRequest: true, confidenceThreshold: 72, complaint: true, vip: false, routes: [], outsideHours: 'inbox', fullHistory: true, aiSummary: true },
    availability: { timezone, weekly: weekly(), exceptions: [], alwaysReceive: true, sendAwayMessage: true, awayBooking: false, awayHandover: 'inbox', typingDelaySeconds: 3, maximumWaitSeconds: 8 },
    flow: { nodes: nodes(channel), confidenceThreshold: 82, unknownIntent: 'clarify' },
  };
  return Object.fromEntries(supporterSections[channel].map(key => [key, all[key]]));
}
const invalid = message => { throw new AppError(400, message); };
function validateList(field, rule, value) {
  if (!Array.isArray(value) || value.length > rule.max) invalid(`${field} must contain at most ${rule.max} entries`);
  if (rule.kind === 'id') { if (value.some(item => typeof item !== 'string' || !/^[a-f\d]{24}$/i.test(item))) invalid(`${field} contains an invalid ID`); return [...new Set(value)]; }
  if (rule.kind === 'language') { if (!value.length || value.some(item => !supporterLanguages.includes(item))) invalid('Choose valid supported languages'); return [...new Set(value)]; }
  if (rule.kind === 'weekly') {
    const days = weekly().map(row => row.day);
    if (value.length !== 7 || new Set(value.map(row => row?.day)).size !== 7) invalid('The weekly schedule must contain all seven days once');
    return value.map(row => { if (!days.includes(row?.day) || typeof row.enabled !== 'boolean' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.end) || (row.enabled && row.start >= row.end)) invalid('Schedule hours must be valid and end after they start'); return { day: row.day, enabled: row.enabled, start: row.start, end: row.end }; });
  }
  if (rule.kind === 'exception') return value.map(row => { const date = new Date(`${row?.date}T00:00:00Z`); if (!row || !/^\d{4}-\d{2}-\d{2}$/.test(row.date) || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== row.date || typeof row.label !== 'string' || row.label.length > 120) invalid('Exceptions require a valid date and a label of up to 120 characters'); return { date: row.date, label: row.label.trim() }; });
  if (rule.kind === 'route') return value.map(row => { if (!row || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 80 || typeof row.destination !== 'string' || !/^(\+[1-9]\d{7,14}|inbox)$/.test(row.destination) || typeof row.enabled !== 'boolean') invalid('Routes need a name and an international phone number (+country code) or inbox'); return { name: row.name.trim(), destination: row.destination, enabled: row.enabled }; });
  if (rule.kind === 'emergency') return value.map(row => { if (!row || typeof row.title !== 'string' || !row.title.trim() || row.title.length > 120 || !['emergency_notice', 'handover', 'block_and_handover', 'warn_and_end'].includes(row.action) || typeof row.enabled !== 'boolean') invalid('Invalid emergency rule'); return { title: row.title.trim(), action: row.action, enabled: row.enabled }; });
  if (rule.kind === 'node') {
    const ids = value.map(row => row?.id);
    if (value.length < 2 || new Set(ids).size !== ids.length || !value.some(row => row.action === 'trigger') || !value.some(row => row.action === 'end')) invalid('A flow needs unique nodes, an incoming trigger and an end step');
    const result = value.map(row => { if (!row || !/^[a-z][a-z\d_-]{0,39}$/.test(row.id) || typeof row.label !== 'string' || !row.label.trim() || row.label.length > 80 || !['trigger', 'greet', 'intent', 'booking', 'answer', 'media', 'handover', 'end'].includes(row.action) || typeof row.instruction !== 'string' || row.instruction.length > 1000 || !Array.isArray(row.next) || row.next.some(id => !ids.includes(id) || id === row.id)) invalid('Invalid flow node or connection'); if (row.action !== 'end' && !row.next.length) invalid('Every non-ending step needs a connection'); if ((row.x !== undefined && (!Number.isFinite(row.x) || row.x < 0 || row.x > 2000)) || (row.y !== undefined && (!Number.isFinite(row.y) || row.y < 0 || row.y > 1500))) invalid('Invalid flow node position'); return { id: row.id, label: row.label.trim(), action: row.action, instruction: row.instruction.trim(), next: [...new Set(row.next)], ...(row.x !== undefined ? { x: row.x } : {}), ...(row.y !== undefined ? { y: row.y } : {}) }; });
    const visited = new Set(), active = new Set();
    function visit(id) { if (active.has(id)) invalid('Flow connections must not create a cycle'); if (visited.has(id)) return; active.add(id); result.find(row => row.id === id).next.forEach(visit); active.delete(id); visited.add(id); }
    result.filter(row => row.action === 'trigger').forEach(row => visit(row.id));
    if (visited.size !== result.length) invalid('Every flow step must be reachable from an incoming trigger');
    return result;
  }
  invalid('Unknown list type');
}
export function validateSupporterSection(channel, section, input) {
  if (!supporterSections[channel]?.includes(section)) invalid('Section unavailable for this channel');
  if (!input || typeof input !== 'object' || Array.isArray(input)) invalid('Section configuration is required');
  const schema = supporterSchema[section], result = {};
  if (Object.keys(input).some(key => !Object.hasOwn(schema, key))) invalid('Unknown configuration field');
  for (const [key, rule] of Object.entries(schema)) {
    const value = input[key];
    if (rule.type === 'boolean') { if (typeof value !== 'boolean') invalid(`${key} must be on or off`); result[key] = value; }
    if (rule.type === 'text') { if (typeof value !== 'string' || value.length > rule.max) invalid(`${key} must be text of up to ${rule.max} characters`); result[key] = value.trim(); }
    if (rule.type === 'choice') { if (!rule.values.includes(value)) invalid(`Choose a valid ${key}`); result[key] = value; }
    if (rule.type === 'number') { if (!Number.isFinite(value) || value < rule.min || value > rule.max) invalid(`${key} must be between ${rule.min} and ${rule.max}`); result[key] = value; }
    if (rule.type === 'list') result[key] = validateList(key, rule, value);
  }
  if ('timezone' in result) { try { new Intl.DateTimeFormat('en', { timeZone: result.timezone }); } catch { invalid('Choose a valid IANA timezone'); } }
  if (section === 'languages' && !result.supported.includes(result.primary)) invalid('The primary language must be in the supported languages');
  if (section === 'welcome' && result.privacyUrl) { try { const url = new URL(result.privacyUrl); if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) invalid('Privacy link must be an HTTP(S) URL without credentials'); } catch { invalid('Privacy link must be a valid HTTP(S) URL'); } }
  if (section === 'emergency' && result.notificationEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.notificationEmail)) invalid('Choose a valid notification email');
  return result;
}
export function validateSupporterConfig(channel, input) { return Object.fromEntries(supporterSections[channel].map(section => [section, validateSupporterSection(channel, section, input[section])])); }
