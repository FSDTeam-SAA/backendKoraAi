import express from 'express';
import catchAsync from '../utils/catchAsync.js';
import AppError from '../errors/AppError.js';
import { NvWebsite, NvWebsiteRelease } from '../model/novyaWorkspace.model.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { effectiveEntitlements, assertEntitlement } from '../utils/novyaEntitlements.js';
import { renderWebsitePage } from '../utils/websiteRendering.js';
const r = express.Router();
const serve = catchAsync(async (req, res) => {
  const site = await NvWebsite.findOne({ publicSlug: req.params.slug, status: 'published' }).lean();
  if (!site) throw new AppError(404, 'Website unavailable');
  const org = await NvOrganization.findOne({ _id: site.org_id, status: { $nin: ['suspended', 'churned'] } });
  if (!org) throw new AppError(404, 'Website unavailable');
  const { entitlements } = await effectiveEntitlements(org); assertEntitlement(entitlements, 'website');
  const release = await NvWebsiteRelease.findOne({ website_id: site._id, version: site.publishedVersion }).lean()
    || site.versions.find(version => version.version === site.publishedVersion);
  const page = req.params.page ? release?.snapshot?.find(page => page.slug === req.params.page)
    : release?.snapshot?.find(page => page.slug === 'home') || release?.snapshot?.[0];
  if (!page) throw new AppError(404, 'Published page unavailable');
  if (!req.params.page) return res.redirect(302, `${req.baseUrl}/${site.publicSlug}/${page.slug}`);
  res.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src https: data:; style-src 'unsafe-inline'; font-src https:; form-action 'none'; frame-ancestors 'self'; base-uri 'none'; object-src 'none'");
  res.set('Referrer-Policy', 'no-referrer');
  res.set('X-Content-Type-Options', 'nosniff'); res.set('Cache-Control', 'no-store');
  res.type('html').send(renderWebsitePage(page, release));
});
r.get('/:slug/:page', serve); r.get('/:slug', serve);
export default r;
