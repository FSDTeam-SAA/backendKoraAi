import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../model/user.model.js';
import Employee from '../model/employee.model.js';
import { NvAuthSession } from '../model/salesExperience.model.js';
import { NvTeamMember } from '../model/novyaTeam.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import AppError from '../errors/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { createToken } from '../utils/authToken.js';

export const refreshHash = token => crypto.createHash('sha256').update(token).digest('hex');

export async function mobileIdentity(user) {
  const staff = await NvTeamMember.findOne({ user_id: user._id }).populate('role_id', 'slug permissions').lean();
  if (staff) {
    if (!['active', 'on_leave'].includes(staff.status) || !staff.role_id) throw new AppError(403, 'Active staff membership required');
    return { product: 'novya_go', experience: staff.role_id.slug, permissions: [...new Set([...(staff.role_id.permissions || []), ...(staff.access?.permissionsOverride || [])])], organizations: [] };
  }
  if (!['business_owner', 'employee'].includes(user.role)) throw new AppError(403, 'No supported mobile membership. Contact your administrator.');
  const memberships = await NvMembership.find({ user_id: user._id, status: 'active', $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] }).lean();
  const organizations = await NvOrganization.find({ status: { $nin: ['suspended', 'churned'] }, $or: [{ owner_id: user._id }, { _id: { $in: memberships.map(m => m.org_id) } }] }).lean();
  const employees = await Employee.find({ userId: user._id, koraGoAccess: true }).select('owner_id').lean();
  const scopes = organizations.flatMap(org => {
    const owner = String(org.owner_id) === String(user._id);
    const membership = memberships.find(m => String(m.org_id) === String(org._id));
    if (!owner && !['manager', 'employee'].includes(membership?.role)) return [];
    if (!owner && !employees.some(e => String(e.owner_id) === String(org.owner_id))) return [];
    return [{ id: String(org._id), name: org.name, experience: owner || membership.role === 'manager' ? 'owner' : 'employee', permissions: owner ? ['*'] : membership.permissions || [], locations: (org.locations || []).filter(l => l.active !== false && (owner || !membership.locationIds?.length || membership.locationIds.includes(String(l._id)))).map(l => ({ id: String(l._id), name: l.name })) }];
  });
  if (!scopes.length) throw new AppError(403, 'No active mobile organization membership. Contact your manager.');
  return { product: 'kora_go', organizations: scopes };
}

export const mobileContext = catchAsync(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { user: { id: String(req.user._id), name: req.user.name, email: req.user.email }, ...await mobileIdentity(req.user) } });
});

export const mobileLogout = catchAsync(async (req, res) => {
  if (req.auth?.sid) await NvAuthSession.updateOne({ _id: req.auth.sid, user_id: req.user._id }, { $set: { revokedAt: new Date() }, $unset: { refreshTokenHash: 1 } });
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { signedOut: true } });
});

export const refreshMobileSession = catchAsync(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const token = req.body?.refreshToken;
  if (typeof token !== 'string' || token.length > 8192) throw new AppError(401, 'Invalid refresh token');
  let decoded;
  try { decoded = jwt.verify(token, process.env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] }); }
  catch { throw new AppError(401, 'Invalid or expired refresh token'); }
  if (decoded.token_use === 'access' || !mongoose.isValidObjectId(decoded._id) || !mongoose.isValidObjectId(decoded.sid)) throw new AppError(401, 'Sign in again to renew this session');
  const user = await User.findById(decoded._id);
  if (!user || user.isBlocked || !user.verificationInfo?.verified || (user.tokenVersion || 0) !== (decoded.tokenVersion || 0)) throw new AppError(401, 'Session revoked. Sign in again.');
  const session = await NvAuthSession.findOne({ _id: decoded.sid, user_id: user._id, revokedAt: null, expiresAt: { $gt: new Date() } }).select('+refreshTokenHash');
  if (!session) throw new AppError(401, 'Session revoked. Sign in again.');
  await mobileIdentity(user);
  const hash = refreshHash(token);
  // Existing login sessions migrate on first refresh, only with their current token.
  if (session.refreshTokenHash ? session.refreshTokenHash !== hash : user.refreshToken !== token) throw new AppError(401, 'Refresh token already used or revoked');
  const payload = { _id: String(user._id), email: user.email, role: user.role, tokenVersion: user.tokenVersion || 0, auth_time: decoded.auth_time, sid: decoded.sid, jti: crypto.randomUUID() };
  const remaining = Math.floor((session.expiresAt.getTime() - Date.now()) / 1000);
  if (remaining < 1) throw new AppError(401, 'Session expired. Sign in again.');
  const accessToken = createToken({ ...payload, token_use: 'access' }, process.env.JWT_ACCESS_SECRET, Math.min(86400, remaining));
  const refreshToken = createToken({ ...payload, token_use: 'refresh' }, process.env.JWT_REFRESH_SECRET, remaining);
  const claimed = await NvAuthSession.updateOne({ _id: session._id, revokedAt: null, expiresAt: { $gt: new Date() }, refreshTokenHash: session.refreshTokenHash || null }, { $set: { refreshTokenHash: refreshHash(refreshToken) } });
  if (!claimed.modifiedCount) throw new AppError(401, 'Refresh token already used or revoked');
  res.set('Cache-Control', 'no-store');
  res.json({ success: true, data: { accessToken, refreshToken } });
});

