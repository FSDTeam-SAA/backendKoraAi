import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import JSZip from 'jszip';
import { MongoMemoryServer } from 'mongodb-memory-server';
import User from '../model/user.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvConversation, NvFolder } from '../model/novyaKora.model.js';
import { BusinessKnowledge, businessKnowledgeContext } from '../model/businessKnowledge.model.js';
import { OwnerSettings } from '../model/businessOwnerSettings.model.js';
import { protect } from '../middleware/auth.middleware.js';
import assistant from '../route/businessAssistant.route.js';
import ai from '../utils/gemini.js';

let db, app, owner, other, ownerToken, otherToken, employeeToken;
const oldSecret = process.env.JWT_ACCESS_SECRET, oldGemini = process.env.GEMINI_API_KEY;
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'isolated-assistant-tests-signing-secret';
  process.env.GEMINI_API_KEY = '';
  db = await MongoMemoryServer.create(); await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  owner = await User.create({ name: 'Owner', email: 'assistant-owner@example.invalid', password: 'test-only-password', role: 'business_owner', timezone: 'UTC' });
  other = await User.create({ name: 'Other', email: 'assistant-other@example.invalid', password: 'test-only-password', role: 'business_owner' });
  const employee = await User.create({ name: 'Employee', email: 'assistant-staff@example.invalid', password: 'test-only-password', role: 'employee' });
  await NvOrganization.create({ org_code: 'ORG-ASSISTANT', name: 'Our business', owner_id: owner._id, status: 'active' });
  const token = user => jwt.sign({ _id: String(user._id), tokenVersion: 0 }, process.env.JWT_ACCESS_SECRET);
  ownerToken = token(owner); otherToken = token(other); employeeToken = token(employee);
  app = express(); app.use(express.json()); app.use('/assistant', protect, assistant); app.use((error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }));
}, { timeout: 120000 });
after(async () => { await mongoose.disconnect(); if (db) await db.stop(); if (oldSecret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = oldSecret; if (oldGemini === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = oldGemini; });
const get = (path, token = ownerToken) => request(app).get(`/assistant${path}`).set('Authorization', `Bearer ${token}`);
const post = (path, data, token = ownerToken) => request(app).post(`/assistant${path}`).set('Authorization', `Bearer ${token}`).send(data);
const patch = (path, data, token = ownerToken) => request(app).patch(`/assistant${path}`).set('Authorization', `Bearer ${token}`).send(data);

test('knowledge reads require an authenticated owner and empty summaries contain real zero counts', async () => {
  assert.equal((await request(app).get('/assistant/knowledge/summary')).status, 401);
  assert.equal((await get('/knowledge/summary', employeeToken)).status, 403);
  const response = await get('/knowledge/summary');
  assert.equal(response.status, 200); assert.equal(response.body.data.blocks.length, 8); assert.equal(response.body.data.total, 0);
  assert.ok(response.body.data.blocks.every(block => block.count === 0));
});
test('knowledge ownership, literal searches and optimistic revisions are enforced', async () => {
  const created = await post('/knowledge', { owner_id: other._id, title: 'Parking information', content: 'Free parking behind the building.', block: 'business', topic: 'Locations & Hours' });
  assert.equal(created.status, 200); assert.equal(String(created.body.data.owner_id), String(owner._id));
  const id = created.body.data._id;
  assert.equal((await get(`/knowledge/${id}`, otherToken)).status, 404);
  assert.equal((await patch(`/knowledge/${id}`, { revision: 1, title: 'Stolen' }, otherToken)).status, 409);
  const edits = await Promise.all(['Updated parking', 'Another parking edit'].map(title => patch(`/knowledge/${id}`, { revision: 1, title })));
  assert.deepEqual(edits.map(response => response.status).sort(), [200, 409]);
  assert.equal((await get('/knowledge?q=.*')).body.data.length, 0);
  assert.equal((await post('/knowledge', { title: 'Bad URL', content: 'Text', block: 'business', sourceType: 'url', sourceUrl: 'javascript:alert(1)' })).status, 400);
  assert.equal((await post('/knowledge', { title: 'Bad block', content: 'Text', block: 'foreign' })).status, 400);
});
test('private, archived and foreign knowledge are never supplied to Assistant', async () => {
  await BusinessKnowledge.create([{ owner_id: owner._id, title: 'Parking private', content: 'Private parking secret', block: 'business', visibility: 'private' }, { owner_id: owner._id, title: 'Parking archived', content: 'Archived parking secret', block: 'business', status: 'archived' }, { owner_id: other._id, title: 'Parking foreign', content: 'Foreign parking secret', block: 'business' }]);
  const context = await businessKnowledgeContext(owner._id, 'Tell me about parking');
  assert.equal(context.length, 1); assert.equal(context[0].content, 'Free parking behind the building.');
  const own = await BusinessKnowledge.findOne({ owner_id: owner._id, visibility: 'assistant', status: 'active' });
  const archived = await patch(`/knowledge/${own._id}`, { revision: own.revision, status: 'archived' });
  assert.equal(archived.status, 200); assert.equal((await businessKnowledgeContext(owner._id, 'parking')).length, 0);
  const restored = await patch(`/knowledge/${own._id}`, { revision: archived.body.data.revision, status: 'active' });
  assert.equal(restored.status, 200); assert.equal(restored.body.data.status, 'active');
});
test('folders and chat history retain owner boundaries and support archive/restore', async () => {
  const folder = (await post('/folders', { name: 'Customers', description: 'Our conversations', owner_id: other._id })).body.data;
  const foreign = await NvFolder.create({ name: 'Private foreign folder', owner_id: other._id });
  const chat = await NvConversation.create({ conv_code: 'CNV-ASSISTANT-ONE', title: 'Customer support', owner_id: owner._id, messages: [{ role: 'user', content: 'Question' }] });
  assert.equal((await patch(`/conversations/${chat._id}`, { folder_id: foreign._id })).status, 404);
  assert.equal((await patch(`/conversations/${chat._id}`, { folder_id: folder._id, pinned: true })).status, 200);
  assert.equal((await get(`/conversations/${chat._id}`, otherToken)).status, 404);
  assert.equal((await get(`/conversations?folder=${foreign._id}`)).status, 404);
  assert.equal((await get('/folders')).body.data.find(row => row._id === folder._id).chatCount, 1);
  assert.equal((await patch(`/conversations/${chat._id}`, { status: 'archived' })).status, 200);
  assert.equal((await get('/conversations?archived=true')).body.data.length, 1);
  assert.equal((await patch(`/conversations/${chat._id}`, { status: 'active' })).status, 200);
  assert.equal((await patch(`/folders/${folder._id}`, { archive: true })).status, 200);
  assert.ok(!(await get('/folders')).body.data.some(row => row._id === folder._id));
  assert.ok((await get('/folders?archived=true')).body.data.some(row => row._id === folder._id));
  assert.equal((await patch(`/folders/${folder._id}`, { archive: false })).status, 200);
  assert.ok((await get('/folders')).body.data.some(row => row._id === folder._id));
  assert.equal((await get(`/conversations/${chat._id}`)).status, 200);
});
function tinyPdf(text) {
  const content = `BT /F1 12 Tf 50 750 Td (${text}) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf); pdf += 'xref\n0 6\n0000000000 65535 f \n'; offsets.slice(1).forEach(offset => { pdf += `${String(offset).padStart(10, '0')} 00000 n \n`; }); pdf += `trailer\n<< /Root 1 0 R /Size 6 >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}
test('TXT, PDF and DOCX imports save extracted text; unsupported and corrupt documents fail', async () => {
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  zip.file('word/document.xml', '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Service guide from a real DOCX.</w:t></w:r></w:p></w:body></w:document>');
  const docx = await zip.generateAsync({ type: 'nodebuffer' });
  for (const [file, bytes, expected] of [['rules.txt', Buffer.from('Cancellation notice: 24 hours.'), 'Cancellation notice'], ['guide.pdf', tinyPdf('Opening hours: Monday to Friday.'), 'Opening hours'], ['guide.docx', docx, 'Service guide']]) {
    const response = await request(app).post('/assistant/knowledge/import').set('Authorization', `Bearer ${ownerToken}`).field('block', 'policies').field('topic', 'Booking').attach('file', bytes, file);
    assert.equal(response.status, 200, JSON.stringify(response.body)); assert.ok(response.body.data.content.includes(expected)); assert.equal(response.body.data.sourceType, 'document');
  }
  const invalid = await request(app).post('/assistant/knowledge/import').set('Authorization', `Bearer ${ownerToken}`).field('block', 'business').attach('file', Buffer.from('Not a PDF'), 'corrupt.pdf');
  assert.equal(invalid.status, 422);
  const executable = await request(app).post('/assistant/knowledge/import').set('Authorization', `Bearer ${ownerToken}`).field('block', 'business').attach('file', Buffer.from('not allowed'), 'program.exe');
  assert.equal(executable.status, 400);
});
test('chat persists actual provider replies, knowledge context and folder assignment', async t => {
  process.env.GEMINI_API_KEY = 'mocked-test-provider-not-a-real-key';
  let captured;
  t.mock.method(ai.models, 'generateContent', async input => { captured = input; return { text: 'Free parking is available behind the building.' }; });
  const folder = await NvFolder.create({ owner_id: owner._id, name: 'Parking questions' });
  try {
    const response = await post('/chat', { message: 'Where is parking?', folderId: String(folder._id) });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.ok(JSON.stringify(captured).includes('Free parking behind the building'));
    assert.ok(!JSON.stringify(captured).includes('Private parking secret')); assert.ok(!JSON.stringify(captured).includes('Foreign parking secret'));
    const conversation = (await get(`/conversations/${response.body.data.conversationId}`)).body.data;
    assert.equal(conversation.messages.length, 2); assert.equal(conversation.folder_id, String(folder._id)); assert.equal(conversation.messages[1].meta.sources.length, 1);
    await patch(`/conversations/${conversation._id}`, { status: 'archived' });
    assert.equal((await post('/chat', { conversationId: conversation._id, message: 'Continue' })).status, 409);
  } finally { process.env.GEMINI_API_KEY = ''; }
});
test('Assistant honors saved history and knowledge opt-outs while retaining its action boundaries', async t => {
  process.env.GEMINI_API_KEY = 'mocked-test-provider-not-a-real-key';
  let captured;
  t.mock.method(ai.models, 'generateContent', async input => { captured = input; return { text: 'Here is a concise answer.' }; });
  const conversation = await NvConversation.create({ conv_code: 'CNV-PRIVACY-TEST', owner_id: owner._id, kind: 'chat', title: 'Private history', messages: [{ role: 'user', content: 'Old sensitive history must be excluded.' }] });
  await OwnerSettings.create({ owner_id: owner._id, sections: { memory: { useHistory: false, useBusinessKnowledge: false }, personalAi: { usePreferences: true, instructions: 'Use a friendly tone.' } } });
  try {
    const response = await post('/chat', { conversationId: String(conversation._id), message: 'Where is parking?' });
    assert.equal(response.status, 200, JSON.stringify(response.body)); assert.deepEqual(response.body.data.sources, []);
    assert.equal(captured.contents.length, 1); assert.ok(!JSON.stringify(captured).includes('Old sensitive history')); assert.ok(!JSON.stringify(captured).includes('Free parking behind the building')); assert.ok(JSON.stringify(captured).includes('Use a friendly tone.')); assert.ok(captured.config.systemInstruction.includes('cannot execute changes'));
  } finally { await OwnerSettings.deleteOne({ owner_id: owner._id }); process.env.GEMINI_API_KEY = ''; }
});
