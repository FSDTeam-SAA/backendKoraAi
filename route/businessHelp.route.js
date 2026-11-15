import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import AppError from '../errors/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { assertId, parsePaging, searchFilter } from '../utils/novyaHelpers.js';
import { assistantOwner } from '../controller/businessAssistant.controller.js';
import { NvArticle } from '../model/novyaSupport.model.js';
import SupportTicket from '../model/supportTicket.model.js';
import { BusinessHelpFeedback, BusinessSupportAttachment } from '../model/businessHelp.model.js';
import { businessHelpCatalog } from '../utils/businessHelpCatalog.js';
const r = express.Router();
const send = (res, data, meta) => res.json({ success: true, data, ...(meta ? { meta } : {}) });
const text = (value, label, max) => { if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw new AppError(400, `${label} must be 1–${max} characters`); return value.trim(); };
const own = req => ({ $or: [{ assigned_to_owner_id: req.user._id }, { created_by_partner_id: req.user._id }] });
const published = { status: 'published', audience: 'organizations' };
const ticket = async req => { assertId(req.params.id); const row = await SupportTicket.findOne({ _id: req.params.id, ...own(req) }).populate('replies.sender_id', 'name role'); if (!row) throw new AppError(404, 'Support request not found'); return row; };
const safeTicket = row => { const data = row.toObject ? row.toObject() : row; return { ...data, replies: (data.replies || []).filter(reply => !reply.isInternal).map(reply => ({ _id: reply._id, message: reply.message, createdAt: reply.createdAt, sender: reply.sender_id?.name || 'Support team', role: reply.sender_id?.role || 'support' })) }; };
r.use(assistantOwner);
r.get('/articles', catchAsync(async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.slice(0, 100).trim() : '';
  const rows = await NvArticle.find({ ...published, ...searchFilter(q, ['title', 'summary', 'body', 'tags']) }).select('title summary category body updatedAt').sort({ publishedAt: -1 }).limit(200).lean();
  const builtin = businessHelpCatalog.filter(row => !q || `${row.title} ${row.summary} ${row.body}`.toLowerCase().includes(q.toLowerCase()));
  const all = [...builtin, ...rows];
  const categories = [...new Set([...businessHelpCatalog.map(row => row.category), ...rows.map(row => row.category)])];
  send(res, { articles: all.filter(row => !req.query.category || row.category === req.query.category).map(({ body, ...row }) => row), categories });
}));
async function articleByKey(key) { const builtin = businessHelpCatalog.find(row => row._id === key); if (builtin) return builtin; assertId(key); const row = await NvArticle.findOne({ _id: key, ...published }).select('title summary body category updatedAt').lean(); if (!row) throw new AppError(404, 'Article not found'); return row; }
r.get('/articles/:key', catchAsync(async (req, res) => { const row = await articleByKey(req.params.key); const feedback = await BusinessHelpFeedback.findOne({ owner_id: req.user._id, articleKey: req.params.key }).lean(); send(res, { ...row, feedback: feedback?.helpful ?? null }); }));
r.post('/articles/:key/feedback', catchAsync(async (req, res) => { await articleByKey(req.params.key); if (typeof req.body.helpful !== 'boolean') throw new AppError(400, 'Choose a feedback option'); await BusinessHelpFeedback.findOneAndUpdate({ owner_id: req.user._id, articleKey: req.params.key }, { $set: { helpful: req.body.helpful } }, { upsert: true, runValidators: true }); send(res, { helpful: req.body.helpful }); }));
r.get('/tickets', catchAsync(async (req, res) => {
  const { page, limit, skip } = parsePaging(req.query); const filter = { ...own(req) };
  if (req.query.status) { if (!['open', 'in_progress', 'pending_approval', 'resolved', 'closed'].includes(req.query.status)) throw new AppError(400, 'Invalid support status'); filter.status = req.query.status; }
  const [rows, total, counts] = await Promise.all([SupportTicket.find(filter).select('ticket_id subject type priority status createdAt updatedAt').sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), SupportTicket.countDocuments(filter), SupportTicket.aggregate([{ $match: own(req) }, { $group: { _id: '$status', count: { $sum: 1 } } }])]);
  send(res, { tickets: rows, stats: { open: counts.filter(row => ['open', 'in_progress', 'pending_approval'].includes(row._id)).reduce((n, row) => n + row.count, 0), resolved: counts.filter(row => ['resolved', 'closed'].includes(row._id)).reduce((n, row) => n + row.count, 0) } }, { page, total, pages: Math.max(1, Math.ceil(total / limit)) });
}));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const acceptUpload = (req, res, next) => upload.single('file')(req, res, error => next(error?.code === 'LIMIT_FILE_SIZE' ? new AppError(413, 'Attachment must be 5 MB or smaller') : error));
r.post('/tickets', acceptUpload, catchAsync(async (req, res) => {
  const subject = text(req.body.subject, 'Subject', 160), description = text(req.body.description, 'Description', 10000);
  const type = req.body.type || 'other', priority = req.body.priority || 'medium';
  if (!['technical_issue', 'account_access', 'billing', 'data_reports', 'integration', 'other'].includes(type) || !['low', 'medium', 'high', 'urgent'].includes(priority)) throw new AppError(400, 'Invalid request category or priority');
  const file = req.file;
  if (file) {
    const head = file.buffer.subarray(0, 8);
    const valid = (file.mimetype === 'image/png' && head.toString('hex') === '89504e470d0a1a0a') || (file.mimetype === 'image/jpeg' && head.subarray(0, 3).toString('hex') === 'ffd8ff') || (file.mimetype === 'application/pdf' && head.subarray(0, 5).toString() === '%PDF-');
    if (!valid) throw new AppError(400, 'Attach a PNG, JPEG or PDF file');
  }
  const row = await SupportTicket.create({ ticket_id: `SUP-${crypto.randomUUID().slice(0, 10).toUpperCase()}`, assigned_to_owner_id: req.user._id, created_by_partner_id: req.user._id, subject, type, priority, replies: [{ sender_id: req.user._id, message: description }] });
  if (file) { try { await BusinessSupportAttachment.create({ ticket_id: row._id, owner_id: req.user._id, name: file.originalname.replace(/[\r\n\\/"<>]/g, '_').slice(0, 160), mime: file.mimetype, bytes: file.size, content: file.buffer }); } catch (error) { await SupportTicket.deleteOne({ _id: row._id }); throw error; } }
  send(res, { _id: row._id, ticket_id: row.ticket_id });
}));
r.get('/tickets/:id', catchAsync(async (req, res) => { const row = await ticket(req); const attachments = await BusinessSupportAttachment.find({ ticket_id: row._id }).select('name mime bytes').lean(); send(res, { ...safeTicket(row), attachments }); }));
r.post('/tickets/:id/reply', catchAsync(async (req, res) => { const row = await ticket(req); if (['closed', 'resolved'].includes(row.status)) throw new AppError(409, 'This request is closed. Create a new request for further help.'); const message = text(req.body.message, 'Reply', 10000); const saved = await SupportTicket.findOneAndUpdate({ _id: row._id, ...own(req), status: { $nin: ['closed', 'resolved'] } }, { $push: { replies: { sender_id: req.user._id, message, isInternal: false } } }, { returnDocument: 'after', runValidators: true }); if (!saved) throw new AppError(409, 'The request was closed. Refresh to see its latest status.'); send(res, { saved: true }); }));
r.get('/tickets/:id/attachments/:attachmentId', catchAsync(async (req, res) => { await ticket(req); assertId(req.params.attachmentId); const file = await BusinessSupportAttachment.findOne({ _id: req.params.attachmentId, ticket_id: req.params.id }).select('+content'); if (!file) throw new AppError(404, 'Attachment not found'); res.set({ 'Content-Type': file.mime, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, no-store' }); res.send(file.content); }));
export default r;
