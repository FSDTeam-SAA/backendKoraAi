import AppError from '../errors/AppError.js';
import Subscription from '../model/subscription.model.js';
import {NvPlanVersion,NvBillingPolicy} from '../model/novyaBilling.model.js';
import {planCatalog} from './novyaPlanCatalog.js';
export function computeEntitlements(subscription,plan,policy={},now=new Date()){
 const allowed=['active','trialing','cancel_at_period_end'].includes(subscription?.status);
 if(!allowed)return{features:{},limits:{},state:'temporarily_restricted',reason:subscription?.status||'subscription_required'};
 if(subscription.status==='trialing'&&(!subscription.trialEndsAt||new Date(subscription.trialEndsAt)<=now))return{features:{},limits:{},state:'temporarily_restricted',reason:'trial_expired'};
 if(!plan)return{features:{},limits:{},state:'temporarily_restricted',reason:'plan_version_missing'};
 const result={features:{...plan.features},limits:{customers:-1,appointments:-1,...plan.limits},state:'included',plan:plan.slug,version:plan.version};
 if(plan.slug==='enterprise')result.limits={...plan.limits};
 if(subscription.status==='trialing'){
  let trialLimits={};try{trialLimits=JSON.parse(process.env.NOVYA_TRIAL_CHANNEL_LIMITS_JSON||'{}');}catch{throw new AppError(503,'Invalid approved trial channel configuration');}
  for(const key of['voiceMinutes','whatsappMessages','websiteConversations','transactionalEmails','marketingEmails','majorGenerations'])result.limits[key]=Number.isFinite(trialLimits[key])&&trialLimits[key]>=0?trialLimits[key]:0;
 }
 for(const item of policy.addOns||[]){if(!['active','remove_at_renewal'].includes(item.status))continue;if(item.key==='user')result.limits.users+=item.quantity;if(item.key==='location')result.limits.locations+=item.quantity;if(item.key==='storage5Gb')result.limits.storageGb+=item.quantity*5;}
 if(result.limits.maxUsers)result.limits.users=Math.min(result.limits.users,result.limits.maxUsers);
 if(result.limits.maxLocations)result.limits.locations=Math.min(result.limits.locations,result.limits.maxLocations);
 const o=policy.override;
 if(o?.approval_id&&o.reason&&o.expiresAt&&new Date(o.startsAt)<=now&&new Date(o.expiresAt)>now){Object.assign(result.features,o.features);Object.assign(result.limits,o.limits);}
 return result;
}
export async function effectiveEntitlements(org){
 const subscription=await Subscription.findOne({$or:[{org_id:org._id},{org_id:null,owner_id:org.owner_id}]}).lean();
 const policy=await NvBillingPolicy.findOne({org_id:org._id}).lean();
 // Old unversioned subscriptions must be explicitly migrated; never silently assign new pricing.
 const plan=subscription?.planVersion_id?await NvPlanVersion.findById(subscription.planVersion_id).lean():null;
 return {subscription,policy,entitlements:computeEntitlements(subscription,plan,policy||{})};
}
export function assertEntitlement(value,feature,quantity){
 if(value.state==='temporarily_restricted')throw new AppError(402,`Subscription restricted: ${value.reason}`);
 if(feature in value.features&&!value.features[feature])throw new AppError(402,`Upgrade required for ${feature}`);
 if(quantity!==undefined){const limit=value.limits[feature];if(!Number.isFinite(quantity)||quantity<0)throw new AppError(400,'Invalid usage quantity');if(limit===undefined||(limit!==-1&&quantity>limit))throw new AppError(402,`Plan limit reached: ${feature}`);}
 else if(!(feature in value.features))throw new AppError(402,`Feature not entitled: ${feature}`);
}
export function downgradeBlockers(configuration,target){return Object.entries(configuration).filter(([key,value])=>target.limits[key]!==undefined&&target.limits[key]!==-1&&value>target.limits[key]).map(([key,value])=>({key,current:value,limit:target.limits[key]}));}
export async function ensurePlanVersion(slug){
 const source=planCatalog[slug];if(!source)throw new AppError(400,'Unknown plan');
 return NvPlanVersion.findOneAndUpdate({slug,version:source.version},{$setOnInsert:{slug,version:source.version,price:source.monthlyPrice,currency:source.currency,features:source.features,limits:source.limits,isCustom:!!source.isCustom}},{upsert:true,returnDocument: 'after'});
}
