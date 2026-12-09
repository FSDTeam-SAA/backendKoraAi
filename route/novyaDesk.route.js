import express from 'express';import catchAsync from '../utils/catchAsync.js';import AppError from '../errors/AppError.js';
import {resolveTenant} from '../utils/novyaTenancy.js';
import {NvDeskShift,NvBusinessTask} from '../model/novyaBusiness.model.js';
import {logAudit} from '../utils/novyaHelpers.js';
import {deskLocation,deskLocationScope,deskLocations} from '../utils/frontDeskScope.js';
import {requireFreshAuth} from '../middleware/freshAuth.js';
const r=express.Router();
r.use(catchAsync(async(req,_res,next)=>{req.tenant=await resolveTenant(req,'desk.operate');if(!req.tenant.owner&&!['front_desk','manager'].includes(req.tenant.membership?.role))throw new AppError(403,'Front Desk membership required');next();}));
r.get('/shifts',catchAsync(async(req,res)=>res.json({success:true,data:await NvDeskShift.find({org_id:req.tenant.orgId,operator_id:req.user._id,...deskLocationScope(req.tenant)}).sort({startedAt:-1}).limit(20)})));
r.get('/handovers',catchAsync(async(req,res)=>res.json({success:true,data:await NvDeskShift.find({org_id:req.tenant.orgId,...deskLocationScope(req.tenant),'handover.state':{$in:['ready','accepted']}}).select('location_id operator_id handover acceptedBy endedAt').populate('operator_id','name').sort({endedAt:-1}).limit(20)})));
r.post('/handovers/:id/accept',requireFreshAuth,catchAsync(async(req,res)=>{
 const active=await NvDeskShift.findOne({org_id:req.tenant.orgId,operator_id:req.user._id,status:'active',lockedAt:null});if(!active)throw new AppError(423,'Start your individual shift before accepting handover');deskLocation(req.tenant,active.location_id);
 const previous=await NvDeskShift.findOneAndUpdate({_id:req.params.id,org_id:req.tenant.orgId,location_id:active.location_id,operator_id:{$ne:req.user._id},'handover.state':'ready'},{$set:{'handover.state':'accepted','handover.acceptedAt':new Date(),acceptedBy:req.user._id}},{returnDocument:'after'});if(!previous)throw new AppError(409,'Ready handover not found at this station');await logAudit(req,{action:'Front Desk handover accepted',category:'access',entityType:'NvDeskShift',entityId:previous._id});res.json({success:true,data:previous});
}));
r.post('/shifts/:id/lock',catchAsync(async(req,res)=>{const shift=await NvDeskShift.findOneAndUpdate({_id:req.params.id,org_id:req.tenant.orgId,operator_id:req.user._id,status:'active'},{$set:{lockedAt:new Date()}},{returnDocument:'after'});if(!shift)throw new AppError(404,'Active shift not found');res.json({success:true,data:shift});}));
r.post('/shifts/:id/unlock',requireFreshAuth,catchAsync(async(req,res)=>{const shift=await NvDeskShift.findOne({_id:req.params.id,org_id:req.tenant.orgId,operator_id:req.user._id,status:'active'});if(!shift)throw new AppError(404,'Your active shift not found');deskLocation(req.tenant,shift.location_id);shift.lockedAt=null;await shift.save();res.json({success:true,data:shift});}));
r.post('/shifts',requireFreshAuth,catchAsync(async(req,res)=>{
 const{location_id,deviceId}=req.body,t=req.tenant;
 if(!deviceId||!deskLocations(t.org).some(l=>String(l._id)===location_id)||(t.locationIds.length&&!t.locationIds.includes(location_id)))throw new AppError(403,'Station location not granted');
 if(typeof deviceId!=='string'||deviceId.length>120)throw new AppError(400,'Valid device identifier required');
 if(await NvDeskShift.exists({org_id:t.orgId,$or:[{deviceId},{operator_id:req.user._id}],status:{$in:['active','prepared','ready']}}))throw new AppError(409,'Close the active station session first');
 const s=await NvDeskShift.create({org_id:t.orgId,location_id,deviceId,operator_id:req.user._id});await logAudit(req,{action:'Front Desk shift started',category:'access',entityType:'NvDeskShift',entityId:s._id});res.status(201).json({success:true,data:s});
}));
r.get('/tasks',catchAsync(async(req,res)=>res.json({success:true,data:await NvBusinessTask.find({org_id:req.tenant.orgId,...deskLocationScope(req.tenant),$or:[{assignee_id:req.user._id},{sharedDesk:true,...(req.tenant.locationIds.length?{location_id:{$in:req.tenant.locationIds}}:{})}]}).limit(100)})));
r.post('/tasks/:id/claim',catchAsync(async(req,res)=>{
 const task=await NvBusinessTask.findOneAndUpdate({_id:req.params.id,org_id:req.tenant.orgId,sharedDesk:true,claimedBy:null,...(req.tenant.locationIds.length?{location_id:{$in:req.tenant.locationIds}}:{})},{$set:{claimedBy:req.user._id,assignee_id:req.user._id},$push:{history:{actor_id:req.user._id,at:new Date(),status:'claimed'}}},{returnDocument: 'after'});if(!task)throw new AppError(409,'Shared task unavailable');res.json({success:true,data:task});
}));
r.post('/shifts/:id/prepare',catchAsync(async(req,res)=>{
 const s=await NvDeskShift.findOne({_id:req.params.id,org_id:req.tenant.orgId,operator_id:req.user._id,status:'active',lockedAt:null});if(!s)throw new AppError(404,'Your unlocked shift not found');
 const tasks=await NvBusinessTask.find({org_id:s.org_id,location_id:s.location_id,sharedDesk:true,status:{$nin:['completed','cancelled']}}).select('_id title status assignee_id dueAt').lean();s.handover={state:'prepared',preparedAt:new Date(),taskIds:tasks.map(t=>t._id),note:String(req.body.note||'').slice(0,1000)};s.status='prepared';await s.save();res.json({success:true,data:{shift:s,tasks}});
}));
r.post('/shifts/:id/close',catchAsync(async(req,res)=>{
 if(req.body.confirm!==true)throw new AppError(400,'Confirm disposition of drafts, payments and open work before closing');
 const s=await NvDeskShift.findOneAndUpdate({_id:req.params.id,org_id:req.tenant.orgId,operator_id:req.user._id,status:'prepared'},{$set:{status:'closed',endedAt:new Date(),'handover.state':'ready','handover.readyAt':new Date()}},{returnDocument: 'after'});if(!s)throw new AppError(409,'Prepare your handover first');
 await NvDeskShift.updateMany({org_id:s.org_id,location_id:s.location_id,acceptedBy:req.user._id,'handover.state':'accepted'},{$set:{'handover.state':'archived','handover.archivedAt':new Date()}});
 await logAudit(req,{action:'Front Desk shift closed',category:'access',entityType:'NvDeskShift',entityId:s._id});res.json({success:true,data:s});
}));
export default r;
