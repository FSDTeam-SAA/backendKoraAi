import AppError from '../errors/AppError.js';
import { hasCapability } from './novyaTenancy.js';
export const deskLocationScope = (tenant, field = 'location_id') => tenant.locationIds.length ? { [field]: { $in: tenant.locationIds } } : {};
export function deskCapability(tenant, permission) {
  if (!tenant.owner && !hasCapability(tenant.membership?.permissions, permission)) throw new AppError(403, 'Organization capability not granted');
}
export function deskLocation(tenant, value) {
  if (!tenant.org.locations.some(l => String(l._id) === String(value) && l.active !== false) || tenant.locationIds.length && !tenant.locationIds.includes(String(value))) throw new AppError(403, 'Location not granted');
  return String(value);
}
export const taskTransitions = { open: ['in_progress', 'cancelled'], in_progress: ['blocked', 'deferred', 'completed', 'cancelled'], blocked: ['in_progress', 'cancelled'], deferred: ['in_progress', 'cancelled'] };
export function requireRevision(body, record) {
  if (!Number.isInteger(body.revision) || body.revision !== record.__v) throw new AppError(409, 'Record changed. Refresh before saving; your draft is preserved.');
}
