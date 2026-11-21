import { NvService } from '../model/novyaDevops.model.js';
import { NvServiceOwnership } from '../model/developerExperience.model.js';
import AppError from '../errors/AppError.js';
export const staffIds = req => req.isLead ? req.teamIds : [req.user._id];
export async function serviceIds(req) {
  const ids = staffIds(req);
  const ownership = await NvServiceOwnership.find({ $or: [{ primary_id: { $in: ids } }, { secondary_ids: { $in: ids } }, { lead_id: req.user._id }] }).select('service_id').lean();
  const services = await NvService.find({ $or: [{ owner_ids: { $in: ids } }, { _id: { $in: ownership.map(x => x.service_id) } }] }).select('_id').lean();
  return services.map(x => x._id);
}
export async function assertService(req, serviceId) {
  if (!(await serviceIds(req)).some(x => String(x) === String(serviceId))) throw new AppError(404, 'Service not found in your assigned scope');
}
export function redactTechnical(value) {
  if (Array.isArray(value)) return value.map(redactTechnical);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, /password|secret|token|authorization|cookie|privatekey|payment|payload|email|phone/i.test(k) ? '[REDACTED]' : redactTechnical(v)]));
  }
  if (typeof value !== 'string') return value;
  return value.replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [REDACTED]').replace(/\b(?:sk|pk|tok)_[\w-]+/g, '[REDACTED]').replace(/(?:password|secret|token|api[_-]?key)\s*[:=]\s*[^\s,;]+/gi, '[REDACTED]').replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[REDACTED]');
}
