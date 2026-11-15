import express from 'express';import mongoose from 'mongoose';import crypto from 'node:crypto';
import AppError from '../errors/AppError.js';import catchAsync from '../utils/catchAsync.js';
import {NvWebsite} from '../model/novyaWorkspace.model.js';import {NvOrganization} from '../model/novyaOrg.model.js';
import Service from '../model/service.model.js';import Customer from '../model/customer.model.js';import Appointment from '../model/appointment.model.js';
import {NvBookingAttempt,NvReservationBlock,NvAvailabilityRule} from '../model/novyaBooking.model.js';
import {NvBusinessPayment,NvBusinessRequest} from '../model/novyaBusiness.model.js';
import {signCustomerToken,readCustomerToken,otpHash,bookingTimes,insideAvailability} from '../utils/novyaBooking.js';
import {effectiveEntitlements,assertEntitlement} from '../utils/novyaEntitlements.js';
import {sendEmail} from '../utils/sendEmail.js';import {authRateLimit} from '../middleware/authRateLimit.js';
import stripe,{isStripeConfigured} from '../utils/stripe.js';
import {emitBusinessEvent} from '../utils/novyaAutomationRuntime.js';
import {assertBusinessOpeningHours} from '../utils/businessOpeningHours.js';
const r=express.Router();r.use(authRateLimit({limit:30}));
async function site(slug){const s=await NvWebsite.findOne({publicSlug:slug,status:'published'});if(!s||!s.config?.bookings?.enabled)throw new AppError(404,'Booking unavailable');const org=await NvOrganization.findOne({_id:s.org_id,status:{$in:['active','trial','onboarding']}});if(!org)throw new AppError(404,'Booking unavailable');const{entitlements}=await effectiveEntitlements(org);assertEntitlement(entitlements,'website');return{s,org};}
async function attempt(req){const token=readCustomerToken(req.headers.authorization?.split(' ')[1],'booking');const a=await NvBookingAttempt.findOne({_id:token.attempt_id,org_id:token.org_id});if(!a)throw new AppError(404,'Booking unavailable');if(a.expiresAt<=new Date()&&!['succeeded','requested'].includes(a.status))throw new AppError(409,'Booking hold expired');return a;}
r.get('/:slug',catchAsync(async(req,res)=>{const{s,org}=await site(req.params.slug);res.json({success:true,data:{name:org.name,locations:org.locations.filter(l=>l.active).map(l=>({id:l._id,name:l.name,city:l.city})),services:await Service.find({org_id:org._id,isActive:true,published:true,archivedAt:null}).select('name description duration price locationIds'),websiteVersion:s.publishedVersion}});}));
r.post('/:slug/holds',catchAsync(async(req,res)=>{
 const{s,org}=await site(req.params.slug),{operationId,service_id,staff_id,location_id,startsAt}=req.body;
 if(typeof operationId!=='string'||operationId.length<20||operationId.length>100)throw new AppError(400,'A random operation ID of 20-100 characters is required');
 const old=await NvBookingAttempt.findOne({org_id:org._id,operationId});if(old)throw new AppError(409,'Booking attempt already exists; resume using its original session');
 const service=await Service.findOne({_id:service_id,org_id:org._id,published:true,isActive:true,archivedAt:null});if(!service||!service.staffIds.some(id=>String(id)===staff_id)||!service.locationIds.includes(location_id))throw new AppError(404,'Service selection unavailable');
 const{start,end,blocks}=bookingTimes(startsAt,service.duration,service.bufferBefore,service.bufferAfter);
 if(start.getTime()<Date.now()+(s.config.bookings.leadTimeHours||0)*3600000||start.getTime()>Date.now()+90*86400000)throw new AppError(409,'Booking time outside allowed horizon');
 const rules=await NvAvailabilityRule.find({org_id:org._id,staff_id,location_id,active:true}).lean();const rule=rules.find(rule=>insideAvailability(rule,blocks[0],new Date(blocks.at(-1).getTime()+60000)));if(!rule)throw new AppError(409,'Time unavailable');
 await assertBusinessOpeningHours({ownerId:org.owner_id,locationId:location_id,start:blocks[0],end:new Date(blocks.at(-1).getTime()+60000),timezone:rule.timezone});
 if(await Appointment.exists({employee:staff_id,status:{$in:['upcoming','started','ongoing','rescheduled']},startsAt:{$lt:end},endsAt:{$gt:start}}))throw new AppError(409,'Time unavailable');
 const id=new mongoose.Types.ObjectId(),token=signCustomerToken({attempt_id:String(id),org_id:String(org._id)},'booking','30m');
 const session=await mongoose.startSession();let a;try{await session.withTransaction(async()=>{
  await NvReservationBlock.deleteMany({org_id:org._id,staff_id,at:{$in:blocks},expiresAt:{$lte:new Date()}},{session});
  [a]=await NvBookingAttempt.create([{_id:id,org_id:org._id,website_id:s._id,operationId,service_id,staff_id,location_id,startsAt:start,endsAt:end,timezone:rule.timezone,expiresAt:new Date(Date.now()+10*60000),snapshot:{name:service.name,price:service.price,depositAmount:service.depositAmount,duration:service.duration,bufferBefore:service.bufferBefore||0,bufferAfter:service.bufferAfter||0,version:service.__v,bookingRequiresApproval:service.bookingRequiresApproval,websiteVersion:s.publishedVersion}}],{session});
  await NvReservationBlock.insertMany(blocks.map(at=>({org_id:org._id,staff_id,at,attempt_id:id,expiresAt:a.expiresAt})),{session});
 });}catch(error){if(error.code===11000)throw new AppError(409,'Time just became unavailable');throw error;}finally{await session.endSession();}res.status(201).json({success:true,data:{attemptId:a._id,token,expiresAt:a.expiresAt,price:a.snapshot.price,status:a.status}});
}));
r.post('/attempt/contact',catchAsync(async(req,res)=>{
 const a=await attempt(req);if(!['held','verification'].includes(a.status))throw new AppError(409,'Booking contact is already verified');
 const {name,email,phone,acceptTerms,marketingConsent=false}=req.body;
 if(!name?.trim()||!/^\S+@\S+\.\S+$/.test(String(email))||acceptTerms!==true)throw new AppError(400,'Name, valid email and terms confirmation required');
 const code=String(crypto.randomInt(100000,1000000));a.contact={name:name.trim().slice(0,150),email:email.toLowerCase().trim(),phone:String(phone||'').slice(0,30)};a.consent={termsAt:new Date(),marketing:marketingConsent===true};a.otp={hash:otpHash(a._id,code),expiresAt:new Date(Date.now()+5*60000),attempts:0};a.status='verification';await a.save();await sendEmail(a.contact.email,'Verify your booking',`Your booking verification code is ${code}. It expires in 5 minutes.`);res.json({success:true,message:'Verification sent'});
}));
r.post('/attempt/verify',catchAsync(async(req,res)=>{
 const a=await attempt(req);if(a.status!=='verification'||a.otp.attempts>=5||a.otp.expiresAt<=new Date())throw new AppError(400,'Verification unavailable');
 if(a.otp.hash!==otpHash(a._id,req.body.code)){await NvBookingAttempt.updateOne({_id:a._id},{$inc:{'otp.attempts':1}});throw new AppError(400,'Invalid verification code');}
 a.status='verified';a.verifiedAt=new Date();a.otp.hash=undefined;await a.save();res.json({success:true,data:{status:a.status}});
}));
r.post('/attempt/payment',catchAsync(async(req,res)=>{
 const a=await attempt(req);if(!['verified','payment'].includes(a.status)||!a.verifiedAt)throw new AppError(409,'Verify contact first');
 if(!a.snapshot.depositAmount)return res.json({success:true,data:{status:'not_required'}});if(!isStripeConfigured())throw new AppError(503,'Payments not configured');
 const intent=await stripe.paymentIntents.create({amount:Math.round(a.snapshot.depositAmount*100),currency:'eur',automatic_payment_methods:{enabled:true},metadata:{attemptId:String(a._id),orgId:String(a.org_id)}},{idempotencyKey:`booking-${a._id}`});
 const p=await NvBusinessPayment.findOneAndUpdate({org_id:a.org_id,operationId:`booking-${a._id}`},{$setOnInsert:{provider:'stripe',providerReference:intent.id,amount:a.snapshot.depositAmount,currency:'EUR',status:'requires_action'}},{upsert:true,returnDocument: 'after'});a.payment_id=p._id;a.status='payment';await a.save();res.json({success:true,data:{clientSecret:intent.client_secret,status:intent.status}});
}));
r.post('/attempt/finalize',catchAsync(async(req,res)=>{
 const a=await attempt(req);if(['succeeded','requested'].includes(a.status))return res.json({success:true,data:{status:a.status,appointmentId:a.appointment_id,requestId:a.request_id}});
 if(!a.verifiedAt||!['verified','payment'].includes(a.status))throw new AppError(409,'Booking not ready');
 const org=await NvOrganization.findById(a.org_id);const{entitlements}=await effectiveEntitlements(org);assertEntitlement(entitlements,'appointments',1);
 if(a.snapshot.depositAmount){const p=await NvBusinessPayment.findById(a.payment_id);if(!p||!isStripeConfigured())throw new AppError(409,'Payment unavailable');const intent=await stripe.paymentIntents.retrieve(p.providerReference);if(intent.status!=='succeeded'||intent.amount_received!==Math.round(a.snapshot.depositAmount*100)||intent.metadata.attemptId!==String(a._id))throw new AppError(409,'Payment not verified');p.status='succeeded';p.verifiedAt=new Date();await p.save();}
 const session=await mongoose.startSession();let result;try{await assertBusinessOpeningHours({ownerId:org.owner_id,locationId:a.location_id,start:new Date(a.startsAt.getTime()-(a.snapshot.bufferBefore||0)*60000),end:new Date(a.endsAt.getTime()+(a.snapshot.bufferAfter||0)*60000),timezone:a.timezone});await session.withTransaction(async()=>{
  const claim=await NvBookingAttempt.updateOne({_id:a._id,status:{$in:['verified','payment']},expiresAt:{$gt:new Date()}},{$set:{status:'finalizing'}},{session});if(!claim.modifiedCount)throw new AppError(409,'Booking state changed; reload result');
  const blocks=await NvReservationBlock.countDocuments({attempt_id:a._id,expiresAt:{$gt:new Date()}}).session(session);if(blocks<a.snapshot.duration)throw new AppError(409,'Booking capacity expired');
  const customer=await Customer.findOneAndUpdate({org_id:a.org_id,owner_id:org.owner_id,email:a.contact.email},{$setOnInsert:{name:a.contact.name,phone:a.contact.phone,marketingConsent:a.consent.marketing}},{upsert:true,returnDocument: 'after',session});
  if(a.snapshot.bookingRequiresApproval){const[q]=await NvBusinessRequest.create([{org_id:a.org_id,title:'Booking approval',kind:'booking',subjectType:'NvBookingAttempt',subject_id:a._id,proposal:{customer_id:customer._id,startsAt:a.startsAt,service_id:a.service_id},expiresAt:a.expiresAt}],{session});a.status='requested';a.request_id=q._id;}
  else{const day=new Date(a.startsAt);day.setUTCHours(0,0,0,0);const[appointment]=await Appointment.create([{org_id:a.org_id,service_id:a.service_id,serviceVersion:a.snapshot.version,serviceSnapshot:a.snapshot,customer:customer._id,employee:a.staff_id,createdBy:org.owner_id,appointmentDate:day,startTime:a.startsAt.toISOString().slice(11,16),endTime:a.endsAt.toISOString().slice(11,16),startsAt:a.startsAt,endsAt:a.endsAt,timezone:a.timezone,location:a.location_id,service:a.snapshot.name,bookingAttempt_id:a._id,status:'upcoming'}],{session});a.status='succeeded';a.appointment_id=appointment._id;await NvReservationBlock.updateMany({attempt_id:a._id},{$unset:{expiresAt:1},$set:{appointment_id:appointment._id}},{session});if(a.payment_id)await NvBusinessPayment.updateOne({_id:a.payment_id},{$set:{customer_id:customer._id,appointment_id:appointment._id}},{session});}
  a.customer_id=customer._id;await a.save({session});if(a.appointment_id)await emitBusinessEvent(a.org_id,`booking-${a._id}`,'appointment.confirmed','Appointment',a.appointment_id,{customer_id:String(customer._id),appointment_id:String(a.appointment_id)},session);result={status:a.status,appointmentId:a.appointment_id,requestId:a.request_id,manageToken:a.appointment_id?signCustomerToken({org_id:String(a.org_id),customer_id:String(customer._id),appointment_id:String(a.appointment_id)},'manage','24h'):undefined};
 });}catch(error){if(a.payment_id)await NvBusinessPayment.updateOne({_id:a.payment_id,status:'succeeded'},{$set:{status:'refund_pending'}});throw error;}finally{await session.endSession();}res.json({success:true,data:result});
}));
r.get('/attempt/status',catchAsync(async(req,res)=>{const a=await attempt(req);res.json({success:true,data:{status:a.status,appointmentId:a.appointment_id,requestId:a.request_id,payment:await NvBusinessPayment.findById(a.payment_id).select('status verifiedAt')}});}));
export default r;
