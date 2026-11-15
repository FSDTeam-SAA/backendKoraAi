import express from 'express';import mongoose from 'mongoose';
import AppError from '../errors/AppError.js';import catchAsync from '../utils/catchAsync.js';
import {staffContext,permittedStaffIds} from '../utils/novyaStaffScope.js';import {requirePermission} from '../utils/novyaPermissions.js';
import {NvTeamMember,NvTimeOff,NvCandidate,NvOnboarding} from '../model/novyaTeam.model.js';
import {NvTask} from '../model/novyaOps.model.js';import {NvCase,NvConversation,NvFolder} from '../model/novyaKora.model.js';
import {NvQueue} from '../model/novyaSupport.model.js';import {NvQueueItem} from '../model/novyaQueueItem.model.js';
import {NvOrganization} from '../model/novyaOrg.model.js';import {NvLeadOffer,NvLeadActivity} from '../model/novyaSales.model.js';
import {NvIncident} from '../model/novyaDevops.model.js';
import Lead from '../model/lead.model.js';import User from '../model/user.model.js';
import {genCode,logAudit,assertId} from '../utils/novyaHelpers.js';import {askKora} from '../utils/novyaKoraAI.js';
const r=express.Router();r.use(catchAsync(async(req,_res,next)=>{req.staff=await staffContext(req.user);next();}));
const respond=(res,data)=>res.json({success:true,data});
async function scope(req,domain){const lead=(req.staff.role_id?.permissions||[]).includes(`${domain}.team`);return lead?await permittedStaffIds(req.user,`${domain}.team`):[req.user._id];}
r.get('/context',(req,res)=>respond(res,{role:req.staff.role_id?.slug,permissions:req.staff.role_id?.permissions||[],memberId:req.staff._id}));
r.get('/tasks',catchAsync(async(req,res)=>respond(res,await NvTask.find({assignee_id:req.user._id}).limit(100))));
r.get('/tasks/team',requirePermission('tasks.team.read'),catchAsync(async(req,res)=>{
 const ids=[req.user._id,...(await NvTeamMember.find({manager_id:req.staff._id,status:{$in:['active','on_leave']}}).select('user_id').lean()).map(m=>m.user_id)];respond(res,await NvTask.find({assignee_id:{$in:ids}}).limit(1000));
}));
r.post('/tasks',catchAsync(async(req,res)=>{
 const assignee=req.body.assignee_id||req.user._id;if(String(assignee)!==String(req.user._id)){const ids=await permittedStaffIds(req.user,'tasks.team.write');if(!ids.some(id=>String(id)===String(assignee)))throw new AppError(403,'Assignee outside direct team');}
 if(!req.body.title?.trim())throw new AppError(400,'Task title required');respond(res,await NvTask.create({task_code:genCode('TSK'),title:req.body.title,description:req.body.description,assignee_id:assignee,assignedBy:req.user._id,dueDate:req.body.dueDate,priority:req.body.priority||'medium'}));
}));
r.patch('/tasks/:id',catchAsync(async(req,res)=>{const task=await NvTask.findOne({_id:req.params.id,assignee_id:req.user._id});if(!task)throw new AppError(404,'Own task not found');if(!['todo','in_progress','blocked','done'].includes(req.body.status))throw new AppError(400,'Invalid task state');task.status=req.body.status;task.completedAt=task.status==='done'?new Date():null;await task.save();respond(res,task);}));
r.get('/sales/leads',requirePermission('sales.read'),catchAsync(async(req,res)=>respond(res,await Lead.find({owner_id:{$in:await scope(req,'sales')}}).limit(100))));
r.post('/sales/leads/:id/convert',requirePermission('sales.write'),catchAsync(async(req,res)=>{
 assertId(req.params.id);assertId(req.body.owner_id);if(!req.body.operationId)throw new AppError(400,'Conversion operation ID required');
 const lead=await Lead.findOne({_id:req.params.id,owner_id:{$in:await scope(req,'sales')}});if(!lead)throw new AppError(404,'Assigned lead not found');
 if(lead.converted_to_org_id)return respond(res,{organizationId:lead.converted_to_org_id,replayed:true});if(!['qualified','proposal','won'].includes(lead.status))throw new AppError(409,'Lead not qualified');
 const owner=await User.findOne({_id:req.body.owner_id,role:'business_owner',isBlocked:false});if(!owner)throw new AppError(404,'Business owner not found');
 const session=await mongoose.startSession();let org;try{await session.withTransaction(async()=>{
  const claim=await Lead.updateOne({_id:lead._id,converted_to_org_id:null},{$set:{conversionOperationId:req.body.operationId}},{session});if(!claim.matchedCount)throw new AppError(409,'Lead already converted');
  org=await NvOrganization.findOne({owner_id:owner._id}).session(session);if(!org)[org]=await NvOrganization.create([{org_code:genCode('ORG'),name:lead.company||lead.name,owner_id:owner._id,referredByPartner_id:lead.owner_id,status:'onboarding'}],{session});
  await Lead.updateOne({_id:lead._id},{$set:{status:'won',converted_to_org_id:org._id}},{session});await NvLeadActivity.create([{lead_id:lead._id,type:'status_change',text:'Converted to canonical Organization',actor_id:req.user._id,actorName:req.user.name}],{session});
 });}finally{await session.endSession();}await logAudit(req,{action:'Lead converted to Organization',entityType:'Lead',entityId:lead._id,meta:{organizationId:org._id}});respond(res,{organizationId:org._id});
}));
r.get('/sales/organizations',requirePermission('sales.read'),catchAsync(async(req,res)=>respond(res,await NvOrganization.find({referredByPartner_id:{$in:await scope(req,'sales')}}).select('name org_code status onboarding.progress contacts').limit(100))));
r.post('/sales/leads/:id/offers',requirePermission('sales.write'),catchAsync(async(req,res)=>{const lead=await Lead.findOne({_id:req.params.id,owner_id:{$in:await scope(req,'sales')}});if(!lead)throw new AppError(404,'Assigned lead not found');const {title,amount}=req.body;if(!title||!Number.isFinite(amount)||amount<0)throw new AppError(400,'Offer title and amount required');respond(res,await NvLeadOffer.create({lead_id:lead._id,title,amount,status:'draft',createdBy:req.user._id}));}));
r.get('/support/cases',requirePermission('support.read'),catchAsync(async(req,res)=>respond(res,await NvCase.find({owner_id:{$in:await scope(req,'support')}}).limit(100))));
r.post('/support/cases',requirePermission('support.write'),catchAsync(async(req,res)=>{if(!req.body.title?.trim())throw new AppError(400,'Case title required');respond(res,await NvCase.create({case_code:genCode('CAS'),title:req.body.title,org_id:req.body.org_id,user_id:req.body.user_id,owner_id:req.user._id,priority:req.body.priority||'medium',status:'new'}));}));
r.post('/support/cases/:id/state',requirePermission('support.write'),catchAsync(async(req,res)=>{
 const c=await NvCase.findOne({_id:req.params.id,owner_id:{$in:await scope(req,'support')}});if(!c)throw new AppError(404,'Assigned case not found');
 const transitions={new:['triaged'],triaged:['assigned'],assigned:['in_progress'],in_progress:['waiting','resolved'],waiting:['in_progress','resolved'],resolved:['closed','reopened'],closed:['reopened'],reopened:['in_progress'],open:['in_progress'],monitoring:['resolved','in_progress']};
 if(!transitions[c.status]?.includes(req.body.status))throw new AppError(409,'Invalid case transition');if(req.body.status==='waiting'&&(!req.body.waitingReason||!req.body.nextActionAt))throw new AppError(400,'Waiting reason and next action time required');
 if(req.body.status==='resolved'&&(!req.body.resolution?.summary||!req.body.resolution?.code||!req.body.resolution?.communicatedAt))throw new AppError(400,'Resolution evidence and customer communication required');
 c.status=req.body.status;c.waitingReason=req.body.waitingReason;c.nextActionAt=req.body.nextActionAt;if(req.body.resolution)c.resolution=req.body.resolution;if(c.status==='closed')c.closedAt=new Date();await c.save();await logAudit(req,{action:`Case ${c.status}`,entityType:'NvCase',entityId:c._id});respond(res,c);
}));
r.post('/support/cases/:id/escalate-technical',requirePermission('support.write'),catchAsync(async(req,res)=>{
 const c=await NvCase.findOne({_id:req.params.id,owner_id:{$in:await scope(req,'support')}});if(!c)throw new AppError(404,'Case not found');
 if(!req.body.summary?.trim()||!Array.isArray(req.body.evidence)||!req.body.evidence.length)throw new AppError(400,'Technical handoff evidence required');
 if(c.incident_id)return respond(res,{incidentId:c.incident_id,communicationOwner:c.owner_id});
 const incident=await NvIncident.create({inc_code:genCode('INC'),title:c.title,org_ids:[c.org_id].filter(Boolean),impact:req.body.summary,status:'investigating'});c.incident_id=incident._id;await c.save();respond(res,{incidentId:incident._id,communicationOwner:c.owner_id});
}));
r.get('/support/queue',requirePermission('support.read'),catchAsync(async(req,res)=>{const queues=await NvQueue.find({members:req.user._id,active:true}).select('_id');respond(res,await NvQueueItem.find({queue_id:{$in:queues.map(q=>q._id)},$or:[{status:'waiting'},{owner_id:req.user._id}]}).limit(100));}));
r.post('/support/queue/:id/claim',requirePermission('support.write'),catchAsync(async(req,res)=>{const queues=await NvQueue.find({members:req.user._id,active:true}).select('_id');const item=await NvQueueItem.findOneAndUpdate({_id:req.params.id,queue_id:{$in:queues.map(q=>q._id)},status:{$in:['waiting','offered']},owner_id:null},{$set:{owner_id:req.user._id,status:'accepted'},$push:{history:{actor_id:req.user._id,at:new Date(),status:'accepted'}}},{returnDocument: 'after'});if(!item)throw new AppError(409,'Queue item already claimed or not eligible');respond(res,item);}));
r.get('/people',requirePermission('people.read'),catchAsync(async(req,res)=>{const ids=await scope(req,'people');respond(res,await NvTeamMember.find({$or:[{user_id:{$in:ids}},{'employment.hrOwner':String(req.user._id)}]}).select('name email title department_id status employment.startDate employment.endDate').limit(100));}));
r.post('/people/:id/access-request',requirePermission('people.write'),catchAsync(async(req,res)=>{throw new AppError(409,'Privileged access must use the Admin governed access-request workflow; HR cannot provision access');}));
r.post('/kora/chat',catchAsync(async(req,res)=>{
 if(typeof req.body.message!=='string'||!req.body.message.trim()||req.body.message.length>10000)throw new AppError(400,'Message required');
 let c=req.body.conversation_id?await NvConversation.findOne({_id:req.body.conversation_id,owner_id:req.user._id}):new NvConversation({conv_code:genCode('CNV'),owner_id:req.user._id,title:req.body.message.slice(0,60)});if(!c)throw new AppError(404,'Own conversation not found');
 const role=req.staff.role_id?.slug,context=`Role: ${role}. This is advice/drafting only. No action has been executed. HR cannot rank, hire, fire, approve leave or compensation. Use canonical workflows for changes.`;
 const out=await askKora({prompt:req.body.message,context,history:c.messages.slice(-12).map(m=>({role:m.role,content:m.content}))});c.messages.push({role:'user',content:req.body.message},{role:'kora',content:out.text});await c.save();respond(res,{conversation_id:c._id,text:out.text,executed:false});
}));
r.get('/kora/folders',catchAsync(async(req,res)=>respond(res,await NvFolder.find({owner_id:req.user._id}).limit(100))));
r.post('/kora/folders',catchAsync(async(req,res)=>{if(!req.body.name?.trim())throw new AppError(400,'Folder name required');respond(res,await NvFolder.create({owner_id:req.user._id,name:req.body.name.trim()}));}));
export default r;
