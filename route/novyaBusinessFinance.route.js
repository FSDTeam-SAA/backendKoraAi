import express from 'express';import mongoose from 'mongoose';
import { deskOwned } from '../utils/frontDeskScope.js';
import catchAsync from '../utils/catchAsync.js';import AppError from '../errors/AppError.js';
import Customer from '../model/customer.model.js';import Service from '../model/service.model.js';
import {NvBusinessInvoice,NvBusinessPayment,NvBusinessRequest,NvProduct,NvDeskShift} from '../model/novyaBusiness.model.js';
import {resolveTenant} from '../utils/novyaTenancy.js';import {requireFreshAuth} from '../middleware/freshAuth.js';
import {effectiveEntitlements,assertEntitlement} from '../utils/novyaEntitlements.js';
import {genCode,logAudit} from '../utils/novyaHelpers.js';
import stripe,{isStripeConfigured} from '../utils/stripe.js';
import {deskLocation,deskLocationScope} from '../utils/frontDeskScope.js';
const r=express.Router();
r.use(catchAsync(async(req,_res,next)=>{
 req.tenant=await resolveTenant(req,req.method==='GET'?'finances.read':'finances.write');
 if(req.tenant.membership?.role==='front_desk'){
  if(!/^\/invoices(?:\/[a-f\d]{24}\/(?:issue|cash))?\/?$/i.test(req.path))throw new AppError(403,'This Finance action is outside Front Desk scope');
  const shift=await NvDeskShift.findOne({org_id:req.tenant.orgId,operator_id:req.user._id,status:'active'});
  if(shift?.lockedAt||req.method!=='GET'&&!shift)throw new AppError(423,'Start or unlock your shift first');
  if(shift){deskLocation(req.tenant,shift.location_id);req.tenant.locationIds=[shift.location_id];}
 }
 const{entitlements}=await effectiveEntitlements(req.tenant.org);assertEntitlement(entitlements,'finances');next();
}));
r.get('/invoices',catchAsync(async(req,res)=>res.json({success:true,data:await NvBusinessInvoice.find({org_id:req.tenant.orgId,...deskLocationScope(req.tenant)}).limit(100)})));
r.post('/invoices',catchAsync(async(req,res)=>{
 const {customer_id,lines,currency='EUR',taxRate=0,dueAt}=req.body;
 const desk=req.tenant.membership?.role==='front_desk';
 const location_id=req.body.location_id?deskLocation(req.tenant,req.body.location_id):undefined;
 if(desk&&(!location_id||taxRate!==0))throw new AppError(403,'Front Desk invoices require a granted location and cannot override tax policy');
 if(!await Customer.exists({_id:customer_id,org_id:req.tenant.orgId,...deskLocationScope(req.tenant,'location')})||!Array.isArray(lines)||!lines.length||lines.length>100||!Number.isFinite(taxRate)||taxRate<0||taxRate>100)throw new AppError(400,'Customer, lines and valid tax rate required');
 const normalized=[];
 for(const line of lines){if(!Number.isFinite(line.quantity)||line.quantity<=0)throw new AppError(400,'Positive line quantity required');let source;if(line.service_id)source=await Service.findOne({_id:line.service_id,...deskOwned(req.tenant),archivedAt:null});else if(line.product_id)source=await NvProduct.findOne({_id:line.product_id,org_id:req.tenant.orgId,archivedAt:null});if((line.service_id||line.product_id)&&!source)throw new AppError(404,'Catalog item not found');if(desk&&source?.locationIds?.length&&!source.locationIds.includes(location_id))throw new AppError(403,'Catalog item not available at this station');const price=source?source.price:line.unitPrice;if(!Number.isFinite(price)||price<0||!source&&!req.tenant.owner)throw new AppError(400,'Owner approval needed for custom invoice prices');normalized.push({description:source?.name||line.description,quantity:line.quantity,unitPrice:price,service_id:line.service_id,product_id:line.product_id,sourceVersion:source?.__v});}
 const subtotal=normalized.reduce((n,l)=>n+l.quantity*l.unitPrice,0),tax=Math.round(subtotal*taxRate)/100,total=Math.round((subtotal+tax)*100)/100;
 const i=await NvBusinessInvoice.create({org_id:req.tenant.orgId,location_id,customer_id,invoiceNo:genCode('INV'),currency,lines:normalized,total,tax,dueAt,createdBy:req.user._id});await logAudit(req,{action:'Operational invoice drafted',category:'finance',entityType:'NvBusinessInvoice',entityId:i._id});res.status(201).json({success:true,data:i});
}));
r.post('/invoices/:id/issue',requireFreshAuth,catchAsync(async(req,res)=>{if(req.body.confirm!==true)throw new AppError(400,'Confirm invoice preview');const i=await NvBusinessInvoice.findOneAndUpdate({_id:req.params.id,org_id:req.tenant.orgId,...deskLocationScope(req.tenant),status:'draft'},{$set:{status:'open',issuedAt:new Date()}},{returnDocument: 'after'});if(!i)throw new AppError(409,'Invoice not a draft');await logAudit(req,{action:'Operational invoice issued',category:'finance',entityType:'NvBusinessInvoice',entityId:i._id});res.json({success:true,data:i});}));
r.post('/invoices/:id/cash',requireFreshAuth,catchAsync(async(req,res)=>{
 if(req.body.operationId){const prior=await NvBusinessPayment.findOne({org_id:req.tenant.orgId,operationId:req.body.operationId});if(prior){
  if(prior.provider!=='cash'||String(prior.invoice_id)!==req.params.id||prior.amount!==req.body.amount||prior.cashEvidence?.receiptNo!==req.body.receiptNo||req.body.confirm!==true)throw new AppError(409,'Operation ID already used with different payment evidence');
  const invoice=await NvBusinessInvoice.exists({_id:prior.invoice_id,org_id:req.tenant.orgId,...deskLocationScope(req.tenant)});if(!invoice)throw new AppError(404,'Invoice not found');return res.json({success:true,data:prior,replayed:true});
 }}

 const i=await NvBusinessInvoice.findOne({_id:req.params.id,org_id:req.tenant.orgId,...deskLocationScope(req.tenant),status:{$in:['open','overdue']}});if(!i)throw new AppError(404,'Open invoice not found');
 if(req.body.confirm!==true||!req.body.operationId||!req.body.receiptNo||req.body.amount!==i.total)throw new AppError(400,'Exact amount, receipt evidence, operation ID and confirmation required');
 const session=await mongoose.startSession();let p;try{await session.withTransaction(async()=>{const changed=await NvBusinessInvoice.updateOne({_id:i._id,status:{$in:['open','overdue']}},{$set:{status:'paid'}},{session});if(!changed.modifiedCount)throw new AppError(409,'Invoice already settled');[p]=await NvBusinessPayment.create([{org_id:i.org_id,customer_id:i.customer_id,invoice_id:i._id,operationId:req.body.operationId,amount:i.total,currency:i.currency,status:'succeeded',provider:'cash',verifiedAt:new Date(),cashEvidence:{receiptNo:req.body.receiptNo,actor_id:req.user._id,at:new Date()}}],{session});});}finally{await session.endSession();}await logAudit(req,{action:'Audited cash payment recorded',category:'finance',entityType:'NvBusinessPayment',entityId:p._id});res.json({success:true,data:p});
}));
r.post('/payments/:id/verify',catchAsync(async(req,res)=>{const p=await NvBusinessPayment.findOne({_id:req.params.id,org_id:req.tenant.orgId,provider:'stripe'});if(!p)throw new AppError(404,'Payment not found');if(!isStripeConfigured())throw new AppError(503,'Provider unavailable');const result=await stripe.paymentIntents.retrieve(p.providerReference);if(result.status!=='succeeded'||result.amount_received!==Math.round(p.amount*100)||result.currency!==p.currency.toLowerCase()||result.metadata.orgId!==String(p.org_id))throw new AppError(409,'Payment is not verified');p.status='succeeded';p.verifiedAt=new Date();await p.save();if(p.invoice_id)await NvBusinessInvoice.updateOne({_id:p.invoice_id,org_id:p.org_id},{$set:{status:'paid'}});res.json({success:true,data:p});}));
r.post('/payments/:id/refund-request',requireFreshAuth,catchAsync(async(req,res)=>{const p=await NvBusinessPayment.findOne({_id:req.params.id,org_id:req.tenant.orgId,status:'succeeded'});if(!p||!req.body.reason?.trim())throw new AppError(400,'Settled payment and reason required');const q=await NvBusinessRequest.create({org_id:p.org_id,title:'Refund payment',kind:'refund',subjectType:'NvBusinessPayment',subject_id:p._id,requestedBy:req.user._id,proposal:{amount:p.amount,reason:req.body.reason}});res.json({success:true,data:q});}));
export default r;
