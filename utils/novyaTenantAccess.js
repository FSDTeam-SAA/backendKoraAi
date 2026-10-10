import AppError from "../errors/AppError.js";
import { NvTenantAccess } from "../model/novyaTenantAccess.model.js";
import { logAudit } from "./novyaHelpers.js";
export const tenantAccessScopes=["live.read","live.intervene","customer.read","customer.write"];
export function validateAccessRequest({purpose,scope,durationMinutes}){
  if(typeof purpose!=="string"||purpose.trim().length<10||purpose.length>1000)throw new AppError(400,"Describe an access purpose between 10 and 1000 characters");
  if(!tenantAccessScopes.includes(scope))throw new AppError(400,"Invalid tenant access scope");
  if(!Number.isInteger(durationMinutes)||durationMinutes<5||durationMinutes>240)throw new AppError(400,"Access duration must be between 5 and 240 minutes");
}
export const scopeAllows=(grantScope,scope)=>grantScope===scope||(scope==="live.read"&&grantScope==="live.intervene")||(scope==="customer.read"&&grantScope==="customer.write");
export const isActiveTenantAccess=(grant,{actorId,orgId,scope,now=new Date()})=>!!grant&&grant.status==="active"&&String(grant.actor_id)===String(actorId)&&String(grant.org_id)===String(orgId)&&new Date(grant.expiresAt)>now&&scopeAllows(grant.scope,scope);
export async function findTenantAccess(user,orgId,scope){
  if(!orgId)return null;
  const scopes=tenantAccessScopes.filter(candidate=>scopeAllows(candidate,scope));
  return NvTenantAccess.findOne({org_id:orgId,actor_id:user._id,status:"active",scope:{$in:scopes},expiresAt:{$gt:new Date()}}).sort({expiresAt:-1}).lean();
}
export async function requireTenantAccess(req,orgId,scope){
  const grant=await findTenantAccess(req.user,orgId,scope);
  if(!grant)throw new AppError(403,"A purpose-bound, unexpired tenant access grant is required");
  await logAudit(req,{action:"Tenant access used",category:"access",entityType:"NvTenantAccess",entityId:grant._id,meta:{orgId,scope,purpose:grant.purpose}});
  return grant;
}
