import express from 'express';import catchAsync from '../utils/catchAsync.js';import AppError from '../errors/AppError.js';
import {resolveTenant} from '../utils/novyaTenancy.js';
import {NvDeskShift,NvBusinessTask} from '../model/novyaBusiness.model.js';
import {logAudit} from '../utils/novyaHelpers.js';
const r=express.Router();
r.use(catchAsync(async(req,_res,next)=>{req.tenant=await resolveTenant(req,'desk.operate');next();}));
r.post('/shifts',catchAsync(async(req,res)=>{
 const{location_id,deviceId}=req.body,t=req.tenant;
 if(!deviceId||!t.org.locations.some(l=>String(l._id)===location_id)||(t.locationIds.length&&!t.locationIds.includes(location_id)))throw new AppError(403,'Station location not granted');
 if(await NvDeskShift.exists({org_id:t.orgId,deviceId,status:{$in:['active','prepared','ready']}}))throw new AppError(409,'Lock or close the active station session first');
 const s=await NvDeskShift.create({org_id:t.orgId,location_id,deviceId,operator_id:req.user._id});await logAudit(req,{action:'Front Desk shift started',category:'access',entityType:'NvDeskShift',entityId:s._id});res.status(201).json({success:true,data:s});
}));
r.get('/tasks',catchAsync(async(req,res)=>res.json({success:true,data:await NvBusinessTask.find({org_id:req.tenant.orgId,$or:[{assignee_id:req.user._id},{sharedDesk:true,...(req.tenant.locationIds.length?{location_id:{$in:req.tenant.locationIds}}:{})}]}).limit(100)})));
r.post('/tasks/:id/claim',catchAsync(async(req,res)=>{
 const task=await NvBusinessTask.findOneAndUpdate({_id:req.params.id,org_id:req.tenant.orgId,sharedDesk:true,claimedBy:null,...(req.tenant.locationIds.length?{location_id:{$in:req.tenant.locationIds}}:{})},{$set:{claimedBy:req.user._id,assignee_id:req.user._id},$push:{history:{actor_id:req.user._id,at:new Date(),status:'claimed'}}},{returnDocument: 'after'});if(!task)throw new AppError(409,'Shared task unavailable');res.json({success:true,data:task});
}));
r.post('/shifts/:id/prepare',catchAsync(async(req,res)=>{
 const s=await NvDeskShift.findOne({_id:req.params.id,org_id:req.tenant.orgId,operator_id:req.user._id,status:'active'});if(!s)throw new AppError(404,'Your shift not found');
 const tasks=await NvBusinessTask.find({org_id:s.org_id,location_id:s.location_id,sharedDesk:true,status:{$nin:['completed','cancelled']}}).select('_id title status assignee_id dueAt').lean();s.handover={preparedAt:new Date(),taskIds:tasks.map(t=>t._id),note:String(req.body.note||'').slice(0,1000)};s.status='prepared';await s.save();res.json({success:true,data:{shift:s,tasks}});
}));
r.post('/shifts/:id/close',catchAsync(async(req,res)=>{
 if(req.body.confirm!==true)throw new AppError(400,'Confirm disposition of drafts, payments and open work before closing');
 const s=await NvDeskShift.findOneAndUpdate({_id:req.params.id,org_id:req.tenant.orgId,operator_id:req.user._id,status:'prepared'},{$set:{status:'closed',endedAt:new Date()}},{returnDocument: 'after'});if(!s)throw new AppError(409,'Prepare your handover first');await logAudit(req,{action:'Front Desk shift closed',category:'access',entityType:'NvDeskShift',entityId:s._id});res.json({success:true,data:s});
}));
export default r;
