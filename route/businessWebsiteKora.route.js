import express from 'express';
import AppError from '../errors/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import { ok, created, logAudit } from '../utils/novyaHelpers.js';
import { assertEntitlement, effectiveEntitlements } from '../utils/novyaEntitlements.js';
import { resolveTenant } from '../utils/novyaTenancy.js';
import { generateWebsiteImage, planSchema } from '../utils/websiteAI.js';
import { sanitizeWebsiteHtml } from '../utils/websiteContent.js';
import { createPageDraft } from '../utils/websiteQuota.js';
import { websiteBusiness } from '../utils/websiteBusiness.js';
import { LANGUAGES, PAGES, SECTIONS, THEMES, joinKit, kitCss, normalizePlan, pageTitle, renderPage, renderSection, splitKit } from '../utils/websiteKit.js';
import { NvWebsite, NvSitePage, NvAsset } from '../model/novyaWorkspace.model.js';
import { uploadOnCloudinary } from '../utils/commonMethod.js';
import { pageRevisionUpdate } from './businessWebsiteLifecycle.route.js';

const system = `You are Kora. You write complete, ready-to-publish website copy for a small business.
You choose sections and write words; the design is applied for you. Allowed section types: ${Object.entries(SECTIONS).map(([type, item]) => `${type} (${item.hint})`).join(', ')}.
Return every requested page once, using its given slug. Start "home" with a hero. Use 3 to 7 sections per page, and use a section type at most once per page.
Write warm, concrete, plain language in the requested language, addressed to the business's customers. Headings under 8 words. "description" is a search-result summary under 155 characters. "button" is 2 to 4 words, or empty.
For services, use the exact service names you are given as item titles and write one helpful sentence each.
Never invent facts: no prices, reviews, customer names, staff, awards, years, numbers, addresses, guarantees or offers that are not in the business data. Leave items empty for reviews, team, gallery, contact, hours and pricing; these are filled from real records.`;

export function websiteKoraRouter({ generate, uploadImage = uploadOnCloudinary, createImage = generateWebsiteImage, siteFor, body, text, publicPage }) {
  const r = express.Router();
  const pick = (value, options, label) => { if (typeof value !== 'string' || !Object.hasOwn(options, value)) throw new AppError(400, `Choose a valid ${label}`); return value; };
  const optional = (value, label, max) => value === undefined ? '' : text(value, label, max, true).trim();
  const designOf = site => ({ theme: THEMES[site.theme?.kit] ? site.theme.kit : 'clean', language: LANGUAGES[site.theme?.language] ? site.theme.language : 'en' });
  // Membership or plan may have changed during a long AI request.
  async function recheck(req) {
    const { entitlements } = await effectiveEntitlements((await resolveTenant(req, 'website.write')).org);
    assertEntitlement(entitlements, 'website'); req.entitlements = entitlements; await siteFor(req);
  }
  async function pictures(req, ids) {
    if (ids === undefined) return [];
    if (!Array.isArray(ids) || ids.length > 12 || ids.some(id => !/^[a-f\d]{24}$/i.test(id))) throw new AppError(400, 'Choose up to 12 pictures');
    const rows = await NvAsset.find({ _id: { $in: ids }, org_id: req.tenant.orgId, type: 'image' }).select('name file').lean();
    return ids.map(id => rows.find(row => String(row._id) === id)).filter(row => row?.file?.url).map(row => ({ url: row.file.url }));
  }
  // Kora writes the copy. When the AI service is down the owner still gets a complete starter page to work with.
  async function plan(req, { business, slugs, language, request, images }) {
    try {
      const result = await generate({ system, schema: planSchema, images: images.slice(0, 4).map(image => image.url), prompt: `Write these pages: ${slugs.filter(slug => slug !== 'legal').join(', ')}. Language: ${LANGUAGES[language]}.\nWhat the owner says: ${request || 'No extra wishes.'}`, context: JSON.stringify({ ...business, legal: undefined, contact: undefined }) });
      return { pages: normalizePlan(result, slugs), usedAI: true };
    } catch (error) {
      if (error?.statusCode !== 503) throw error;
      console.error('[WEBSITE AI]', error.message);
      return { pages: normalizePlan(null, slugs), usedAI: false };
    }
  }
  async function savePages(req, site, { pages, usedAI }, { business, theme, language, images, slugs, request }) {
    const saved = [], existing = await NvSitePage.countDocuments({ website_id: site._id }), taken = new Set((await NvSitePage.find({ website_id: site._id }).select('slug').lean()).map(page => page.slug));
    const wanted = pages.filter(page => !taken.has(page.slug));
    assertEntitlement(req.entitlements, 'websitePages', existing + wanted.length);
    for (const [index, page] of wanted.entries()) {
      const title = page.title || pageTitle(page.slug, language);
      const row = await createPageDraft(req, site._id, {
        slug: page.slug, title, html: sanitizeWebsiteHtml(renderPage(page, { business, language, images, slugs })), css: kitCss(theme), navOrder: existing + index,
        kind: page.slug === 'legal' ? 'legal' : 'page', showInNav: page.slug !== 'legal', generatedByKora: usedAI, prompt: request,
        seo: { title: page.slug === 'home' ? business.name : `${title} | ${business.name}`.slice(0, 120), description: page.description || (page.slug === 'home' ? business.about.slice(0, 155) : ''), noindex: false },
      });
      saved.push(publicPage(row));
    }
    return saved;
  }

  // Everything the simple builder needs to draw its choices.
  r.get('/websites/:siteId/studio', catchAsync(async (req, res) => {
    const site = await siteFor(req), business = await websiteBusiness(req.tenant.org, site);
    const list = (items, map) => Object.entries(items).map(([id, item]) => ({ id, ...map(item) }));
    ok(res, {
      business: { name: business.name, industry: business.industry, about: business.about, contact: business.contact, services: business.services.map(item => item.name), hasHours: !!business.hours?.some(Boolean) },
      design: { ...designOf(site), logo: site.theme?.logo || '' },
      themes: list(THEMES, ({ label, hint, bg, surface, text: ink, accent, heading, radius }) => ({ label, hint, bg, surface, text: ink, accent, heading, radius })),
      sections: list(SECTIONS, item => item), pages: list(PAGES, ({ label, required }) => ({ label, required: !!required })), languages: list(LANGUAGES, label => ({ label })),
    });
  }));

  r.post('/websites/:siteId/build', catchAsync(async (req, res) => {
    const site = await siteFor(req), input = body(req, ['about', 'wishes', 'theme', 'language', 'pages', 'contact', 'imageIds', 'logoId']);
    const theme = pick(input.theme, THEMES, 'style'), language = pick(input.language, LANGUAGES, 'language');
    if (!Array.isArray(input.pages) || !input.pages.length) throw new AppError(400, 'Choose at least one page');
    const slugs = Object.keys(PAGES).filter(slug => slug === 'home' || input.pages.includes(slug));
    if (input.pages.some(slug => !Object.hasOwn(PAGES, slug))) throw new AppError(400, 'Choose valid pages');
    const about = optional(input.about, 'description', 1200), wishes = optional(input.wishes, 'wishes', 2000), contact = {};
    for (const [key, max] of [['phone', 40], ['email', 160], ['address', 240]]) contact[key] = optional(input.contact?.[key], key, max);
    const [images, [logo]] = await Promise.all([pictures(req, input.imageIds), pictures(req, input.logoId ? [input.logoId] : [])]);
    assertEntitlement(req.entitlements, 'websitePages', slugs.length);
    if (await NvSitePage.exists({ website_id: site._id })) throw new AppError(409, 'This website already has pages. Ask Kora to change them, or add a page.');
    site.theme = { ...(site.theme || {}), kit: theme, language, about, contact, logo: logo?.url || '', name: site.name };
    const business = await websiteBusiness(req.tenant.org, site);
    const result = await plan(req, { business, slugs, language, request: [about, wishes].filter(Boolean).join('\n'), images });
    await recheck(req);
    const photos = images.map(image => ({ ...image, alt: business.name }));
    await NvWebsite.updateOne({ _id: site._id, org_id: req.tenant.orgId }, { $set: { theme: site.theme, lastEditedBy: req.user._id }, $inc: { __v: 1 } });
    const pages = await savePages(req, site, result, { business, theme, language, images: photos, slugs, request: wishes });
    await logAudit(req, { action: 'Website built with Kora', entityType: 'NvWebsite', entityId: site._id });
    created(res, { pages, usedAI: result.usedAI }, result.usedAI ? 'Your website is ready' : 'Kora\'s writing service is busy, so I prepared a starter website from your business details.');
  }));

  r.post('/websites/:siteId/add-page', catchAsync(async (req, res) => {
    const site = await siteFor(req), input = body(req, ['page', 'title', 'wishes']);
    const wishes = optional(input.wishes, 'wishes', 2000), { theme, language } = designOf(site);
    let slug = input.page, title = '';
    if (slug === undefined) {
      title = text(input.title, 'page name', 60).trim();
      slug = title.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || `page-${Date.now().toString(36)}`;
    } else pick(slug, PAGES, 'page');
    if (await NvSitePage.exists({ website_id: site._id, slug })) throw new AppError(409, 'You already have this page.');
    const business = await websiteBusiness(req.tenant.org, site), slugs = [...(await NvSitePage.find({ website_id: site._id }).select('slug').lean()).map(page => page.slug), slug];
    assertEntitlement(req.entitlements, 'websitePages', slugs.length);
    const result = await plan(req, { business, slugs: [slug], language, request: [title && `Page name: ${title}`, wishes].filter(Boolean).join('\n'), images: [] });
    if (title) result.pages[0].title = title;
    if (title && !result.usedAI) result.pages[0].sections[0].heading = title;
    await recheck(req);
    const [page] = await savePages(req, site, result, { business, theme, language, images: [], slugs, request: wishes });
    created(res, { page, usedAI: result.usedAI }, 'Page added');
  }));

  // A ready section for the editor to insert. Nothing is stored until the page is saved.
  r.post('/websites/:siteId/section', catchAsync(async (req, res) => {
    const site = await siteFor(req), input = body(req, ['type']), type = pick(input.type, SECTIONS, 'section'), { theme, language } = designOf(site);
    const slugs = (await NvSitePage.find({ website_id: site._id }).select('slug').lean()).map(page => page.slug);
    ok(res, { html: sanitizeWebsiteHtml(renderSection({ type }, { business: await websiteBusiness(req.tenant.org, site), language, slugs })), css: kitCss(theme) });
  }));

  r.post('/websites/:siteId/design', catchAsync(async (req, res) => {
    const site = await siteFor(req), input = body(req, ['theme', 'logoId']), theme = pick(input.theme, THEMES, 'style');
    const patch = { ...(site.theme || {}), kit: theme, language: designOf(site).language, name: site.name };
    if (input.logoId !== undefined) patch.logo = input.logoId ? (await pictures(req, [input.logoId]))[0]?.url || '' : '';
    const pages = await NvSitePage.find({ website_id: site._id }).sort({ navOrder: 1, createdAt: 1 }), result = [];
    for (const page of pages) {
      const { kit, extra } = splitKit(page.css), css = joinKit(kitCss(theme), extra);
      if (!kit || css === page.css) { result.push(publicPage(page)); continue; }
      const changed = await NvSitePage.findOneAndUpdate({ _id: page._id, website_id: site._id, __v: page.__v }, pageRevisionUpdate(page, { css }, req.user._id, 'Design changed'), { returnDocument: 'after', runValidators: true });
      if (!changed) throw new AppError(409, 'A page changed while the design was updating. Please try again.');
      result.push(publicPage(changed));
    }
    await NvWebsite.updateOne({ _id: site._id, org_id: req.tenant.orgId }, { $set: { theme: patch, lastEditedBy: req.user._id }, $inc: { __v: 1 } });
    ok(res, { pages: result, design: { theme, language: patch.language, logo: patch.logo || '' } }, 'Design updated');
  }));

  r.post('/websites/:siteId/picture', catchAsync(async (req, res) => {
    await siteFor(req); const input = body(req, ['prompt']), prompt = text(input.prompt, 'picture description', 1000).trim();
    let uploaded, bytes;
    try { bytes = await createImage({ prompt: `Photo for a small business website, no text or logos in the picture. ${prompt}` }); }
    catch (error) { if (error?.statusCode !== 503) throw error; console.error('[WEBSITE AI]', error.message); throw new AppError(503, 'Kora can\'t create pictures right now. Upload your own photo, or try again later.'); }
    try { uploaded = await uploadImage(bytes, { resource_type: 'image', folder: `kora/websites/${req.tenant.orgId}` }); } catch { throw new AppError(503, 'The picture could not be saved. Please try again.'); }
    if (!uploaded?.secure_url) throw new AppError(503, 'The picture could not be saved. Please try again.');
    const asset = await NvAsset.create({ org_id: req.tenant.orgId, name: prompt.slice(0, 80), type: 'image', source: 'generated', prompt, uploadedBy: req.user._id, file: { url: uploaded.secure_url, public_id: uploaded.public_id, mime: 'image/jpeg', sizeBytes: bytes.length, width: uploaded.width, height: uploaded.height } });
    created(res, asset, 'Picture created');
  }));
  return Object.assign(r, { pictures });
}
