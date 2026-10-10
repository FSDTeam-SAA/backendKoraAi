import express from "express";
import AppError from "../errors/AppError.js";
import catchAsync from "../utils/catchAsync.js";
import { assertId,ok,created,logAudit } from "../utils/novyaHelpers.js";
import { assertPermission } from "../utils/novyaPermissions.js";
import { validateAccessRequest } from "../utils/novyaTenantAccess.js";
import { createApproval } from "../utils/novyaApprovals.js";
import { NvTenantAccess } from "../model/novyaTenantAccess.model.js";
import { NvOrganization } from "../model/novyaOrg.model.js";
import { NvApproval } from "../model/novyaOps.model.js";
const router=express.Router();
router.get("/",catchAsync(async(req,res)=>{
  assertId(req.query.org_id,"org_id");
  const rows=await NvTenantAccess.find({org_id:req.query.org_id,actor_id:req.user._id}).sort({createdAt:-1}).limit(20).lean();
  ok(res,rows.map(grant=>({...grant,effectiveStatus:grant.status==="active"&&grant.expiresAt<=new Date()?"expired":grant.status})),"Your tenant access requests");
}));
router.post("/",catchAsync(async(req,res)=>{
  const {org_id,purpose,scope="live.read",durationMinutes=30}=req.body;
  assertId(org_id,"org_id");validateAccessRequest({purpose,scope,durationMinutes});
  await assertPermission(req.user,scope.startsWith("live.")?(scope==="live.intervene"?"live.write":"live.read"):"management.read");
  if(scope==="customer.write")await assertPermission(req.user,"management.write");
  const org=await NvOrganization.findById(org_id).select("name");if(!org)throw new AppError(404,"Organization not found");
  const pending=await NvTenantAccess.findOne({org_id,actor_id:req.user._id,scope,status:"pending"});if(pending)return ok(res,pending,"An access request is already pending");
  const grant=await NvTenantAccess.create({org_id,actor_id:req.user._id,purpose:purpose.trim(),scope,durationMinutes});
  let approval;
  try { approval=await createApproval({type:"access_request",title:`Tenant access: ${org.name}`,description:purpose.trim(),entityType:"NvTenantAccess",entity_id:grant._id,entityName:org.name,org_id,user:req.user,executor:{kind:"grant_tenant_access",params:{grant_id:grant._id}},risk:{level:"high",notes:[`${scope} · ${durationMinutes} minutes · Real actor ${req.user._id}`]}});
  } catch(error){await NvTenantAccess.updateOne({_id:grant._id,status:"pending"},{$set:{status:"rejected"}});throw error;}
  grant.approval_id=approval._id;await grant.save();
  await logAudit(req,{action:"Tenant access requested",category:"access",entityType:"NvTenantAccess",entityId:grant._id,entityName:org.name,meta:{scope,durationMinutes,purpose:grant.purpose}});
  created(res,grant,"Tenant access awaiting independent approval");
}));
router.post("/:id/revoke",catchAsync(async(req,res)=>{
  assertId(req.params.id);const grant=await NvTenantAccess.findById(req.params.id);if(!grant)throw new AppError(404,"Access grant not found");
  if(String(grant.actor_id)!==String(req.user._id))await assertPermission(req.user,"management.administer");
  if(grant.status==="pending"&&grant.approval_id)await NvApproval.updateOne({_id:grant.approval_id,status:"pending"},{$set:{status:"cancelled"}});
  grant.status="revoked";grant.revokedAt=new Date();grant.revokedBy=req.user._id;await grant.save();
  await logAudit(req,{action:"Tenant access revoked",category:"access",entityType:"NvTenantAccess",entityId:grant._id,meta:{orgId:grant.org_id}});ok(res,grant,"Access revoked");
}));
export default router;
