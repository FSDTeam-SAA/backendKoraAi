import express from 'express';import mongoose from 'mongoose';
import catchAsync from '../utils/catchAsync.js';import AppError from '../errors/AppError.js';
import {resolveTenant} from '../utils/novyaTenancy.js';import {requireFreshAuth} from '../middleware/freshAuth.js';
import {NvBusinessRequest,NvBusinessPayment} from '../model/novyaBusiness.model.js';
import {NvBookingAttempt,NvReservationBlock} from '../model/novyaBooking.model.js';
import Appointment from '../model/appointment.model.js';
import Service from '../model/service.model.js';
import {NvAvailabilityRule} from '../model/novyaBooking.model.js';
import {bookingTimes,insideAvailability} from '../utils/novyaBooking.js';
import {assertBusinessOpeningHours} from '../utils/businessOpeningHours.js';
import {NvAutomationRun} from '../model/novyaWorkspace.model.js';
import stripe,{isStripeConfigured} from '../utils/stripe.js';import {logAudit} from '../utils/novyaHelpers.js';
const r=express.Router();
r.get('/',catchAsync(async(req,res)=>{const t=await resolveTenant(req,'requests.read');res.json({success:true,data:await NvBusinessRequest.find({org_id:t.orgId}).limit(100)});}));
r.post('/:id/decision',requireFreshAuth,catchAsync(async(req,res)=>{
 const t=await resolveTenant(req,'requests.approve');if(!['approve','reject'].includes(req.body.decision))throw new AppError(400,'Explicit decision required');
 const q=await NvBusinessRequest.findOne({_id:req.params.id,org_id:t.orgId,status:'pending'});if(!q)throw new AppError(409,'Pending request not found');if(q.expiresAt&&q.expiresAt<=new Date())throw new AppError(409,'Request expired');
 if(req.body.decision==='approve'&&q.requestedBy&&String(q.requestedBy)===String(req.user._id))throw new AppError(403,'Independent approver required');
 const status=req.body.decision==='approve'?'approved':'rejected';const claim=await NvBusinessRequest.updateOne({_id:q._id,status:'pending'},{$set:{status,decision:{by:req.user._id,at:new Date(),reason:req.body.reason}}});if(!claim.modifiedCount)throw new AppError(409,'Request already decided');
 if(status==='rejected')return res.json({success:true,data:{status}});
 try{
  let result;
  if(q.kind==='refund'){
   const p=await NvBusinessPayment.findOne({_id:q.subject_id,org_id:t.orgId,status:'succeeded'});if(!p||p.amount!==q.proposal.amount)throw new AppError(409,'Payment changed since request');
   if(p.provider!=='stripe'||!isStripeConfigured())throw new AppError(503,'Automatic refund provider unavailable; cash refunds require separate audited cash evidence');
   const refund=await stripe.refunds.create({payment_intent:p.providerReference,amount:Math.round(p.amount*100)},{idempotencyKey:`refund-${q._id}`});p.status=refund.status==='succeeded'?'refunded':'refund_pending';await p.save();result={paymentId:p._id,status:p.status,providerReference:refund.id};
  }else if(q.kind==='booking'){
   const a=await NvBookingAttempt.findOne({_id:q.subject_id,org_id:t.orgId,status:'requested',expiresAt:{$gt:new Date()}});if(!a)throw new AppError(409,'Booking request or capacity expired');
   await assertBusinessOpeningHours({ownerId:t.ownerId,locationId:a.location_id,start:new Date(a.startsAt.getTime()-(a.snapshot.bufferBefore||0)*60000),end:new Date(a.endsAt.getTime()+(a.snapshot.bufferAfter||0)*60000),timezone:a.timezone});
   const session=await mongoose.startSession();try{await session.withTransaction(async()=>{
    const count=await NvReservationBlock.countDocuments({attempt_id:a._id,expiresAt:{$gt:new Date()}}).session(session);if(count<a.snapshot.duration)throw new AppError(409,'Capacity no longer held');
    const claimed=await NvBookingAttempt.updateOne({_id:a._id,status:'requested'},{$set:{status:'finalizing'}},{session});if(!claimed.modifiedCount)throw new AppError(409,'Booking already changed');
    const day=new Date(a.startsAt);day.setUTCHours(0,0,0,0);
    const [appointment]=await Appointment.create([{org_id:t.orgId,service_id:a.service_id,serviceSnapshot:a.snapshot,serviceVersion:a.snapshot.version,customer:a.customer_id,employee:a.staff_id,createdBy:req.user._id,appointmentDate:day,startTime:a.startsAt.toISOString().slice(11,16),endTime:a.endsAt.toISOString().slice(11,16),startsAt:a.startsAt,endsAt:a.endsAt,timezone:a.timezone,location:a.location_id,bookingAttempt_id:a._id,status:'upcoming'}],{session});
    await NvReservationBlock.updateMany({attempt_id:a._id},{$unset:{expiresAt:1},$set:{appointment_id:appointment._id}},{session});await NvBookingAttempt.updateOne({_id:a._id},{$set:{status:'succeeded',appointment_id:appointment._id}},{session});result={appointmentId:appointment._id,status:'confirmed'};
   });}finally{await session.endSession();}
  }else if(q.kind==='appointment_change'&&q.proposal.action==='cancel'){
   const a=await Appointment.findOne({_id:q.subject_id,org_id:t.orgId,status:{$in:['upcoming','rescheduled']}});if(!a)throw new AppError(409,'Appointment changed');a.status='cancelled';a.cancelledAt=new Date();a.cancelledBy=req.user._id;a.history.push({action:'cancelled',actor:String(req.user._id),at:new Date()});await a.save();await NvReservationBlock.deleteMany({appointment_id:a._id});result={appointmentId:a._id,status:'cancelled',refund:'separate_finance_process'};
  }else if(q.kind==='appointment_change'&&q.proposal.action==='reschedule'){
   const a=await Appointment.findOne({_id:q.subject_id,org_id:t.orgId,status:{$in:['upcoming','rescheduled']}}),service=a?await Service.findOne({_id:a.service_id,org_id:t.orgId,isActive:true}):null;if(!a||!service)throw new AppError(409,'Appointment or service changed');
   const times=bookingTimes(q.proposal.startsAt,a.serviceSnapshot.duration,service.bufferBefore,service.bufferAfter);
   const rules=await NvAvailabilityRule.find({org_id:t.orgId,staff_id:a.employee,location_id:a.location,active:true}).lean();if(!rules.some(rule=>insideAvailability(rule,times.blocks[0],new Date(times.blocks.at(-1).getTime()+60000))))throw new AppError(409,'New time unavailable');
   await assertBusinessOpeningHours({ownerId:t.ownerId,locationId:a.location,start:times.blocks[0],end:new Date(times.blocks.at(-1).getTime()+60000),timezone:a.timezone});
   const session=await mongoose.startSession();try{await session.withTransaction(async()=>{
    await NvReservationBlock.deleteMany({appointment_id:a._id},{session});await NvReservationBlock.insertMany(times.blocks.map(at=>({org_id:t.orgId,staff_id:a.employee,at,attempt_id:a.bookingAttempt_id,appointment_id:a._id})),{session});
    const before={startsAt:a.startsAt,endsAt:a.endsAt};a.startsAt=times.start;a.endsAt=times.end;const day=new Date(times.start);day.setUTCHours(0,0,0,0);a.appointmentDate=day;a.startTime=times.start.toISOString().slice(11,16);a.endTime=times.end.toISOString().slice(11,16);a.history.push({action:'rescheduled',actor:String(req.user._id),at:new Date(),before,after:{startsAt:a.startsAt,endsAt:a.endsAt}});await a.save({session});result={appointmentId:a._id,status:'confirmed',startsAt:a.startsAt};
   });}finally{await session.endSession();}
  }else if(q.kind==='automation'){
   const run=await NvAutomationRun.findOneAndUpdate({_id:q.subject_id,org_id:t.orgId,status:'approval_pending',approval_id:q._id},{$set:{status:'queued',cursor:q.proposal.next},$push:{stepLogs:{stepId:q.proposal.stepId,status:'approved',at:new Date(),output:{requestId:q._id}}}},{returnDocument: 'after'});if(!run)throw new AppError(409,'Automation approval is stale');result={runId:run._id,status:'queued'};
  }else{result={status:'approved',executionRequired:true,owner:q.kind==='privacy'?'privacy':'owning_domain'};await NvBusinessRequest.updateOne({_id:q._id},{$set:{result}});return res.json({success:true,data:result});}
  await NvBusinessRequest.updateOne({_id:q._id},{$set:{status:'executed',result}});await logAudit(req,{action:'Business request executed',category:'access',entityType:'NvBusinessRequest',entityId:q._id,meta:result});res.json({success:true,data:result});
 }catch(error){await NvBusinessRequest.updateOne({_id:q._id},{$set:{status:'failed',result:{error:error.message}}});throw error;}
}));
export default r;
