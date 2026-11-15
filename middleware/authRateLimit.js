import AppError from '../errors/AppError.js';
// A bounded local abuse guard. Multi-instance deployments must additionally rate-limit at the shared gateway.
const buckets = new Map();
export function authRateLimit({ limit = 10, windowMs = 15 * 60_000 } = {}) {
  return (req, res, next) => {
    const now = Date.now(), key = `${req.ip}:${req.path}:${String(req.body?.email || '').toLowerCase().slice(0,254)}`;
    if (buckets.size > 10000) for (const [k,v] of buckets) if (v.until <= now) buckets.delete(k);
    if (!buckets.has(key) && buckets.size >= 10000) return next(new AppError(429,'Authentication busy; retry later'));
    const item = buckets.get(key);
    const current = !item || item.until <= now ? { count:0,until:now+windowMs } : item;
    current.count++; buckets.set(key,current);
    if (current.count > limit) { res.setHeader('Retry-After',Math.ceil((current.until-now)/1000)); return next(new AppError(429,'Too many authentication attempts; retry later')); }
    next();
  };
}
