import mongoose from 'mongoose';

const id = mongoose.Schema.Types.ObjectId;

// Per-user Kora Go app preferences. Device-only values (cache size, biometrics hardware) stay on the device.
const settings = new mongoose.Schema({
  user_id: { type: id, ref: 'User', required: true, unique: true },
  appearance: {
    theme: { type: String, enum: ['system', 'dark', 'light'], default: 'dark' },
    textSize: { type: String, enum: ['small', 'default', 'large'], default: 'default' },
    reduceMotion: { type: Boolean, default: false },
  },
  preferences: {
    language: { type: String, enum: ['en', 'de'], default: 'en' },
    weekStart: { type: String, enum: ['monday', 'sunday'], default: 'monday' },
    defaultScheduleView: { type: String, enum: ['month', 'week', 'day'], default: 'month' },
  },
  notifications: {
    push: { type: Boolean, default: true },
    schedule: { type: Boolean, default: true },
    messages: { type: Boolean, default: true },
    requests: { type: Boolean, default: true },
  },
  security: {
    faceId: { type: Boolean, default: false },
    autoLock: { type: String, enum: ['immediately', '1m', '5m', '15m', 'never'], default: '5m' },
    rememberDevice: { type: Boolean, default: true },
  },
}, { timestamps: true });

const bugReport = new mongoose.Schema({
  user_id: { type: id, ref: 'User', required: true, index: true },
  org_id: { type: id, ref: 'NvOrganization', required: true, index: true },
  experience: { type: String, enum: ['owner', 'employee'], required: true },
  reference: { type: String, required: true, unique: true },
  category: { type: String, enum: ['app_crash', 'display', 'schedule', 'time', 'inbox', 'login', 'other'], required: true },
  description: { type: String, required: true, maxlength: 1000 },
  diagnostics: { type: mongoose.Schema.Types.Mixed, default: null },
  attachment: { name: String, mime: String, bytes: Number },
  attachmentContent: { type: Buffer, select: false },
  status: { type: String, enum: ['new', 'triaged', 'resolved'], default: 'new' },
}, { timestamps: true });

// Read markers for derived owner feeds (attention, activity), which have no per-item read state.
const feedState = new mongoose.Schema({
  user_id: { type: id, ref: 'User', required: true },
  org_id: { type: id, ref: 'NvOrganization', required: true },
  attentionSeenAt: Date,
  activitySeenAt: Date,
}, { timestamps: true });
feedState.index({ user_id: 1, org_id: 1 }, { unique: true });

export const MobileAppSettings = mongoose.models.MobileAppSettings || mongoose.model('MobileAppSettings', settings);
export const MobileBugReport = mongoose.models.MobileBugReport || mongoose.model('MobileBugReport', bugReport);
export const MobileFeedState = mongoose.models.MobileFeedState || mongoose.model('MobileFeedState', feedState);
