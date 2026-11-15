import mongoose from 'mongoose';
import AppError from '../errors/AppError.js';
import { NvOrganization } from '../model/novyaOrg.model.js';
import { NvWebsite, NvSitePage } from '../model/novyaWorkspace.model.js';
import { assertEntitlement } from './novyaEntitlements.js';

export async function createWebsiteDraft(req, values) {
  return mongoose.connection.transaction(async session => {
    await NvOrganization.updateOne({ _id: req.tenant.orgId }, { $inc: { __v: 1 } }, { session });
    assertEntitlement(req.entitlements, 'websites', await NvWebsite.countDocuments({ org_id: req.tenant.orgId }).session(session) + 1);
    const [site] = await NvWebsite.create([{ ...values, org_id: req.tenant.orgId, lastEditedBy: req.user._id }], { session });
    return site;
  });
}
export async function createPageDraft(req, websiteId, values) {
  return mongoose.connection.transaction(async session => {
    // The organization write serializes concurrent count+create operations.
    await NvOrganization.updateOne({ _id: req.tenant.orgId }, { $inc: { __v: 1 } }, { session });
    const site = await NvWebsite.findOneAndUpdate({ _id: websiteId, org_id: req.tenant.orgId }, { $inc: { __v: 1 } }, { returnDocument: 'after', session });
    if (!site) throw new AppError(404, 'Website not found');
    assertEntitlement(req.entitlements, 'websitePages', await NvSitePage.countDocuments({ website_id: websiteId }).session(session) + 1);
    const [page] = await NvSitePage.create([{ ...values, website_id: websiteId }], { session });
    return page;
  });
}
