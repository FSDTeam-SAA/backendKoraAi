import express from 'express';import mongoose from 'mongoose';
import catchAsync from '../utils/catchAsync.js';import AppError from '../errors/AppError.js';
import Service from '../model/service.model.js';import User from '../model/user.model.js';
import {NvOrganization} from '../model/novyaOrg.model.js';import {NvMembership} from '../model/novyaMembership.model.js';
import * as B from '../model/novyaBusiness.model.js';
import {resolveTenant} from '../utils/novyaTenancy.js';import {makeCrud,mountCrud} from '../utils/novyaCrud.js';
import {genCode,logAudit} from '../utils/novyaHelpers.js';
import {effectiveEntitlements,assertEntitlement} from '../utils/novyaEntitlements.js';
import billing from './novyaBusinessBilling.route.js';
import {requireFreshAuth} from '../middleware/freshAuth.js';
import desk from './novyaDesk.route.js';
import finance from './novyaBusinessFinance.route.js';
import requests from './novyaBusinessRequests.route.js';
import calendar from './novyaBusinessCalendar.route.js';
import automation from './novyaBusinessAutomation.route.js';
import mobile from './novyaBusinessMobile.route.js';
import overview from './businessOverview.route.js';
import assistant from './businessAssistant.route.js';
import live from './businessLive.route.js';
import help from './businessHelp.route.js';
import schedule from './businessSchedule.route.js';
import supporter from './businessSupporter.route.js';
import operations from './businessOperations.route.js';
import ownerSettings from './businessOwnerSettings.route.js';
import setup from './businessSetup.route.js';
import team from './businessTeam.route.js';
import websiteBuilder from './businessWebsiteBuilder.route.js';
const r=express.Router();
r.use('/website-builder',websiteBuilder);
r.use('/live',live);
r.use('/help',help);
r.use('/schedule',schedule);
r.use('/supporter',supporter);
r.use('/operations',operations);
r.use('/settings',ownerSettings);
r.use('/setup',setup);
r.use('/team',team);
r.use('/assistant',assistant);
r.use('/overview',overview);
r.use('/desk',desk);
r.use('/finance',finance);
r.use('/requests',requests);
r.use('/calendar',calendar);
r.use('/automations',automation);
r.use('/mobile',mobile);
r.post('/onboarding',catchAsync(async(req,res)=>{
 if(req.user.role!=='business_owner')throw new AppError(403,'Business owner required');
 if(!req.body.name?.trim())throw new AppError(400,'Business name required');
 let org=await NvOrganization.findOne({owner_id:req.user._id});
 if(!org)org=await NvOrganization.create({org_code:genCode('ORG'),name:req.body.name.trim(),owner_id:req.user._id,status:'onboarding',locations:req.body.locations||[]});
 await NvMembership.findOneAndUpdate({org_id:org._id,user_id:req.user._id},{$setOnInsert:{role:'owner',status:'active',permissions:['*']}},{upsert:true});res.json({success:true,data:org});
}));
r.use('/billing',billing);
const tenant=(permission,feature)=>catchAsync(async(req,_res,next)=>{req.tenant=await resolveTenant(req,permission);if(feature){const{entitlements}=await effectiveEntitlements(req.tenant.org);assertEntitlement(entitlements,feature);}next();});
r.get('/context',tenant('business.read'),(req,res)=>res.json({success:true,data:{orgId:req.tenant.orgId,owner:req.tenant.owner,role:req.tenant.membership?.role||'owner',locations:req.tenant.locationIds}}));
r.get('/memberships',tenant('team.read'),catchAsync(async(req,res)=>res.json({success:true,data:await NvMembership.find({org_id:req.tenant.orgId}).select('-permissions')})));
r.post('/memberships',requireFreshAuth,tenant('team.write'),catchAsync(async(req,res)=>{
 if(!req.tenant.owner)throw new AppError(403,'Only the owner can grant organization access');
 const {user_id,role='employee',permissions=[],locationIds=[]}=req.body;
 if(!['manager','employee','front_desk','billing'].includes(role)||!Array.isArray(permissions)||permissions.some(p=>typeof p!=='string'||p==='*'||p.startsWith('platform.')))throw new AppError(400,'Invalid delegated membership');
 if(!await User.exists({_id:user_id,isBlocked:false}))throw new AppError(404,'Active user not found');
 if(locationIds.some(id=>!req.tenant.org.locations.some(l=>String(l._id)===String(id))))throw new AppError(400,'Unknown location');
 const{entitlements}=await effectiveEntitlements(req.tenant.org);const count=await NvMembership.countDocuments({org_id:req.tenant.orgId,status:'active'});if(!await NvMembership.exists({org_id:req.tenant.orgId,user_id,status:'active'}))assertEntitlement(entitlements,'users',count+1);
 const member=await NvMembership.findOneAndUpdate({org_id:req.tenant.orgId,user_id},{$set:{role,permissions,locationIds,status:'active',invitedBy:req.user._id}},{upsert:true,returnDocument: 'after',runValidators:true});await logAudit(req,{action:'Organization access granted',category:'access',entityType:'NvMembership',entityId:member._id});res.json({success:true,data:member});
}));
r.post('/memberships/:id/revoke',requireFreshAuth,tenant('team.write'),catchAsync(async(req,res)=>{if(!req.tenant.owner)throw new AppError(403,'Owner required');const m=await NvMembership.findOneAndUpdate({_id:req.params.id,org_id:req.tenant.orgId,user_id:{$ne:req.user._id}},{$set:{status:'revoked'}},{returnDocument: 'after'});if(!m)throw new AppError(404,'Membership not found');await User.updateOne({_id:m.user_id},{$inc:{tokenVersion:1}});res.json({success:true,data:m});}));
for(const [path,Model,fields,feature]of[
 ['services',Service,['name','description','duration','price','locationIds','staffIds','published','bufferBefore','bufferAfter','depositAmount','bookingRequiresApproval'],'management'],
 ['products',B.NvProduct,['name','sku','variants','price','currency','media_ids','published'],'management'],
 ['groups',B.NvCustomerGroup,['name','description','customer_ids'],'management'],
 ['suppliers',B.NvSupplier,['name','email','phone'],'management'],
 ['purchase-orders',B.NvPurchaseOrder,['supplier_id','location_id','lines'],'management'],
]){
 const crud=makeCrud(Model,{label:path,allowed:fields,scope:req=>({org_id:req.tenant.orgId}),beforeCreate:b=>b,beforeUpdate:(b,d)=>{if(d.archivedAt)throw new AppError(409,'Record archived');return b;}});
 const sub=express.Router();sub.use((req,res,next)=>tenant(req.method==='GET'?'management.read':'management.write',feature)(req,res,next));
 sub.get('/',crud.list);sub.get('/:id',crud.get);
 sub.post('/',catchAsync(async(req,res,next)=>{const allowed=Object.fromEntries(fields.filter(k=>req.body[k]!==undefined).map(k=>[k,req.body[k]]));req.body=allowed;return makeCrud(Model,{label:path,allowed:[...fields,'org_id','owner_id'],beforeCreate:b=>({...b,org_id:req.tenant.orgId,...(Model===Service?{owner_id:req.tenant.ownerId}:{})})}).create(req,res,next);}));
 sub.patch('/:id',crud.update);sub.delete('/:id',catchAsync(async(req,res)=>{const d=await Model.findOne({_id:req.params.id,org_id:req.tenant.orgId});if(!d)throw new AppError(404,'Record not found');if(!Model.schema.path('archivedAt'))throw new AppError(409,'This record must be cancelled through its lifecycle');d.archivedAt=new Date();await d.save();res.json({success:true,data:d});}));r.use(`/${path}`,sub);
}
r.get('/stock',tenant('inventory.read','management'),catchAsync(async(req,res)=>res.json({success:true,data:await B.NvStock.find({org_id:req.tenant.orgId,...(req.tenant.locationIds.length?{location_id:{$in:req.tenant.locationIds}}:{})}).limit(1000)})));
r.post('/stock/movements',tenant('inventory.write','management'),catchAsync(async(req,res)=>{
 const {operationId,product_id,variant='',fromLocation,toLocation,quantity,kind,reason}=req.body,t=req.tenant;
 if(!operationId||!Number.isInteger(quantity)||quantity<1||!reason?.trim()||!['receive','sale','transfer','adjust'].includes(kind))throw new AppError(400,'Valid movement, positive quantity, reason and operation ID required');
 if(['sale','transfer'].includes(kind)&&!fromLocation||['receive','transfer','adjust'].includes(kind)&&!toLocation)throw new AppError(400,'Movement locations required');
 for(const id of[fromLocation,toLocation].filter(Boolean))if(!t.org.locations.some(l=>String(l._id)===id)||(t.locationIds.length&&!t.locationIds.includes(id)))throw new AppError(403,'Location not granted');
 if(!await B.NvProduct.exists({_id:product_id,org_id:t.orgId,archivedAt:null}))throw new AppError(404,'Product not found');
 const previous=await B.NvStockMovement.findOne({org_id:t.orgId,operationId});if(previous)return res.json({success:true,data:previous,replayed:true});
 const session=await mongoose.startSession();let movement;try{await session.withTransaction(async()=>{
  if(fromLocation){const changed=await B.NvStock.updateOne({org_id:t.orgId,location_id:fromLocation,product_id,variant,quantity:{$gte:quantity}},{$inc:{quantity:-quantity}},{session});if(!changed.modifiedCount)throw new AppError(409,'Insufficient stock');}
  if(toLocation)await B.NvStock.updateOne({org_id:t.orgId,location_id:toLocation,product_id,variant},{$inc:{quantity}},{upsert:true,session});
  [movement]=await B.NvStockMovement.create([{org_id:t.orgId,operationId,product_id,variant,fromLocation,toLocation,quantity,kind,reason,actor_id:req.user._id}],{session});
 });}finally{await session.endSession();}res.json({success:true,data:movement});
}));
export {tenant};export default r;
