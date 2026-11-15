import express from 'express';import crypto from 'node:crypto';import mongoose from 'mongoose';
import catchAsync from '../utils/catchAsync.js';import AppError from '../errors/AppError.js';
import {NvWebsite,NvOfficeDoc,NvSiteOrder} from '../model/novyaWorkspace.model.js';
import {NvOrganization,NvCustomerDoc} from '../model/novyaOrg.model.js';
import Customer from '../model/customer.model.js';import Appointment from '../model/appointment.model.js';
import {NvPortalChallenge,NvReservationBlock} from '../model/novyaBooking.model.js';
import {NvBusinessInvoice,NvBusinessPayment,NvBusinessRequest} from '../model/novyaBusiness.model.js';
import {signCustomerToken,readCustomerToken,otpHash} from '../utils/novyaBooking.js';
import {sendEmail} from '../utils/sendEmail.js';import {authRateLimit} from '../middleware/authRateLimit.js';
import stripe,{isStripeConfigured} from '../utils/stripe.js';
const r=express.Router();r.use(authRateLimit({limit:20}));
r.post('/access',catchAsync(async(req,res)=>{
 if(req.body.portalConsent!==true)throw new AppError(400,'Explicit portal access consent required');
 const site=await NvWebsite.findOne({publicSlug:req.body.siteSlug,status:'published'}).select('org_id');
 const email=String(req.body.email||'').toLowerCase().trim();
 const c=site?await Customer.findOne({org_id:site.org_id,email,status:'active'}):null;
 let challengeId=new mongoose.Types.ObjectId();
 if(c){const code=String(crypto.randomInt(100000,1000000));await NvPortalChallenge.create({_id:challengeId,org_id:c.org_id,customer_id:c._id,hash:otpHash(challengeId,code),expiresAt:new Date(Date.now()+5*60000)});await sendEmail(c.email,'Customer portal verification',`Your verification code is ${code}. It expires in 5 minutes.`);}
 res.json({success:true,message:'If access is available, verification has been sent',data:{challengeId}});
}));
r.post('/verify',catchAsync(async(req,res)=>{
 if(!mongoose.isValidObjectId(req.body.challengeId))throw new AppError(401,'Verification unavailable');
 const c=await NvPortalChallenge.findOne({_id:req.body.challengeId,usedAt:null,expiresAt:{$gt:new Date()},attempts:{$lt:5}});
 if(!c)throw new AppError(401,'Verification unavailable');
 if(c.hash!==otpHash(c._id,req.body.code)){await NvPortalChallenge.updateOne({_id:c._id},{$inc:{attempts:1}});throw new AppError(401,'Verification unavailable');}
 const used=await NvPortalChallenge.updateOne({_id:c._id,usedAt:null},{$set:{usedAt:new Date()}});if(!used.modifiedCount)throw new AppError(401,'Verification unavailable');
 res.json({success:true,data:{token:signCustomerToken({org_id:String(c.org_id),customer_id:String(c.customer_id)},'portal','30m')}});
}));
r.use(catchAsync(async(req,_res,next)=>{
 req.portal=readCustomerToken(req.headers.authorization?.split(' ')[1],'portal');
 req.customer=await Customer.findOne({_id:req.portal.customer_id,org_id:req.portal.org_id,status:'active'});
 if(!req.customer||!await NvOrganization.exists({_id:req.portal.org_id,status:{$nin:['suspended','churned']}}))throw new AppError(401,'Customer session unavailable');next();
}));
const own=req=>({org_id:req.customer.org_id,customer_id:req.customer._id});
r.get('/home',catchAsync(async(req,res)=>res.json({success:true,data:{name:req.customer.name,appointments:await Appointment.find({org_id:req.customer.org_id,customer:req.customer._id,startsAt:{$gte:new Date()}}).select('startsAt endsAt service location status timezone').limit(20),invoices:await NvBusinessInvoice.find({...own(req),status:{$in:['open','overdue']}}).select('invoiceNo total currency status dueAt').limit(20)}})));
r.get('/appointments',catchAsync(async(req,res)=>res.json({success:true,data:await Appointment.find({org_id:req.customer.org_id,customer:req.customer._id}).select('startsAt endsAt service status location timezone serviceSnapshot').sort({startsAt:-1}).limit(100)})));
r.post('/appointments/:id/change-request',catchAsync(async(req,res)=>{
 const a=await Appointment.findOne({_id:req.params.id,org_id:req.customer.org_id,customer:req.customer._id,status:{$in:['upcoming','rescheduled']}});if(!a)throw new AppError(404,'Appointment unavailable');
 if(!['reschedule','cancel'].includes(req.body.action)||typeof req.body.reason!=='string')throw new AppError(400,'Action and reason required');
 const q=await NvBusinessRequest.create({...own(req),title:'Customer appointment change',kind:'appointment_change',subjectType:'Appointment',subject_id:a._id,proposal:{action:req.body.action,reason:req.body.reason,startsAt:req.body.startsAt,customer_id:req.customer._id},expiresAt:new Date(Date.now()+48*3600000)});res.json({success:true,data:{status:'request_received',requestId:q._id}});
}));
r.get('/invoices',catchAsync(async(req,res)=>res.json({success:true,data:await NvBusinessInvoice.find(own(req)).select('invoiceNo total tax lines currency status issuedAt dueAt').limit(100)})));
r.get('/payments',catchAsync(async(req,res)=>res.json({success:true,data:await NvBusinessPayment.find(own(req)).select('amount currency status verifiedAt invoice_id appointment_id').limit(100)})));
r.post('/invoices/:id/pay',catchAsync(async(req,res)=>{
 const invoice=await NvBusinessInvoice.findOne({_id:req.params.id,...own(req),status:{$in:['open','overdue','issued']}});if(!invoice)throw new AppError(404,'Invoice unavailable');if(!isStripeConfigured())throw new AppError(503,'Payment provider unavailable');
 const p=await stripe.paymentIntents.create({amount:Math.round(invoice.total*100),currency:invoice.currency.toLowerCase(),automatic_payment_methods:{enabled:true},metadata:{invoiceId:String(invoice._id),orgId:String(invoice.org_id),customerId:String(invoice.customer_id)}},{idempotencyKey:`invoice-${invoice._id}`});
 await NvBusinessPayment.findOneAndUpdate({...own(req),operationId:`invoice-${invoice._id}`},{$setOnInsert:{invoice_id:invoice._id,amount:invoice.total,currency:invoice.currency,provider:'stripe',providerReference:p.id}},{upsert:true});res.json({success:true,data:{clientSecret:p.client_secret,status:p.status}});
}));
r.get('/documents',catchAsync(async(req,res)=>res.json({success:true,data:await NvCustomerDoc.find({customer_id:req.customer._id}).select('name type status signedAt expiresAt').limit(100)})));
r.get('/profile', (req,res)=>res.json({success:true,data:{name:req.customer.name,email:req.customer.email,phone:req.customer.phone,marketingConsent:req.customer.marketingConsent,preferences:req.customer.preferences}}));
r.patch('/profile',catchAsync(async(req,res)=>{const allowed=['phone','preferences','marketingConsent'];for(const k of allowed)if(req.body[k]!==undefined)req.customer.set(k,req.body[k]);await req.customer.save();res.json({success:true,message:'Profile updated'});}));
r.post('/privacy',catchAsync(async(req,res)=>{if(!['export','erasure','rectification','restriction'].includes(req.body.kind))throw new AppError(400,'Invalid data request');const q=await NvBusinessRequest.create({org_id:req.customer.org_id,title:'Customer privacy request',kind:'privacy',subjectType:'Customer',subject_id:req.customer._id,proposal:{kind:req.body.kind,customer_id:req.customer._id},expiresAt:new Date(Date.now()+30*86400000)});res.json({success:true,data:{status:'request_received',requestId:q._id}});}));
export default r;
