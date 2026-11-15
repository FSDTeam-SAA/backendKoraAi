import mongoose from 'mongoose';
import AppError from '../errors/AppError.js';
import {NvUsageEvent,NvUsageCounter} from '../model/novyaBilling.model.js';
import {effectiveEntitlements} from './novyaEntitlements.js';
export const meteredMetrics=['voiceMinutes','whatsappMessages','websiteConversations','transactionalEmails','marketingEmails','majorGenerations'];
export function usageDecision({used=0,quantity,allowance,policy={},spent=0,unitPrice=0}){
 if(!Number.isFinite(quantity)||quantity<=0)throw new AppError(400,'Quantity must be positive');
 if(!Number.isFinite(allowance))throw new AppError(402,'No channel allowance');
 const next=used+quantity,extra=allowance===-1?0:Math.max(0,next-allowance)-Math.max(0,used-allowance);
 if(extra&&policy.onLimit!=='overage')throw new AppError(402,'Channel limit reached; purchase capacity or choose consented overage');
 if(extra&&!policy.overageConsent)throw new AppError(402,'Paid overage consent required');
 if(extra&&!unitPrice)throw new AppError(409,'Overage rate not approved for this channel');
 const cost=Math.round(extra*unitPrice*10000)/10000;
 if(policy.monthlyCapEur&&spent+cost>policy.monthlyCapEur)throw new AppError(402,'Monthly cost cap reached');
 return {next,cost,alert80:allowance>0&&next>=allowance*.8,alert100:allowance>0&&next>=allowance};
}
export function billingPeriod(subscription,at=new Date()){
 const start=subscription?.currentPeriodStart,end=subscription?.currentPeriodEnd;
 if(!start||!end||at<new Date(start)||at>=new Date(end))throw new AppError(409,'No active billing period for this usage');
 return new Date(start).toISOString();
}
export async function consumeUsage(org,event){
 if(!meteredMetrics.includes(event.metric)||!event.providerEventId||!event.provider||!Number.isFinite(new Date(event.occurredAt).getTime()))throw new AppError(400,'Metric, provider, event ID and occurrence time are required');
 const existing=await NvUsageEvent.findOne({org_id:org._id,metric:event.metric,provider:event.provider,providerEventId:event.providerEventId});
 if(existing){if(existing.quantity!==event.quantity)throw new AppError(409,'Usage event replay payload differs');return {event:existing,replayed:true};}
 const {subscription,policy,entitlements}=await effectiveEntitlements(org);
 if(entitlements.state==='temporarily_restricted')throw new AppError(402,'Subscription restricted');
 const period=billingPeriod(subscription,new Date(event.occurredAt));
 const session=await mongoose.startSession();let output;
 try{await session.withTransaction(async()=>{
  const counter=await NvUsageCounter.findOneAndUpdate({org_id:org._id,period,metric:event.metric},{$setOnInsert:{used:0,cost:0}},{upsert:true,returnDocument: 'after',session});
  const costs=await NvUsageCounter.find({org_id:org._id,period}).session(session).lean();
  const value=usageDecision({used:counter.used,quantity:event.quantity,allowance:entitlements.limits[event.metric],policy:policy||{},spent:costs.reduce((s,c)=>s+c.cost,0),unitPrice:event.metric==='voiceMinutes'?.35:0});
  const [entry]=await NvUsageEvent.create([{org_id:org._id,location_id:event.location_id,period,metric:event.metric,quantity:event.quantity,provider:event.provider,providerEventId:event.providerEventId,occurredAt:event.occurredAt,billableCost:value.cost}],{session});
  counter.used=value.next;counter.cost+=value.cost;counter.alert80=value.alert80;counter.alert100=value.alert100;await counter.save({session});output={event:entry,usage:counter,replayed:false};
 });return output;}catch(error){if(error.code===11000){const replay=await NvUsageEvent.findOne({org_id:org._id,metric:event.metric,provider:event.provider,providerEventId:event.providerEventId});if(replay?.quantity===event.quantity)return{event:replay,replayed:true};}throw error;}finally{await session.endSession();}
}
