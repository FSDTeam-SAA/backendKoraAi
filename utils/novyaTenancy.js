import AppError from '../errors/AppError.js';
import {NvOrganization} from '../model/novyaOrg.model.js';
import {NvMembership} from '../model/novyaMembership.model.js';
import {assertId} from './novyaHelpers.js';
import {assertPermission} from './novyaPermissions.js';
import {requireTenantAccess} from './novyaTenantAccess.js';
export const hasCapability=(permissions=[],key)=>permissions.includes('*')||permissions.includes(key)||permissions.includes(`${key.split('.')[0]}.*`);
export async function resolveTenant(req,permission='business.read'){
 const id=req.params?.orgId||req.headers?.['x-organization-id']||req.body?.org_id;
 // With a known org id the membership lookup does not depend on the org row: fetch both in one round trip.
 const memberOf=orgId=>NvMembership.findOne({org_id:orgId,user_id:req.user._id,status:'active'}).lean();
 const [org,prefetched]=id?(assertId(id,'organization'),await Promise.all([NvOrganization.findById(id),memberOf(id)])):[await NvOrganization.findOne({owner_id:req.user._id}),undefined];
 if(!org)throw new AppError(404,'Organization not found');
 if(['suspended','churned'].includes(org.status)&&!['billing.read','billing.write','data.export'].includes(permission))throw new AppError(403,'Organization operations are restricted');
 const owner=String(org.owner_id)===String(req.user._id);
 let membership;
 if(!owner){
  membership=id?prefetched:await memberOf(org._id);
  if(!membership||(membership.expiresAt&&membership.expiresAt<=new Date())){
   if(req.user.role!=='admin')throw new AppError(403,'Active organization membership required');
   await assertPermission(req.user,permission.endsWith('.read')?'management.read':'management.write');
   await requireTenantAccess(req,org._id,permission.endsWith('.read')?'customer.read':'customer.write');
  }else if(!hasCapability(membership.permissions,permission))throw new AppError(403,'Organization capability not granted');
 }
 return {org,membership,owner,orgId:org._id,ownerId:org.owner_id,locationIds:owner?[]:membership?.locationIds||[]};
}
export async function customerScope(req,write=false){
 if(req.user.role==='business_owner'&&!req.headers?.['x-organization-id'])return {owner_id:req.user._id};
 const tenant=await resolveTenant(req,write?'customers.write':'customers.read');
 // Front Desk sees a reduced, location-scoped customer projection without the finance ledger; it must not bypass it here.
 if(tenant.membership?.role==='front_desk')throw new AppError(403,'Front Desk works with customers through the Front Desk dashboard');
 return {owner_id:tenant.ownerId,org_id:tenant.orgId};
}
