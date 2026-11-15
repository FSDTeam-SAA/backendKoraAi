import AppError from '../errors/AppError.js';
import {NvAutomation,NvAutomationRun} from '../model/novyaWorkspace.model.js';
import {NvBusinessTask,NvBusinessRequest} from '../model/novyaBusiness.model.js';
import {NvDomainEvent} from '../model/novyaDomainEvent.model.js';
import {NvMembership} from '../model/novyaMembership.model.js';
import {NvOrganization} from '../model/novyaOrg.model.js';import User from '../model/user.model.js';
import {effectiveEntitlements,assertEntitlement} from './novyaEntitlements.js';import {enqueue} from './novyaOutbox.js';
export const supportedSteps=['log','create_task','condition','wait','approval','email','whatsapp','finish'];
export function validateAutomation(steps,advanced=true){
 if(!Array.isArray(steps)||!steps.length||steps.length>100||new Set(steps.map(s=>s.id)).size!==steps.length)throw new AppError(400,'Between 1 and 100 uniquely keyed steps required');
 const by=new Map(steps.map(s=>[s.id,s]));
 for(const s of steps){if(!s.id||!supportedSteps.includes(s.type)||!advanced&&!['log','create_task','finish'].includes(s.type))throw new AppError(400,'Unsupported automation step for this plan');if((s.next||[]).some(id=>!by.has(id)))throw new AppError(400,'Unknown next step');if(s.type==='wait'&&(!Number.isInteger(s.config?.seconds)||s.config.seconds<1||s.config.seconds>604800))throw new AppError(400,'Wait must be 1-604800 seconds');}
 const visiting=new Set(),visited=new Set();function visit(id){if(visiting.has(id))throw new AppError(400,'Automation cycles are prohibited');if(visited.has(id))return;visiting.add(id);for(const next of by.get(id).next||[])visit(next);visiting.delete(id);visited.add(id);}for(const s of steps)visit(s.id);return steps;
}
export function matchesCondition(config={},context={}){
 if(!/^[a-zA-Z][a-zA-Z0-9_.]*$/.test(config.field||'')||/(__proto__|constructor|prototype)/.test(config.field))throw new AppError(400,'Invalid condition path');
 const value=config.field.split('.').reduce((v,k)=>v?.[k],context);
 if(config.op==='eq')return value===config.value;if(config.op==='ne')return value!==config.value;if(config.op==='gt')return typeof value==='number'&&value>config.value;if(config.op==='in')return Array.isArray(config.value)&&config.value.includes(value);throw new AppError(400,'Unsupported condition operator');
}
export async function emitBusinessEvent(orgId,operationId,kind,subjectType,subject_id,context={},session){
 return NvDomainEvent.findOneAndUpdate({org_id:orgId,operationId},{$setOnInsert:{kind,subjectType,subject_id,context}},{upsert:true,returnDocument: 'after',session});
}
export async function startAutomation(automation,event){
 validateAutomation(automation.steps);
 return NvAutomationRun.findOneAndUpdate({automation_id:automation._id,event_id:event._id,definitionVersion:automation.version},{$setOnInsert:{org_id:automation.org_id,status:'queued',definition:{steps:automation.steps,createdBy:automation.createdBy},cursor:automation.steps[0].id,trigger:event.context}},{upsert:true,returnDocument: 'after'});
}
export async function executeAutomation(run){
 const claimed=await NvAutomationRun.findOneAndUpdate({_id:run._id,status:{$in:['queued','waiting']},$or:[{waitingUntil:null},{waitingUntil:{$lte:new Date()}}]},{$set:{status:'running'}},{returnDocument: 'after'});if(!claimed)return null;run=claimed;
 try{
  const org=await NvOrganization.findOne({_id:run.org_id,status:{$nin:['suspended','churned']}});if(!org)throw new AppError(403,'Organization inactive');
  const user=await User.findOne({_id:run.definition.createdBy,isBlocked:false});if(!user||String(org.owner_id)!==String(user._id))throw new AppError(403,'Automation owner is no longer authorized');
  const{entitlements}=await effectiveEntitlements(org);assertEntitlement(entitlements,'automations',1);
  let count=0;
  while(run.cursor&&count++<100){
   const step=run.definition.steps.find(s=>s.id===run.cursor);if(!step)throw new AppError(400,'Invalid run cursor');
   const operationId=`automation-${run._id}-${step.id}`;let output={};let next=step.next?.[0];
   if(step.type==='condition')next=step.next?.[matchesCondition(step.config,run.trigger)?0:1];
   else if(step.type==='wait'){run.waitingUntil=new Date(Date.now()+step.config.seconds*1000);run.cursor=next;run.status='waiting';await run.save();return run;}
   else if(step.type==='approval'){
    const q=await NvBusinessRequest.create({org_id:run.org_id,title:step.config?.title||'Automation approval',kind:'automation',subjectType:'NvAutomationRun',subject_id:run._id,requestedBy:user._id,proposal:{stepId:step.id,next},expiresAt:new Date(Date.now()+86400000)});run.approval_id=q._id;run.status='approval_pending';await run.save();return run;
   }else if(step.type==='create_task'){
    const assignee=step.config?.assignee_id;if(assignee&&!await NvMembership.exists({org_id:run.org_id,user_id:assignee,status:'active'}))throw new AppError(403,'Automation assignee is outside organization');
    const task=await NvBusinessTask.findOneAndUpdate({operationId},{$setOnInsert:{org_id:run.org_id,title:step.config?.title||'Automation follow-up',description:step.config?.description,assignee_id:assignee,sharedDesk:!assignee,source:'automation',createdBy:user._id}},{upsert:true,returnDocument: 'after'});output={taskId:task._id};
   }else if(['email','whatsapp'].includes(step.type)){
    if(!step.config?.recipientConsent||!step.config?.to||!step.config?.text)throw new AppError(400,'Recipient consent, destination and reviewed message required');
    const job=await enqueue({operationId,org_id:run.org_id,createdBy:user._id,kind:step.type,payload:{to:step.config.to,text:step.config.text,subject:step.config.subject||'Service update'}});output={delivery:'queued',jobId:job._id};
   }else if(step.type==='finish')next=undefined;
   else if(step.type!=='log')throw new AppError(400,'Unsupported runtime step');
   run.stepLogs.push({stepId:step.id,status:'ok',output,at:new Date()});run.cursor=next;await run.save();
  }
  run.status=run.cursor?'failed':'succeeded';run.finishedAt=new Date();await run.save();return run;
 }catch(error){run.status='failed';run.error=String(error.message).slice(0,500);run.finishedAt=new Date();await run.save();return run;}
}
export async function dispatchAutomationEvents(){
 const event=await NvDomainEvent.findOneAndUpdate({status:'pending'},{$set:{status:'processing',leaseUntil:new Date(Date.now()+60000)}},{returnDocument: 'after'});
 if(event){try{const filter=event.kind==='automation.schedule'?{_id:event.context.automationId,org_id:event.org_id,status:'active','trigger.type':'schedule'}:{org_id:event.org_id,status:'active','trigger.type':'event','trigger.event':event.kind};for(const automation of await NvAutomation.find(filter))await startAutomation(automation,event);event.status='dispatched';}catch(error){event.status='failed';event.error=error.message;}await event.save();}
 const due=await NvAutomationRun.find({status:{$in:['queued','waiting']},$or:[{waitingUntil:null},{waitingUntil:{$lte:new Date()}}]}).limit(20);for(const run of due)await executeAutomation(run);
}
