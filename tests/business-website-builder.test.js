import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { protect } from '../middleware/auth.middleware.js';
import { createWebsiteBuilderRouter } from '../route/businessWebsiteBuilder.route.js';
import publicSites from '../route/novyaPublicSites.route.js';
import User from '../model/user.model.js';
import Subscription from '../model/subscription.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvMembership } from '../model/novyaMembership.model.js';
import { NvSitePage } from '../model/novyaWorkspace.model.js';
import { NvPlanVersion } from '../model/novyaBilling.model.js';
import { ensurePlanVersion } from '../utils/novyaEntitlements.js';

let db, app, token, otherToken, org, site, page, readerToken;
const previousSecret = process.env.JWT_ACCESS_SECRET;
before(async () => {
  process.env.JWT_ACCESS_SECRET = 'website-tests-only-signing-secret';
  db = await MongoMemoryReplSet.create({ replSet: { count: 1 } }); await mongoose.connect(db.getUri());
  await Promise.all(Object.values(mongoose.models).map(model => model.init()));
  const owner = await User.create({ name: 'Site owner', email: 'site-owner@example.invalid', password: 'test-password', role: 'business_owner' });
  const other = await User.create({ name: 'Other owner', email: 'other-site-owner@example.invalid', password: 'test-password', role: 'business_owner' });
  const reader = await User.create({ name: 'Reader', email: 'site-reader@example.invalid', password: 'test-password', role: 'employee' });
  org = await NvOrganization.create({ org_code: 'SITE-OWNER', name: 'Site business', owner_id: owner._id, status: 'active' });
  const foreign = await NvOrganization.create({ org_code: 'SITE-OTHER', name: 'Other business', owner_id: other._id, status: 'active' });
  const plan = await ensurePlanVersion('pro');
  await Subscription.create({ owner_id: owner._id, org_id: org._id, status: 'active', planVersion_id: plan._id });
  await Subscription.create({ owner_id: other._id, org_id: foreign._id, status: 'active', planVersion_id: plan._id });
  await NvMembership.create({ org_id: org._id, user_id: reader._id, role: 'employee', status: 'active', permissions: ['website.read'] });
  const sign = user => jwt.sign({ _id: String(user._id), tokenVersion: 0 }, process.env.JWT_ACCESS_SECRET);
  token = sign(owner); otherToken = sign(other); readerToken = sign(reader);
  app = express(); app.use(express.json()); app.use('/builder', protect, createWebsiteBuilderRouter({ uploadImage: async () => ({ secure_url: 'https://assets.example.invalid/studio.png', public_id: 'test/studio', width: 1, height: 1 }), generate: async ({ prompt, context }) => {
    if (prompt === 'Refine the typography') {
      const history = JSON.parse(context).conversation;
      assert.equal(history.length, 2);
      assert.equal(history[0].content, 'Make this more premium');
      assert.equal(history[1].proposalStatus, 'discarded');
    }
    if (prompt === 'provider failure') return null;
    if (prompt === 'CSS operators') return { title: 'CSS operators', html: '<main><section><h1>Valid CSS</h1></section></main>', css: 'main > section { color: blue; } @media (width < 1200px) { main > section { padding: 20px; } }' };
    return { title: 'Home', html: '<h1 onclick="bad()">Hello</h1><script>alert(1)</script><a href="javascript:bad()">Link</a>', css: 'h1 { color: gold; }' };
  } }));
  app.use('/public', publicSites);
  app.use((error, _req, res, _next) => res.status(error.code === 11000 ? 409 : error.statusCode || 500).json({ success: false, message: error.message }));
}, { timeout: 180000 });
after(async () => {
  await mongoose.disconnect(); if (db) await db.stop();
  if (previousSecret === undefined) delete process.env.JWT_ACCESS_SECRET; else process.env.JWT_ACCESS_SECRET = previousSecret;
});
const api = (method, path, auth = token) => request(app)[method](`/builder${path}`).set('Authorization', `Bearer ${auth}`);

test('owner creates a tenant-assigned site and generated page, then saves and reopens sanitized content', async () => {
  const created = await api('post', '/websites').send({ name: 'First website' });
  assert.equal(created.status, 201); site = created.body.data;
  assert.equal(site.org_id, String(org._id));
  const generated = await api('post', `/websites/${site._id}/generate`).send({ prompt: 'Create a home page', slug: 'home' });
  assert.equal(generated.status, 201, JSON.stringify(generated.body)); page = generated.body.data;
  assert.equal(page.html.includes('onclick'), false); assert.equal(page.html.includes('<script'), false); assert.equal(page.html.includes('javascript:'), false);
  assert.equal('versions' in page, false);
  const saved = await api('patch', `/websites/${site._id}/pages/${page._id}`).send({ css: 'h1 { color: blue; }', expectedVersion: page.__v });
  assert.equal(saved.status, 200); assert.equal(saved.body.data.__v, 1);
  const reopened = await api('get', `/websites/${site._id}/pages`);
  assert.equal(reopened.body.data[0].css, 'h1 { color: blue; }');
  const history = await NvSitePage.findById(page._id); assert.equal(history.versions.length, 1); assert.equal(history.versions[0].css, page.css);
});
test('tenant and child boundaries reject another owner and forged organization/fields', async () => {
  assert.equal((await api('get', `/websites/${site._id}`, otherToken)).status, 404);
  assert.equal((await api('get', `/websites/${site._id}/pages`, otherToken)).status, 404);
  assert.equal((await api('get', '/websites', otherToken)).body.data.length, 0);
  assert.equal((await api('post', '/websites').send({ name: 'Forged', org_id: org._id })).status, 400);
  assert.equal((await api('get', '/websites', otherToken).set('x-organization-id', String(org._id))).status, 403);
  assert.equal((await api('patch', `/websites/${site._id}/pages/${page._id}`, otherToken).send({ expectedVersion: 1, html: '<h1>Stolen</h1>' })).status, 404);
});
test('stale saves, unsafe CSS and duplicate generation cannot overwrite an accepted draft', async () => {
  assert.equal((await api('patch', `/websites/${site._id}/pages/${page._id}`).send({ expectedVersion: 0, html: 'stale' })).status, 409);
  assert.equal((await api('patch', `/websites/${site._id}/pages/${page._id}`).send({ expectedVersion: 1, css: '</style><script>bad()</script>' })).status, 400);
  assert.equal((await api('post', `/websites/${site._id}/generate`).send({ prompt: 'Again', slug: 'home' })).status, 409);
  assert.equal((await api('post', `/websites/${site._id}/generate`).send({ prompt: 'provider failure', slug: 'failed' })).status, 503);
  assert.equal(await NvSitePage.countDocuments({ website_id: site._id }), 1);
});
test('read-only members can read but cannot write; revoked sessions and restricted plans are rejected', async () => {
  const read = await api('get', '/context', readerToken).set('x-organization-id', String(org._id));
  assert.equal(read.status, 200); assert.equal(read.body.data.capabilities.write, false);
  assert.equal((await api('post', '/websites', readerToken).set('x-organization-id', String(org._id)).send({ name: 'Denied' })).status, 403);
  await NvMembership.updateMany({ org_id: org._id }, { $set: { status: 'revoked' } });
  assert.equal((await api('get', '/context', readerToken).set('x-organization-id', String(org._id))).status, 403);
  await Subscription.updateOne({ org_id: org._id }, { $set: { status: 'past_due' } });
  assert.equal((await api('get', '/websites')).status, 402);
});

test('page settings, duplication and deletion persist without crossing website ownership', async () => {
  await Subscription.updateOne({ org_id: org._id }, { $set: { status: 'active' } });
  const current = await NvSitePage.findById(page._id);
  const settings = await api('patch', `/websites/${site._id}/pages/${page._id}`).send({ expectedVersion: current.__v, title: 'Homepage', slug: 'homepage', seo: { title: 'Studio homepage', description: 'Our studio business.', noindex: true } });
  assert.equal(settings.status, 200, JSON.stringify(settings.body)); assert.equal(settings.body.data.seo.noindex, true);
  const duplicate = await api('post', `/websites/${site._id}/pages/${page._id}/duplicate`).send({ title: 'Homepage copy', slug: 'homepage-copy' });
  assert.equal(duplicate.status, 201); assert.equal(duplicate.body.data.html, current.html); assert.equal(duplicate.body.data.status, 'draft');
  assert.equal((await api('post', `/websites/${site._id}/pages/${page._id}/duplicate`, otherToken).send({ title: 'Foreign', slug: 'foreign' })).status, 404);
  assert.equal((await api('delete', `/websites/${site._id}/pages/${duplicate.body.data._id}`).send({ expectedVersion: 9 })).status, 409);
  assert.equal((await api('delete', `/websites/${site._id}/pages/${duplicate.body.data._id}`).send({ expectedVersion: 0 })).status, 200);
  assert.equal(await NvSitePage.exists({ _id: duplicate.body.data._id }), null);
});

test('navigation persists atomically, rejects stale revisions and excludes foreign page references', async () => {
  const response = await api('get', `/websites/${site._id}/navigation`);
  assert.equal(response.status, 200); const menu = response.body.data;
  menu.items[0].label = 'Welcome'; menu.items[0].visible = false;
  const saved = await api('patch', `/websites/${site._id}/navigation`).send({ expectedVersion: menu.version, items: menu.items });
  assert.equal(saved.status, 200); assert.equal(saved.body.data.version, menu.version + 1);
  const reload = await api('get', `/websites/${site._id}/navigation`); assert.equal(reload.body.data.items[0].label, 'Welcome'); assert.equal(reload.body.data.items[0].visible, false);
  assert.equal((await api('patch', `/websites/${site._id}/navigation`).send({ expectedVersion: menu.version, items: menu.items })).status, 409);
  assert.equal((await api('patch', `/websites/${site._id}/navigation`).send({ expectedVersion: saved.body.data.version, items: [{ ...menu.items[0], pageId: String(new mongoose.Types.ObjectId()) }] })).status, 400);
  assert.equal((await api('get', `/websites/${site._id}/navigation`, otherToken)).status, 404);
});

test('AI proposals preserve accepted content, enforce revisions and persist review history', async () => {
  const before = (await api('get', `/websites/${site._id}/pages`)).body.data[0];
  const proposal = await api('post', `/websites/${site._id}/proposals`).send({ pageId: before._id, expectedVersion: before.__v, prompt: 'Make this more premium' });
  assert.equal(proposal.status, 201, JSON.stringify(proposal.body));
  assert.equal((await NvSitePage.findById(before._id)).css, before.css);
  const edited = await api('patch', `/websites/${site._id}/pages/${before._id}`).send({ expectedVersion: before.__v, css: 'h1 { color: teal; }' });
  assert.equal(edited.status, 200);
  assert.equal((await api('post', `/websites/${site._id}/proposals/${proposal.body.data._id}/apply`).send({})).status, 409);
  assert.equal((await api('post', `/websites/${site._id}/proposals/${proposal.body.data._id}/discard`).send({})).status, 200);
  const fresh = await api('post', `/websites/${site._id}/proposals`).send({ pageId: before._id, expectedVersion: edited.body.data.__v, prompt: 'Refine the typography' });
  const applied = await api('post', `/websites/${site._id}/proposals/${fresh.body.data._id}/apply`).send({});
  assert.equal(applied.status, 200, JSON.stringify(applied.body)); assert.equal(applied.body.data.page.css, 'h1 { color: gold; }');
  assert.equal((await api('post', `/websites/${site._id}/proposals/${fresh.body.data._id}/apply`).send({})).status, 409);
  const messages = await api('get', `/websites/${site._id}/messages`); assert.equal(messages.body.data.length, 4); assert.equal(messages.body.data[3].proposal_id.status, 'applied');
  const scoped = await api('get', `/websites/${site._id}/messages?pageId=${before._id}`);
  assert.equal(scoped.status, 200);
  assert.equal(scoped.body.data.length, 4);
  assert.ok(scoped.body.data.every(message => message.page_id === String(before._id)));
  assert.equal((await api('get', `/websites/${site._id}/messages?pageId=invalid`)).status, 400);
  assert.equal((await api('get', `/websites/${site._id}/messages?pageId=${new mongoose.Types.ObjectId()}`)).status, 404);
  assert.equal((await api('get', `/websites/${site._id}/messages?pageId=${before._id}`, otherToken)).status, 404);
  assert.equal((await api('get', `/websites/${site._id}/proposals/${fresh.body.data._id}`, otherToken)).status, 404);
  const versions = await api('get', `/websites/${site._id}/pages/${before._id}/versions`);
  const restored = await api('post', `/websites/${site._id}/pages/${before._id}/restore`).send({ expectedVersion: applied.body.data.page.__v, version: versions.body.data.versions[0].version });
  assert.equal(restored.status, 200, JSON.stringify(restored.body)); assert.equal(restored.body.data.css, 'h1 { color: teal; }');
});

test('publishing freezes public content; newer drafts, release rollback and unpublish stay isolated', async () => {
  const draft = (await api('get', `/websites/${site._id}/pages`)).body.data;
  const expectedPages = draft.map(p => ({ id: p._id, version: p.__v }));
  const published = await api('post', `/websites/${site._id}/publish`).send({ expectedPages, note: 'First release' });
  assert.equal(published.status, 200, JSON.stringify(published.body)); assert.equal(published.body.data.version, 1);
  const slug = published.body.data.site.publicSlug, path = `/public/${slug}/${draft[0].slug}`;
  const firstLive = await request(app).get(path); assert.equal(firstLive.status, 200); assert.match(firstLive.text, /<title>Studio homepage<\/title>/); assert.match(firstLive.text, /noindex,nofollow/);
  assert.match(firstLive.headers['content-security-policy'], /^sandbox;/);
  assert.ok(!firstLive.headers['content-security-policy'].includes('allow-same-origin'));
  assert.equal(firstLive.headers['referrer-policy'], 'no-referrer');
  const edit = await api('patch', `/websites/${site._id}/pages/${draft[0]._id}`).send({ expectedVersion: draft[0].__v, html: '<h1>Private draft content</h1>' });
  assert.equal(edit.status, 200); assert.equal((await request(app).get(path)).text, firstLive.text);
  assert.equal((await api('post', `/websites/${site._id}/publish`).send({ expectedPages })).status, 409);
  const second = await api('post', `/websites/${site._id}/publish`).send({ expectedPages: [{ id: draft[0]._id, version: edit.body.data.__v }] });
  assert.equal(second.status, 200); assert.match((await request(app).get(path)).text, /Private draft content/);
  const restored = await api('post', `/websites/${site._id}/releases/1/republish`).send({ expectedPublishedVersion: 2 });
  assert.equal(restored.status, 200, JSON.stringify(restored.body)); assert.equal(restored.body.data.version, 3);
  assert.equal((await request(app).get(path)).text, firstLive.text);
  assert.equal((await NvSitePage.findById(draft[0]._id)).html, '<h1>Private draft content</h1>');
  assert.equal((await api('get', `/websites/${site._id}/releases`)).body.data.releases.length, 3);
  assert.equal((await api('post', `/websites/${site._id}/unpublish`).send({})).status, 200);
  assert.equal((await request(app).get(path)).status, 404);
});

test('brand kits, media and board comments stay within the organization', async () => {
  const brand = await api('post', '/brand-kits').send({ name: 'Studio colors', primary: '#cda66c', background: '#111111', foreground: '#eeeeee', font: 'Arial' });
  assert.equal(brand.status, 201, JSON.stringify(brand.body));
  const current = (await api('get', `/websites/${site._id}`)).body.data;
  assert.equal((await api('patch', `/websites/${site._id}`).send({ name: current.name, brandKitId: brand.body.data._id, expectedVersion: current.__v })).status, 200);
  assert.equal((await api('get', '/brand-kits', otherToken)).body.data.length, 0);
  const added = await api('post', `/websites/${site._id}/comments`).send({ pageId: page._id, kind: 'note', content: 'Review this heading before launch' });
  assert.equal(added.status, 201); assert.equal(added.body.data.authorName, 'Site owner');
  assert.equal((await api('patch', `/websites/${site._id}/comments/${added.body.data._id}`, otherToken).send({ resolved: true })).status, 404);
  assert.equal((await api('patch', `/websites/${site._id}/comments/${added.body.data._id}`).send({ resolved: true })).body.data.resolved, true);
  assert.equal((await api('get', `/websites/${site._id}/comments`)).body.data.length, 1);
  const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
  const asset = await api('post', `/websites/${site._id}/assets`).attach('file', png, { filename: 'studio.png', contentType: 'image/png' });
  assert.equal(asset.status, 201, JSON.stringify(asset.body));
  assert.equal((await api('get', `/websites/${site._id}/assets`)).body.data.length, 1);
  assert.equal((await api('get', `/websites/${site._id}/assets`, otherToken)).status, 404);
  assert.equal((await api('post', `/websites/${site._id}/assets`).attach('file', Buffer.from('<script>bad()</script>'), { filename: 'fake.png', contentType: 'image/png' })).status, 400);
});

test('generation, editing and publishing preserve CSS child selectors and range comparisons', async () => {
  const generated = await api('post', `/websites/${site._id}/generate`).send({ prompt: 'CSS operators', slug: 'css-operators' });
  assert.equal(generated.status, 201, JSON.stringify(generated.body));
  const record = generated.body.data;
  assert.match(record.css, /main > section/);
  const saved = await api('patch', `/websites/${site._id}/pages/${record._id}`).send({ css: record.css, expectedVersion: record.__v });
  assert.equal(saved.status, 200, JSON.stringify(saved.body));
  const proposal = await api('post', `/websites/${site._id}/proposals`).send({ prompt: 'CSS operators', pageId: record._id, expectedVersion: saved.body.data.__v });
  assert.equal(proposal.status, 201, JSON.stringify(proposal.body));
  const applied = await api('post', `/websites/${site._id}/proposals/${proposal.body.data._id}/apply`).send({});
  assert.equal(applied.status, 200, JSON.stringify(applied.body));
  const records = (await api('get', `/websites/${site._id}/pages`)).body.data;
  const published = await api('post', `/websites/${site._id}/publish`).send({ expectedPages: records.map(row => ({ id: row._id, version: row.__v })) });
  assert.equal(published.status, 200, JSON.stringify(published.body));
  const publicPage = await request(app).get(`/public/${published.body.data.site.publicSlug}/css-operators`);
  assert.equal(publicPage.status, 200);
  assert.ok(publicPage.text.includes(record.css));
  for (const css of ['</style><script>bad()</script>', '<STYLE>body{color:red}</STYLE>']) {
    assert.equal((await api('patch', `/websites/${site._id}/pages/${record._id}`).send({ css, expectedVersion: applied.body.data.page.__v })).status, 400);
  }
  assert.equal((await api('delete', `/websites/${site._id}/pages/${record._id}`).send({ expectedVersion: applied.body.data.page.__v })).status, 200);
});

test('concurrent site and page creation cannot exceed the plan quota', async () => {
  const plan = await NvPlanVersion.create({ slug: 'pro', version: 99, price: 149, currency: 'eur', features: { website: true }, limits: { websites: 2, websitePages: 2 } });
  await Subscription.updateOne({ org_id: org._id }, { $set: { planVersion_id: plan._id } });
  const sites = await Promise.all([1, 2].map(n => api('post', '/websites').send({ name: `Concurrent site ${n}` })));
  assert.deepEqual(sites.map(r => r.status).sort(), [201, 402]);
  const pages = await Promise.all([1, 2].map(n => api('post', `/websites/${site._id}/pages`).send({ title: `Concurrent page ${n}`, slug: `concurrent-${n}` })));
  assert.deepEqual(pages.map(r => r.status).sort(), [201, 402]);
  assert.equal(await NvSitePage.countDocuments({ website_id: site._id }), 2);
});
