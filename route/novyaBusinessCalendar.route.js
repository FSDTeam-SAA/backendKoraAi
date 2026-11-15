import express from 'express';
import catchAsync from '../utils/catchAsync.js';import AppError from '../errors/AppError.js';
import {resolveTenant} from '../utils/novyaTenancy.js';import {NvAvailabilityRule} from '../model/novyaBooking.model.js';
import {NvMembership} from '../model/novyaMembership.model.js';import Appointment from '../model/appointment.model.js';
import {logAudit} from '../utils/novyaHelpers.js';
const r=express.Router();
r.get('/',catchAsync(async(req,res)=>{const t=await resolveTenant(req,'calendar.read');const from=new Date(req.query.from||Date.now()),to=new Date(req.query.to||Date.now()+31*86400000);if(!Number.isFinite(from.getTime())||!Number.isFinite(to.getTime())||to<=from||to-from>366*86400000)throw new AppError(400,'Valid range required');res.json({success:true,data:await Appointment.find({org_id:t.orgId,startsAt:{$gte:from,$lt:to},...(t.locationIds.length?{location:{$in:t.locationIds}}:{})}).select('-internalNotes -aiSummary').limit(1000)});}));
r.post('/availability',catchAsync(async(req,res)=>{
 const t=await resolveTenant(req,'calendar.configure');const {staff_id,location_id,weekday,startMinute,endMinute,timezone,validFrom,validTo}=req.body;
 if(!t.org.locations.some(l=>String(l._id)===location_id)||t.locationIds.length&&!t.locationIds.includes(location_id)||!await NvMembership.exists({org_id:t.orgId,user_id:staff_id,status:'active'}))throw new AppError(403,'Staff and location must belong to organization');
 if(!Number.isInteger(weekday)||weekday<0||weekday>6||!Number.isInteger(startMinute)||!Number.isInteger(endMinute)||startMinute<0||endMinute>1440||endMinute<=startMinute)throw new AppError(400,'Valid weekday and working interval required');try{new Intl.DateTimeFormat('en',{timeZone:timezone});}catch{throw new AppError(400,'Valid timezone required');}
 const rule=await NvAvailabilityRule.create({org_id:t.orgId,staff_id,location_id,weekday,startMinute,endMinute,timezone,validFrom,validTo});await logAudit(req,{action:'Availability configured',entityType:'NvAvailabilityRule',entityId:rule._id});res.json({success:true,data:rule});
}));
r.post('/:id/state',catchAsync(async(req,res)=>{const t=await resolveTenant(req,'calendar.write'),a=await Appointment.findOne({_id:req.params.id,org_id:t.orgId,...(t.locationIds.length?{location:{$in:t.locationIds}}:{})});if(!a)throw new AppError(404,'Appointment not found');const transitions={upcoming:['started','cancelled','no_show'],rescheduled:['started','cancelled','no_show'],started:['ongoing','cancelled'],ongoing:['completed']};if(!transitions[a.status]?.includes(req.body.status))throw new AppError(409,'Invalid appointment transition');a.history.push({action:req.body.status,actor:String(req.user._id),at:new Date(),before:{status:a.status}});a.status=req.body.status;await a.save();await logAudit(req,{action:'Appointment state changed',entityType:'Appointment',entityId:a._id});res.json({success:true,data:a});}));
export default r;
