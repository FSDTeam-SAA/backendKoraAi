import express from 'express';import catchAsync from '../utils/catchAsync.js';
import {resolveTenant} from '../utils/novyaTenancy.js';import {NvBusinessTask,NvBusinessRequest} from '../model/novyaBusiness.model.js';
import Appointment from '../model/appointment.model.js';import {NvTimeState} from '../model/novyaTime.model.js';
const r=express.Router();r.use(catchAsync(async(req,_res,next)=>{req.tenant=await resolveTenant(req,'mobile.use');next();}));
r.get('/home',catchAsync(async(req,res)=>{
 const t=req.tenant,owner=t.owner||t.membership?.role==='manager';
 const appointments=await Appointment.find({org_id:t.orgId,...(!owner?{employee:req.user._id}:{}),...(t.locationIds.length?{location:{$in:t.locationIds}}:{}),startsAt:{$gte:new Date(Date.now()-86400000),$lt:new Date(Date.now()+7*86400000)}}).select('startsAt endsAt service status location').limit(100);
 res.json({success:true,data:{experience:owner?'owner':'employee',tabs:owner?['Overview','Calendar','Inbox','Requests','More']:['Home','Schedule','Inbox','Time','Learn'],koraEntry:'plus',accountEntry:'avatar',appointments,tasks:await NvBusinessTask.find({org_id:t.orgId,assignee_id:req.user._id,status:{$nin:['completed','cancelled']}}).select('title dueAt status').limit(50),time:await NvTimeState.findOne({user_id:req.user._id})}});
}));
r.patch('/tasks/:id',catchAsync(async(req,res)=>{const t=await NvBusinessTask.findOne({_id:req.params.id,org_id:req.tenant.orgId,assignee_id:req.user._id});if(!t)return res.status(404).json({success:false,message:'Own task not found'});if(!['open','in_progress','blocked','deferred','completed','cancelled'].includes(req.body.status))return res.status(400).json({success:false,message:'Invalid task state'});t.status=req.body.status;t.history.push({actor_id:req.user._id,at:new Date(),status:t.status,reason:req.body.reason});await t.save();res.json({success:true,data:t});}));
export default r;
