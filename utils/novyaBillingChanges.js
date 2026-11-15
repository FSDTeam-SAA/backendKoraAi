import AppError from '../errors/AppError.js';
import stripe,{isStripeConfigured} from './stripe.js';
import SubscriptionPlan from '../model/subscriptionPlan.model.js';
import {NvMembership} from '../model/novyaMembership.model.js';
import {NvWebsite,NvAutomation,NvAsset} from '../model/novyaWorkspace.model.js';
import {NvBillingChange} from '../model/novyaBilling.model.js';
import {effectiveEntitlements,ensurePlanVersion,downgradeBlockers} from './novyaEntitlements.js';
import {planCatalog} from './novyaPlanCatalog.js';
export async function configuration(org){
 const [users,websites,automations,assets]=await Promise.all([NvMembership.countDocuments({org_id:org._id,status:'active'}),NvWebsite.countDocuments({org_id:org._id,status:'published'}),NvAutomation.countDocuments({org_id:org._id,status:'active'}),NvAsset.find({org_id:org._id}).select('file.sizeBytes').lean()]);
 return {users:Math.max(users,1),locations:Math.max(1,org.locations.filter(l=>l.active).length),websites,automations,storageGb:assets.reduce((n,a)=>n+(a.file?.sizeBytes||0),0)/1024**3};
}
export async function previewBillingChange(org,user,body){
 if(!isStripeConfigured())throw new AppError(503,'Stripe is not configured');
 const {subscription}=await effectiveEntitlements(org),target=planCatalog[body.planSlug];
 if(!subscription?.stripeSubscriptionId||!target||target.isCustom||!body.operationId)throw new AppError(400,'Paid subscription, self-service target and operation ID required');
 const existing=await NvBillingChange.findOne({org_id:org._id,operationId:body.operationId});if(existing){if(existing.toPlan!==body.planSlug)throw new AppError(409,'Operation payload differs');return existing;}
 const [remote,plan]=await Promise.all([stripe.subscriptions.retrieve(subscription.stripeSubscriptionId),SubscriptionPlan.findOne({canonicalSlug:target.slug,catalogVersion:1,isActive:true})]);
 if(!plan?.stripeMonthlyPriceId)throw new AppError(409,'Target monthly Stripe price is not configured');
 if(subscription.billingCycle!=='monthly')throw new AppError(409,'Annual billing requires explicit commercial terms');
 const item=remote.items.data[0],kind=target.monthlyPrice>(item.price.unit_amount/100)?'upgrade':'downgrade';
 const blockers=downgradeBlockers(await configuration(org),target),prorationDate=Math.floor(Date.now()/1000);
 const invoice=kind==='upgrade'?await stripe.invoices.createPreview({subscription:remote.id,subscription_details:{items:[{id:item.id,price:plan.stripeMonthlyPriceId}],proration_date:prorationDate}}):null;
 return NvBillingChange.create({org_id:org._id,actor_id:user._id,kind,operationId:body.operationId,fromPlan:org.planSlug,toPlan:target.slug,effectiveAt:kind==='upgrade'?new Date():subscription.currentPeriodEnd,preview:{blockers,itemId:item.id,oldPrice:item.price.id,targetPrice:plan.stripeMonthlyPriceId,targetPlanId:plan._id,prorationDate,amountDue:invoice?.amount_due,currency:invoice?.currency||'eur',subscriptionId:remote.id,periodStart:item.current_period_start,periodEnd:item.current_period_end,orgVersion:org.__v}});
}
export async function executeBillingChange(org,user,id){
 const change=await NvBillingChange.findOne({_id:id,org_id:org._id,actor_id:user._id});if(!change)throw new AppError(404,'Your billing preview not found');
 if(change.status!=='preview')return change;
 if(Date.now()-change.createdAt.getTime()>600000)throw new AppError(409,'Preview expired; create a new operation');
 const target=planCatalog[change.toPlan],blockers=downgradeBlockers(await configuration(org),target);if(blockers.length)throw new AppError(409,`Resolve downgrade blockers: ${blockers.map(b=>b.key).join(', ')}`);
 const pv=await ensurePlanVersion(target.slug),p=change.preview;
 const remote=await stripe.subscriptions.retrieve(p.subscriptionId);if(remote.items.data[0]?.price.id!==p.oldPrice)throw new AppError(409,'Subscription changed since preview');
 const claim=await NvBillingChange.updateOne({_id:change._id,status:'preview'},{$set:{status:'pending_provider'}});if(!claim.modifiedCount)throw new AppError(409,'Billing operation already claimed');
 try{
  if(change.kind==='upgrade'){
   const result=await stripe.subscriptions.update(remote.id,{items:[{id:p.itemId,price:p.targetPrice}],proration_date:p.prorationDate,proration_behavior:'always_invoice',payment_behavior:'pending_if_incomplete'},{idempotencyKey:`novya-${change._id}`});
   change.providerReference=result.id;
   if(!result.pending_update&&result.status==='active'){
    await stripe.subscriptions.update(remote.id,{metadata:{...remote.metadata,planId:String(p.targetPlanId),planVersionId:String(pv._id),orgId:String(org._id)}} ,{idempotencyKey:`novya-meta-${change._id}`});
    change.status='applied';
   }
  }else{
   const schedule=remote.schedule?await stripe.subscriptionSchedules.retrieve(typeof remote.schedule==='string'?remote.schedule:remote.schedule.id):await stripe.subscriptionSchedules.create({from_subscription:remote.id},{idempotencyKey:`novya-schedule-${change._id}`});
   await stripe.subscriptionSchedules.update(schedule.id,{end_behavior:'release',phases:[{start_date:schedule.current_phase.start_date,end_date:p.periodEnd,items:[{price:p.oldPrice,quantity:remote.items.data[0].quantity||1}]},{start_date:p.periodEnd,items:[{price:p.targetPrice,quantity:1}],metadata:{...remote.metadata,planId:String(p.targetPlanId),planVersionId:String(pv._id),orgId:String(org._id)}}]},{idempotencyKey:`novya-downgrade-${change._id}`});
   change.providerReference=schedule.id;change.status='scheduled';
  }
 }catch(error){change.status='failed';change.error=String(error.message).slice(0,500);await change.save();throw error;}
 await change.save();return change;
}
