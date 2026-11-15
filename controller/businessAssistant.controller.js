import AppError from '../errors/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { assertId, searchFilter, parsePaging } from '../utils/novyaHelpers.js';
import { NvFolder, NvConversation } from '../model/novyaKora.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { BusinessKnowledge, businessKnowledgeBlocks } from '../model/businessKnowledge.model.js';

const send = (res, data, meta) => res.json({ success: true, data, ...(meta ? { meta } : {}) });
const text = (value, name, max, required = false) => {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new AppError(400, `${name} must be ${required ? '1–' : 'at most '}${max} characters`);
  return value.trim();
};
export const assistantOwner = catchAsync(async (req, _res, next) => {
  if (req.user?.role !== 'business_owner') throw new AppError(403, 'Business owner access required');
  const org = await NvOrganization.findOne({ owner_id: req.user._id }).select('status').lean();
  if (org && ['suspended', 'churned'].includes(org.status)) throw new AppError(403, 'Organization operations are restricted');
  next();
});
const ownFolder = async (req, id, includeArchived = false) => { assertId(id); const folder = await NvFolder.findOne({ _id: id, owner_id: req.user._id, ...(includeArchived ? {} : { archivedAt: null }) }); if (!folder) throw new AppError(404, 'Folder not found'); return folder; };

export const listConversations = catchAsync(async (req, res) => {
  const { page, limit, skip } = parsePaging(req.query);
  const filter = { owner_id: req.user._id, kind: 'chat', status: req.query.archived === 'true' ? 'archived' : { $ne: 'archived' }, ...searchFilter(typeof req.query.q === 'string' ? req.query.q.slice(0, 80) : '', ['title']) };
  if (req.query.folder) { await ownFolder(req, req.query.folder); filter.folder_id = req.query.folder; }
  const [rows, total] = await Promise.all([NvConversation.find(filter).select('title folder_id lastMessageAt pinned status').sort({ pinned: -1, lastMessageAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), NvConversation.countDocuments(filter)]);
  send(res, rows, { page, total, pages: Math.max(1, Math.ceil(total / limit)) });
});
export const getConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const row = await NvConversation.findOne({ _id: req.params.id, owner_id: req.user._id, kind: 'chat' }).lean();
  if (!row) throw new AppError(404, 'Conversation not found');
  send(res, { ...row, messages: row.messages.slice(-100), earlierMessages: Math.max(0, row.messages.length - 100) });
});
export const updateConversation = catchAsync(async (req, res) => {
  assertId(req.params.id);
  const patch = {};
  if (req.body.title !== undefined) patch.title = text(req.body.title, 'Title', 160, true);
  if (req.body.folder_id !== undefined) { if (req.body.folder_id !== null) await ownFolder(req, req.body.folder_id); patch.folder_id = req.body.folder_id; }
  if (req.body.pinned !== undefined) { if (typeof req.body.pinned !== 'boolean') throw new AppError(400, 'Pinned must be boolean'); patch.pinned = req.body.pinned; }
  if (req.body.status !== undefined) { if (!['active', 'archived'].includes(req.body.status)) throw new AppError(400, 'Invalid conversation status'); patch.status = req.body.status; }
  if (!Object.keys(patch).length) throw new AppError(400, 'No changes supplied');
  const row = await NvConversation.findOneAndUpdate({ _id: req.params.id, owner_id: req.user._id, kind: 'chat' }, { $set: patch }, { returnDocument: 'after', runValidators: true });
  if (!row) throw new AppError(404, 'Conversation not found');
  send(res, { _id: row._id, title: row.title, folder_id: row.folder_id, pinned: row.pinned, status: row.status });
});
export const listFolders = catchAsync(async (req, res) => {
  const [folders, counts] = await Promise.all([NvFolder.find({ owner_id: req.user._id, archivedAt: req.query.archived === 'true' ? { $ne: null } : null }).sort({ updatedAt: -1 }).lean(), NvConversation.aggregate([{ $match: { owner_id: req.user._id, kind: 'chat', status: { $ne: 'archived' } } }, { $group: { _id: '$folder_id', count: { $sum: 1 } } }])]);
  send(res, folders.map(folder => ({ ...folder, chatCount: counts.find(count => String(count._id) === String(folder._id))?.count || 0 })));
});
export const createFolder = catchAsync(async (req, res) => send(res, await NvFolder.create({ owner_id: req.user._id, name: text(req.body.name, 'Folder name', 80, true), description: req.body.description === undefined ? '' : text(req.body.description, 'Description', 300) })));
export const updateFolder = catchAsync(async (req, res) => {
  const folder = await ownFolder(req, req.params.id, true);
  if (req.body.name !== undefined) folder.name = text(req.body.name, 'Folder name', 80, true);
  if (req.body.description !== undefined) folder.description = text(req.body.description, 'Description', 300);
  if (typeof req.body.archive === 'boolean') folder.archivedAt = req.body.archive ? new Date() : null;
  await folder.save(); send(res, folder);
});
export const knowledgeSummary = catchAsync(async (req, res) => {
  const rows = await BusinessKnowledge.find({ owner_id: req.user._id, status: 'active' }).select('title block topic sourceType fileName visibility updatedAt').sort({ updatedAt: -1 }).lean();
  send(res, { blocks: businessKnowledgeBlocks.map(block => ({ ...block, count: rows.filter(row => row.block === block.key).length, assistantCount: rows.filter(row => row.block === block.key && row.visibility === 'assistant').length, topics: block.topics.map(name => ({ name, count: rows.filter(row => row.block === block.key && row.topic === name).length })), updatedAt: rows.find(row => row.block === block.key)?.updatedAt || null })), total: rows.length, assistantCount: rows.filter(row => row.visibility === 'assistant').length, files: rows.filter(row => row.sourceType === 'document').length, updatedAt: rows[0]?.updatedAt || null, recentFiles: rows.filter(row => row.sourceType === 'document').slice(0, 5), graphItems: rows.slice(0, 500) });
});
export const listKnowledge = catchAsync(async (req, res) => {
  const { page, limit, skip } = parsePaging(req.query), filter = { owner_id: req.user._id, status: req.query.archived === 'true' ? 'archived' : 'active' };
  if (req.query.block) filter.block = req.query.block;
  if (req.query.topic) filter.topic = req.query.topic;
  if (req.query.q) Object.assign(filter, searchFilter(String(req.query.q).slice(0, 80), ['title', 'content', 'topic']));
  const [rows, total] = await Promise.all([BusinessKnowledge.find(filter).select('-content').sort({ updatedAt: -1, _id: -1 }).skip(skip).limit(limit).lean(), BusinessKnowledge.countDocuments(filter)]);
  send(res, rows, { page, total, pages: Math.max(1, Math.ceil(total / limit)) });
});
export const getKnowledge = catchAsync(async (req, res) => { assertId(req.params.id); const row = await BusinessKnowledge.findOne({ _id: req.params.id, owner_id: req.user._id }).lean(); if (!row) throw new AppError(404, 'Knowledge not found'); send(res, row); });
function knowledgePatch(body, creating = false) {
  const patch = {};
  for (const [key, max] of [['title', 160], ['content', 60000], ['topic', 80]]) if (creating || body[key] !== undefined) patch[key] = text(body[key] ?? (key === 'topic' ? 'Company Profile' : undefined), key, max, true);
  if (creating || body.block !== undefined) { if (!businessKnowledgeBlocks.some(block => block.key === body.block)) throw new AppError(400, 'Choose a knowledge block'); patch.block = body.block; }
  if (body.visibility !== undefined) { if (!['assistant', 'private'].includes(body.visibility)) throw new AppError(400, 'Invalid visibility'); patch.visibility = body.visibility; }
  if (body.sourceUrl !== undefined) {
    const url = text(body.sourceUrl, 'Source URL', 2000);
    if (url) { let parsed; try { parsed = new URL(url); } catch { throw new AppError(400, 'Enter a valid source URL'); } if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new AppError(400, 'Enter an HTTP(S) URL without credentials'); }
    patch.sourceUrl = url;
  }
  return patch;
}
export const createKnowledge = catchAsync(async (req, res) => {
  if (!['manual', 'url', 'business'].includes(req.body.sourceType || 'manual')) throw new AppError(400, 'Use the document upload to add a file');
  const patch = knowledgePatch(req.body, true);
  if (req.body.sourceType === 'url' && !patch.sourceUrl) throw new AppError(400, 'Source URL required');
  send(res, await BusinessKnowledge.create({ ...patch, sourceType: req.body.sourceType || 'manual', owner_id: req.user._id }));
});
export const updateKnowledge = catchAsync(async (req, res) => {
  assertId(req.params.id);
  if (!Number.isInteger(req.body.revision) || req.body.revision < 1) throw new AppError(400, 'Knowledge revision required');
  const patch = knowledgePatch(req.body);
  if (req.body.status !== undefined) { if (!['active', 'archived'].includes(req.body.status)) throw new AppError(400, 'Invalid knowledge status'); patch.status = req.body.status; }
  if (!Object.keys(patch).length) throw new AppError(400, 'No changes supplied');
  const row = await BusinessKnowledge.findOneAndUpdate({ _id: req.params.id, owner_id: req.user._id, revision: req.body.revision }, { $set: patch, $inc: { revision: 1 } }, { returnDocument: 'after', runValidators: true });
  if (!row) throw new AppError(409, 'This item changed or is unavailable. Reload before saving.');
  send(res, row);
});
export const importDocument = catchAsync(async (req, res) => {
  if (!req.file) throw new AppError(400, 'Choose a document');
  const extension = req.file.originalname.split('.').at(-1).toLowerCase();
  let content;
  try {
    if (extension === 'pdf') { const { PDFParse } = await import('pdf-parse'); const parser = new PDFParse({ data: req.file.buffer }); try { content = (await parser.getText()).text; } finally { await parser.destroy(); } }
    else if (extension === 'docx') { const mammoth = await import('mammoth'); content = (await mammoth.extractRawText({ buffer: req.file.buffer })).value; }
    else content = req.file.buffer.toString('utf8');
  } catch { throw new AppError(422, 'This document could not be read. Try a text-based PDF, DOCX or plain-text file.'); }
  content = String(content || '').trim();
  if (!content || content.includes('\u0000')) throw new AppError(422, 'No readable text found. Use a text-based document or paste the information manually.');
  if (content.length > 60000) throw new AppError(422, 'The extracted text exceeds 60,000 characters. Split the document into smaller sections.');
  const patch = knowledgePatch({ ...req.body, title: req.body.title || req.file.originalname.slice(0, 160), content }, true);
  send(res, await BusinessKnowledge.create({ ...patch, owner_id: req.user._id, sourceType: 'document', fileName: req.file.originalname.slice(0, 250), fileBytes: req.file.size }));
});
