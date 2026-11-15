import express from 'express';import crypto from 'node:crypto';
import catchAsync from '../utils/catchAsync.js';import AppError from '../errors/AppError.js';
import {NvProviderEvent,NvChannelConversation} from '../model/novyaProvider.model.js';
import {NvOrganization} from '../model/novyaOrg.model.js';
import {NvBusinessTask} from '../model/novyaBusiness.model.js';
import {consumeUsage} from '../utils/novyaUsage.js';
const r=express.Router();
export function verifyProviderSignature(raw,timestamp,signature,secret,now=Date.now()){
 if(!secret||!Number.isFinite(Number(timestamp))||Math.abs(now-Number(timestamp)*1000)>300000)return false;
 const expected=crypto.createHmac('sha256',secret).update(`${timestamp}.`).update(raw).digest('hex');
 const a=Buffer.from(expected),b=Buffer.from(String(signature||''));return a.length===b.length&&crypto.timingSafeEqual(a,b);
}
r.post('/:provider',catchAsync(async(req,res)=>{
 if(!['voice','whatsapp','website_chat','usage','ci'].includes(req.params.provider))throw new AppError(404,'Provider route unavailable');
 if(!verifyProviderSignature(req.rawBody||Buffer.from(''),req.headers['x-event-timestamp'],req.headers['x-event-signature'],process.env.PROVIDER_INGRESS_SECRET))throw new AppError(401,'Invalid provider signature');
 const {eventId,org_id,kind}=req.body;if(typeof eventId!=='string'||eventId.length>150)throw new AppError(400,'Provider event ID required');
 let receipt;try{receipt=await NvProviderEvent.create({provider:req.params.provider,eventId,org_id,kind});}catch(e){if(e.code!==11000)throw e;const old=await NvProviderEvent.findOne({provider:req.params.provider,eventId});if(old.status==='completed')return res.json({success:true,replayed:true});throw new AppError(409,'Event processing requires reconciliation');}
 try{
  const org=await NvOrganization.findById(org_id);if(!org)throw new AppError(404,'Organization not found');
  if(kind==='usage')await consumeUsage(org,req.body.usage);
  else if(kind==='message.received'){
   const {channel,externalId,text,customer_id}=req.body;
   if(!['phone','whatsapp','website_chat'].includes(channel)||!externalId||typeof text!=='string'||text.length>10000)throw new AppError(400,'Invalid channel event');
   await NvChannelConversation.findOneAndUpdate({org_id,channel,provider:req.params.provider,externalId},{$setOnInsert:{customer_id,status:'active'},$push:{messages:{from:'customer',text,providerMessageId:eventId,at:new Date(),delivery:'received'}}},{upsert:true,returnDocument: 'after'});
  }else if(kind==='handoff'){
   const c=await NvChannelConversation.findOne({_id:req.body.conversation_id,org_id});if(!c||!req.body.reason)throw new AppError(400,'Conversation and handoff reason required');
   const task=await NvBusinessTask.create({org_id,title:'Customer channel handoff',description:req.body.reason,sharedDesk:true,source:'channel'});c.status='handoff';c.handover={reason:req.body.reason,at:new Date(),task_id:task._id};await c.save();
  }else throw new AppError(400,'Unsupported provider event');
  receipt.status='completed';receipt.processedAt=new Date();await receipt.save();res.json({success:true});
 }catch(error){receipt.status='failed';receipt.error=String(error.message).slice(0,500);await receipt.save();throw error;}
}));
export default r;
