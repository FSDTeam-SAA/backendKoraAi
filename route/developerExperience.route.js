import express from 'express';
import { NvService, NvIncident, NvTrace, NvEnvironment, NvRelease, NvDeployment } from '../model/novyaDevops.model.js';
import { NvTeamProject, NvServiceOwnership, NvAccessRequest, NvChangeDraft, NvDeliveryRequest, NvDeveloperCoaching } from '../model/developerExperience.model.js';
import { NvTask, NvWorkflowRun } from '../model/novyaOps.model.js';
import { NvCalendarEvent } from '../model/novyaCalendar.model.js';
import { NvSalesPreferences } from '../model/salesExperience.model.js';
import { NvArticle, NvEscalation } from '../model/novyaSupport.model.js';
import { NvDeveloperHelpRequest, NvDeveloperArticleFeedback } from '../model/developerHelp.model.js';
import { NvTeamMember } from '../model/novyaTeam.model.js';
import { requireStaffSlug, buildStaffExperienceCore, teamOnly } from './staffExperienceCore.js';
import { serviceIds, staffIds, assertService, redactTechnical } from '../utils/developerScope.js';
import { genCode, assertId, logAudit } from '../utils/novyaHelpers.js';
import { text, pick, validDate } from '../utils/salesExperience.js';
import { linkDeveloperApproval } from '../utils/developerApprovals.js';
import { NvApproval } from '../model/novyaOps.model.js';
import { decideApproval } from '../utils/novyaApprovals.js';
import { requireFreshAuth } from '../middleware/freshAuth.js';
import AppError from '../errors/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import tasks from './developerTasks.js';
import assistant from './developerAssistant.js';

const r = express.Router(), wrap = catchAsync;
r.use((req, _res, next) => { req.body ||= {}; next(); });
const ok = (res, data) => res.json({ success: true, data });
const same = (a,b) => String(a) === String(b);
const rx = value => new RegExp(String(value || '').slice(0,80).replace(/[.*+?^${}()|[\]\\]/g,'\\$&'),'i');
const lead = req => teamOnly(req,'Developer Team Lead');
const audit = (req, action, entity) => logAudit(req,{action,category:'access',entityType:entity.constructor.modelName,entityId:entity._id,entityName:entity.title || entity.name || entity.request_code});
const OPEN = ['todo','in_progress','blocked','deferred'];
const INCIDENT_NEXT = { detected:['triaged'], triaged:['investigating'], investigating:['identified'], identified:['contained','remediating'], contained:['remediating'], remediating:['monitoring'], monitoring:['resolved','investigating'], resolved:['postmortem','investigating'], postmortem:['closed'], closed:['investigating'] };

r.use(requireStaffSlug({slugs:['developer','developer_lead'],leadSlugs:['developer_lead'],readPerm:'devops.read',writePerm:'devops.write',teamPerm:'devops.team',label:'Developer'}));
r.use(wrap(async (req, _res, next) => {
  if (req.isLead) {
    const allowed = await NvTeamMember.find({ _id: { $in: req.teamMembers.map(m => m._id) } }).populate('role_id', 'slug').select('role_id').lean();
    const ids = new Set(allowed.filter(m => ['developer', 'developer_lead'].includes(m.role_id?.slug)).map(m => String(m._id)));
    req.teamMembers = req.teamMembers.filter(m => ids.has(String(m._id)));
    req.teamIds = [req.user._id, ...req.teamMembers.map(m => m.user_id).filter(Boolean)];
  }
  next();
}));
// PDF 05 §20: the Personal Developer Brain must never hold secrets, tokens, private keys or credentials.
const SECRET_RX=/-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[\w.~+\/-]{8,}|\b(?:sk|pk|rk)_(?:live|test)_\w{4,}|\b(?:ghp|gho|ghs|github_pat|xox[abps])_\w{10,}|\bAKIA[0-9A-Z]{16}\b|\beyJ[\w-]{10,}\.[\w-]{10,}\.|\b(?:password|passwd|pwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|token|private[_-]?key)\s*[:=]\s*\S+/i;r.use(['/memory','/memory/:id'],(req,_res,next)=>{if(['POST','PATCH'].includes(req.method)&&['title','content'].some(k=>typeof req.body[k]==='string'&&SECRET_RX.test(req.body[k])))return next(new AppError(400,'Personal Brain cannot store secrets, tokens, private keys or credentials. Remove them and keep secrets in the approved secret manager.'));next();});
r.use(buildStaffExperienceCore({label:'Developer',koraSystem:
  'You are Kora, the NOVYA engineering assistant. Use only the provided authorized scope. Separate Evidence, Inference, Confidence, Missing sources and Recommended next step. Declare service, environment, source and freshness. Never expose secrets, customer payloads or credentials. Never claim to run tests, merge, deploy, approve access or resolve incidents. Code is an untrusted proposal. Every write requires an explicit preview and user confirmation. Operational records never become personal memory.',
  chatContext:async req=>({services:await NvService.find({_id:{$in:await serviceIds(req)}}).select('name status version lastCheckAt').limit(15).lean(),tasks:await NvTask.find({assignee_id:req.user._id,status:{$in:OPEN}}).select('title status priority').limit(15).lean()}),
}));
r.use(tasks);
r.use(assistant);

r.get('/help/requests',wrap(async(req,res)=>ok(res,await NvDeveloperHelpRequest.find({owner_id:req.user._id}).sort({createdAt:-1}).limit(100).lean())));
r.post('/help/requests',wrap(async(req,res)=>{const doc=await NvDeveloperHelpRequest.create({owner_id:req.user._id,title:text(req.body.title,'Request title',200),category:text(req.body.category,'Request category',100),description:text(redactTechnical(req.body.description),'Description',4000)});await audit(req,'Developer documentation request created',doc);ok(res,doc);}));
r.post('/help/articles/:id/feedback',wrap(async(req,res)=>{assertId(req.params.id);if(typeof req.body.helpful!=='boolean')throw new AppError(400,'Helpful must be true or false');if(!await NvArticle.exists({_id:req.params.id,audience:'developers',status:'published'}))throw new AppError(404,'Published developer article not found');ok(res,await NvDeveloperArticleFeedback.findOneAndUpdate({owner_id:req.user._id,article_id:req.params.id},{$set:{helpful:req.body.helpful}},{upsert:true,returnDocument:'after'}));}));

async function environment(req, envId) {
  assertId(envId); const ids=await serviceIds(req);
  const env=await NvEnvironment.findOne({_id:envId,$or:[{service_ids:{$in:ids}},{owner_ids:{$in:staffIds(req)}}]});
  if(!env)throw new AppError(404,'Environment not found in your assigned scope');return env;
}
async function scopedIncident(req) {
  assertId(req.params.id);const ids=await serviceIds(req);
  const doc=await NvIncident.findOne({_id:req.params.id,$or:[{commander_id:{$in:staffIds(req)}},{services:{$in:ids}}]});
  if(!doc)throw new AppError(404,'Incident not found');return doc;
}
async function scopedChange(req, write=false) {
  assertId(req.params.id);const doc=await NvChangeDraft.findOne({_id:req.params.id,owner_id:{$in:staffIds(req)},service_id:{$in:await serviceIds(req)}});
  if(!doc || (write && !same(doc.owner_id,req.user._id)))throw new AppError(404,'Change draft not found');return doc;
}
// Spec 04: case -> escalation -> engineering -> returned result -> Support. Engineering gets
// technical context only; customer communication and the case itself stay with Support.
const openEngineering={targetTeam:'engineering',state:{$in:['escalated','in_review']}};
// Engineering never needs a customer's number or name: drop phone numbers, and case titles from case links.
const forEngineering=v=>redactTechnical(v)?.replace(/\d{4}-\d{2}-\d{2}|\+?\d[\d\s().-]{7,}\d/g,m=>/^\d{4}-\d{2}-\d{2}$/.test(m)?m:'[REDACTED]');
const engineeringView=e=>({_id:e._id,esc_code:e.esc_code,title:forEngineering(e.title),priority:e.priority,state:e.state,summary:forEngineering(e.summary),createdAt:e.createdAt,updatedAt:e.updatedAt,decisionDueAt:e.decisionDueAt,
  supportOwner:e.supportOwner_id?.name,evidence:(e.evidence||[]).map(x=>({kind:x.kind,label:forEngineering(x.kind==='case'?String(x.label||'').split(' · ')[0]:x.label)})),timeline:(e.timeline||[]).map(x=>({at:x.at,by:x.by,text:forEngineering(x.text)}))});
const openEscalations=async()=>(await NvEscalation.find(openEngineering).populate('supportOwner_id','name').sort({createdAt:-1}).limit(100).lean()).map(engineeringView);
r.get('/escalations',wrap(async(_req,res)=>ok(res,await openEscalations())));
r.get('/escalations/:id',wrap(async(req,res)=>{assertId(req.params.id);const e=await NvEscalation.findOne({_id:req.params.id,targetTeam:'engineering'}).populate('supportOwner_id','name').lean();if(!e)throw new AppError(404,'Escalation not found');ok(res,engineeringView(e));}));
async function updateEscalation(req,state,entry,action){
  assertId(req.params.id);
  const doc=await NvEscalation.findOneAndUpdate({_id:req.params.id,...openEngineering},{$set:{state,targetOwner_id:req.user._id},$push:{timeline:{text:entry,by:req.user.name}}},{returnDocument:'after'});
  if(!doc)throw new AppError(409,'This escalation is no longer open for engineering');
  await audit(req,action,doc);return engineeringView(doc.toObject());
}
r.post('/escalations/:id/note',wrap(async(req,res)=>ok(res,await updateEscalation(req,'in_review',text(redactTechnical(req.body.text),'Note',1000),'Engineering escalation note added'))));
r.post('/escalations/:id/return',wrap(async(req,res)=>ok(res,await updateEscalation(req,'returned',`Engineering result: ${text(redactTechnical(req.body.text),'Result',1000)}`,'Engineering escalation returned to Support'))));

async function overview(req) {
  const ids=await serviceIds(req),now=new Date(),end=new Date(now);end.setHours(23,59,59,999);
  const [services,work,changes,projects,events,incidents,deliveries]=await Promise.all([
    NvService.find({_id:{$in:ids}}).lean(), NvTask.find({assignee_id:req.user._id}).sort({dueDate:1}).limit(200).lean(),
    NvChangeDraft.find({owner_id:req.user._id,service_id:{$in:ids}}).lean(),
    NvTeamProject.find({$or:[{members:req.user._id},{lead_id:req.user._id}]}).limit(20).lean(),
    NvCalendarEvent.find({cancelledAt:null,$or:[{owner_id:req.user._id},{attendees:req.user._id}],startsAt:{$gte:new Date(now.getFullYear(),now.getMonth(),now.getDate()),$lte:end}}).limit(10).lean(),
    NvIncident.find({$or:[{commander_id:req.user._id},{services:{$in:ids}}],status:{$nin:['resolved','postmortem','closed']}}).select('inc_code title status severity startedAt services').limit(20).lean(),
    NvDeliveryRequest.find({requested_by:req.user._id}).sort({updatedAt:-1}).limit(10).lean(),
  ]);
  const escalations=await openEscalations();
  const active=work.filter(x=>OPEN.includes(x.status)),checks=changes.flatMap(x=>x.checks.filter(c=>c.revision===x.revision)),passed=checks.filter(x=>x.status==='passed').length;
  return {refreshedAt:now,services,projects,incidents,escalations,changes,deliveries,tasks:active,
    focus:{active:active.length,openReviews:changes.filter(x=>x.status==='in_review').length,inProgress:active.filter(x=>x.status==='in_progress').length,checksPassed:checks.length?Math.round(passed/checks.length*100):null,readiness:changes.length?Math.round(changes.filter(x=>x.status==='approved'&&x.review?.revision===x.revision).length/changes.length*100):null},
    buckets:{assigned:active.filter(x=>x.status==='todo').length,inProgress:active.filter(x=>x.status==='in_progress').length,inReview:changes.filter(x=>x.status==='in_review').length,blocked:active.filter(x=>x.status==='blocked').length,ready:changes.filter(x=>x.status==='approved').length},
    today:[...events.map(e=>({_id:e._id,title:e.title,subtitle:'Calendar',at:e.startsAt,href:'/calendar'})),...active.filter(x=>x.dueDate&&x.dueDate<=end).map(t=>({_id:t._id,title:t.title,subtitle:'Task',at:t.dueDate,href:`/tasks/${t._id}`}))].sort((a,b)=>new Date(a.at)-new Date(b.at)).slice(0,6),
    source:'NOVYA assigned engineering records',providerConnected:false};
}
r.get('/overview',wrap(async(req,res)=>ok(res,await overview(req))));
r.get('/hub/overview',wrap(async(req,res)=>{
  const d=await overview(req),ids=d.services.map(s=>s._id);
  const changes=await NvDeployment.find({service_id:{$in:ids}}).select('deploy_code version status updatedAt').sort({updatedAt:-1}).limit(8).lean();
  ok(res,{...d,timeline:changes,attention:[...d.incidents.map(x=>({...x,kind:'incident'})),...d.services.filter(x=>['degraded','outage','unknown'].includes(x.status)).map(x=>({...x,title:x.name,kind:'service'}))]});
}));
r.get('/search',wrap(async(req,res)=>{
  if(String(req.query.q||'').trim().length<2)return ok(res,[]);
  const ids=await serviceIds(req),query=rx(req.query.q);
  const [services,incidents,tasks]=await Promise.all([NvService.find({_id:{$in:ids},name:query}).select('name status').limit(8).lean(),NvIncident.find({title:query,$or:[{services:{$in:ids}},{commander_id:req.user._id}]}).select('title status').limit(8).lean(),NvTask.find({assignee_id:req.user._id,title:query}).select('title status').limit(8).lean()]);
  ok(res,[...services.map(x=>({...x,kind:'service',title:x.name,href:`/workspace/hub/systems/${x._id}`})),...incidents.map(x=>({...x,kind:'incident',href:`/workspace/hub/incidents/${x._id}`})),...tasks.map(x=>({...x,kind:'task',href:`/tasks/${x._id}`}))]);
}));
r.get(['/services','/systems'],wrap(async(req,res)=>ok(res,await NvService.find({_id:{$in:await serviceIds(req)}}).sort({name:1}).lean())));
r.get(['/services/:id','/systems/:id'],wrap(async(req,res)=>{
  assertId(req.params.id);await assertService(req,req.params.id);
  const service=await NvService.findById(req.params.id).lean();
  ok(res,{...service,health:service.lastCheckAt?service.status:'unknown',source:'Service registry',refreshedAt:service.lastCheckAt,incidents:await NvIncident.find({services:req.params.id}).select('title severity status inc_code startedAt').limit(10).lean()});
}));
r.get('/incidents',wrap(async(req,res)=>{
  const q={$or:[{commander_id:{$in:staffIds(req)}},{services:{$in:await serviceIds(req)}}]};
  if(req.query.q)q.title=rx(req.query.q);if(req.query.status)q.status=req.query.status;
  ok(res,await NvIncident.find(q).select('-org_ids').sort({updatedAt:-1}).limit(100).lean());
}));
r.post('/incidents',wrap(async(req,res)=>{
  const services=Array.isArray(req.body.services)?req.body.services:[];if(!services.length)throw new AppError(400,'Select an assigned service');
  for(const sid of services){assertId(sid);await assertService(req,sid);}
  const doc=await NvIncident.create({inc_code:genCode('INC'),title:text(req.body.title,'Incident title',200),impact:text(req.body.impact,'Verified impact',4000),severity:req.body.severity||'medium',services,commander_id:req.user._id,timeline:[{text:'Incident detected from verified impact',by:req.user.name}]});await audit(req,'Incident created',doc);ok(res,doc);
}));
r.get('/incidents/:id',wrap(async(req,res)=>{
  const doc=(await scopedIncident(req)).toObject();delete doc.org_ids;ok(res,{...doc,nextStates:INCIDENT_NEXT[doc.status]||[]});
}));
r.patch('/incidents/:id',wrap(async(req,res)=>{
  const doc=await scopedIncident(req);doc.set(pick(req.body,['title','impact','rootCause']));
  // PDF 05 §29: a Team Lead may assign the commander within the direct team; severity policy stays central.
  if(req.body.commander_id!==undefined){lead(req);assertId(req.body.commander_id);if(!req.teamIds.some(x=>same(x,req.body.commander_id)))throw new AppError(403,'Incident commander must be you or a direct report');if(!same(doc.commander_id,req.body.commander_id)){doc.commander_id=req.body.commander_id;doc.timeline.push({text:'Incident commander assigned'+(req.body.reason?': '+String(req.body.reason).slice(0,500):''),by:req.user.name,kind:'update',at:new Date()});}}
  await doc.save();await audit(req,'Incident details updated',doc);ok(res,doc);
}));
r.post('/incidents/:id/state',wrap(async(req,res)=>{
  const doc=await scopedIncident(req),next=req.body.status,reason=text(req.body.reason,'Transition reason',2000);
  if(!INCIDENT_NEXT[doc.status]?.includes(next))throw new AppError(409,'Invalid incident lifecycle transition');
  if(next==='resolved'&&(!doc.rootCause||!req.body.evidence))throw new AppError(400,'Root cause and recovery evidence are required');
  if(next==='closed'&&!doc.postmortem?.summary)throw new AppError(400,'A postmortem is required before closing');
  const previous=doc.status;
  const updated=await NvIncident.findOneAndUpdate({_id:doc._id,status:previous},{$set:{status:next,...(next==='resolved'?{resolvedAt:new Date()}:{}),...(next==='investigating'?{resolvedAt:null}:{})},$push:{timeline:{text:`${previous} → ${next}: ${reason}${req.body.evidence?' | '+String(req.body.evidence).slice(0,2000):''}`,by:req.user.name,at:new Date()}}},{returnDocument:'after'});
  if(!updated)throw new AppError(409,'Incident changed; refresh before retrying');await audit(req,'Incident state changed',updated);ok(res,updated);
}));
r.post('/incidents/:id/timeline',wrap(async(req,res)=>{const doc=await scopedIncident(req);doc.timeline.push({text:text(req.body.text,'Timeline evidence',4000),by:req.user.name,kind:'evidence'});await doc.save();await audit(req,'Incident evidence added',doc);ok(res,doc);}));
r.post('/incidents/:id/postmortem',wrap(async(req,res)=>{const doc=await scopedIncident(req);doc.postmortem={summary:text(req.body.summary,'Postmortem summary',8000),actions:(req.body.actions||[]).slice(0,20),publishedAt:new Date()};await doc.save();await audit(req,'Postmortem saved',doc);ok(res,doc);}));

async function traces(req) {
  const services=await NvService.find({_id:{$in:await serviceIds(req)}}).select('name slug').lean();
  const names=services.flatMap(s=>[s.name,s.slug].filter(Boolean));
  const from=req.query.from?new Date(validDate(req.query.from)||req.query.from):new Date(Date.now()-86400000);
  if(!Number.isFinite(from.getTime())||Date.now()-from.getTime()>31*86400000)throw new AppError(400,'Trace window must be within the last 31 days');
  return NvTrace.find({$or:[{rootService:{$in:names}},{hostService:{$in:names}}],startedAt:{$gte:from}}).sort({startedAt:-1}).limit(200).lean();
}
r.get('/observability',wrap(async(req,res)=>{const items=await traces(req);ok(res,{items:redactTechnical(items),source:'Recorded observability events',refreshedAt:new Date(),samples:items.map(x=>({at:x.startedAt,durationMs:x.durationMs,status:x.status})),stats:{traces:items.length,errors:items.filter(x=>x.status==='error').length,slow:items.filter(x=>x.status==='slow').length,latency:items.length?Math.round(items.reduce((n,x)=>n+(x.durationMs||0),0)/items.length):null}});}));
r.get('/traces/:id',wrap(async(req,res)=>{assertId(req.params.id);const doc=(await traces(req)).find(x=>same(x._id,req.params.id));if(!doc)throw new AppError(404,'Trace not found in the selected service and time window');await logAudit(req,{action:'Masked trace viewed',entityType:'NvTrace',entityId:doc._id});ok(res,redactTechnical(doc));}));

r.get('/environments',wrap(async(req,res)=>ok(res,await NvEnvironment.find({$or:[{service_ids:{$in:await serviceIds(req)}},{owner_ids:{$in:staffIds(req)}}]}).select('-config').lean())));
r.get('/environments/:id',wrap(async(req,res)=>{const doc=(await environment(req,req.params.id)).toObject();delete doc.config;doc.variables=doc.variables.map(v=>({key:v.key,isSecret:v.isSecret,storedIn:v.storedIn,updatedAt:v.updatedAt,value:v.isSecret?'••••••••':'Managed by provider'}));ok(res,doc);}));
r.get('/releases',wrap(async(req,res)=>ok(res,await NvRelease.find({service_ids:{$in:await serviceIds(req)}}).sort({updatedAt:-1}).limit(100).lean())));
r.get('/releases/:id',wrap(async(req,res)=>{assertId(req.params.id);const doc=await NvRelease.findOne({_id:req.params.id,service_ids:{$in:await serviceIds(req)}}).lean();if(!doc)throw new AppError(404,'Release not found');ok(res,{...doc,deployments:await NvDeployment.find({release_id:doc._id,service_id:{$in:await serviceIds(req)}}).lean()});}));
r.get('/deployments',wrap(async(req,res)=>ok(res,{items:await NvDeployment.find({service_id:{$in:await serviceIds(req)}}).populate('environment_id','name region').sort({updatedAt:-1}).limit(100).lean(),requests:await NvDeliveryRequest.find({requested_by:{$in:staffIds(req)}}).populate('environment_id','name').sort({createdAt:-1}).limit(100).lean()})));
r.get('/deployments/:id',wrap(async(req,res)=>{assertId(req.params.id);const doc=await NvDeployment.findOne({_id:req.params.id,service_id:{$in:await serviceIds(req)}}).populate('environment_id','name protected').lean();if(!doc)throw new AppError(404,'Deployment not found');ok(res,redactTechnical(doc));}));
r.post('/deployments/request',wrap(async(req,res)=>{
  const b=req.body;assertId(b.service_id);await assertService(req,b.service_id);const env=await environment(req,b.environment_id);
  if(!env.service_ids.some(s=>same(s,b.service_id)))throw new AppError(400,'Environment does not contain this service');
  let change;if(b.change_id){req.params.id=b.change_id;change=await scopedChange(req,true);if(change.status!=='approved'||change.review?.revision!==change.revision)throw new AppError(409,'Exact change revision needs independent review');if(!same(change.service_id,b.service_id))throw new AppError(400,'Change belongs to another service');}
  if(b.release_id){assertId(b.release_id);if(!await NvRelease.exists({_id:b.release_id,service_ids:b.service_id}))throw new AppError(404,'Release not found for this service');}
  const doc=await NvDeliveryRequest.create({request_code:genCode('DLV'),requested_by:req.user._id,service_id:b.service_id,environment_id:env._id,change_id:change?._id,release_id:b.release_id,revision:change?.revision,artifact:text(b.artifact,'Immutable artifact reference',300),reason:text(b.reason,'Purpose and blast radius',4000),rollbackPlan:text(b.rollbackPlan,'Rollback plan',4000)});await linkDeveloperApproval(req,doc);await audit(req,'Deployment approval requested',doc);ok(res,doc);
}));

r.get('/code/workspaces',wrap(async(req,res)=>ok(res,{services:await NvService.find({_id:{$in:await serviceIds(req)}}).select('name slug version status').lean(),changes:await NvChangeDraft.find({owner_id:{$in:staffIds(req)},service_id:{$in:await serviceIds(req)}}).sort({updatedAt:-1}).lean(),providerConnected:false})));
r.post('/code/changes',wrap(async(req,res)=>{
  assertId(req.body.service_id);await assertService(req,req.body.service_id);
  const doc=await NvChangeDraft.create({owner_id:req.user._id,service_id:req.body.service_id,title:text(req.body.title,'Change title',200),repo:text(req.body.repo,'Repository reference',300),branch:text(req.body.branch,'Branch',200),purpose:String(req.body.purpose||'').slice(0,4000),files:[]});await audit(req,'Change draft created',doc);ok(res,doc);
}));
r.get('/code/changes/:id',wrap(async(req,res)=>ok(res,await scopedChange(req))));
r.patch('/code/changes/:id',wrap(async(req,res)=>{
  const doc=await scopedChange(req,true);if(Number(req.body.revision)!==doc.revision)throw new AppError(409,'Draft changed; refresh before saving');
  const b=pick(req.body,['title','purpose']);if(req.body.files){if(!Array.isArray(req.body.files)||req.body.files.length>30)throw new AppError(400,'Maximum 30 files per draft');b.files=req.body.files.map(f=>({path:text(f.path,'File path',300),content:String(f.content||'').slice(0,100000),original:String(f.original||'').slice(0,100000)}));}
  const updated=await NvChangeDraft.findOneAndUpdate({_id:doc._id,revision:doc.revision},{$set:{...b,status:'draft',review:{},checks:[],preview:{}},$inc:{revision:1}},{returnDocument:'after',runValidators:true});
  if(!updated)throw new AppError(409,'Draft changed; refresh before saving');await audit(req,'Change revision saved; previous approval invalidated',updated);ok(res,updated);
}));
r.post('/code/changes/:id/review',wrap(async(req,res)=>{
  const doc=await scopedChange(req);const decision=req.body.decision;
  if(decision){lead(req);if(same(doc.owner_id,req.user._id))throw new AppError(403,'You cannot approve your own change');if(!['approved','changes_requested'].includes(decision))throw new AppError(400,'Invalid review decision');if(doc.status!=='in_review'||Number(req.body.revision)!==doc.revision)throw new AppError(409,'Review must bind to the current pending revision');doc.status=decision;doc.review={by:req.user._id,at:new Date(),revision:doc.revision,note:text(req.body.note,'Review note',2000)};}
  else {if(!same(doc.owner_id,req.user._id))throw new AppError(403,'Only the author can request review');if(!doc.files.length)throw new AppError(400,'Save proposed files before requesting review');doc.status='in_review';}
  await doc.save();await audit(req,'Code review updated',doc);ok(res,doc);
}));
r.post('/code/changes/:id/checks',wrap(async(req,res)=>{await scopedChange(req);throw new AppError(503,'CI provider is not connected. Checks must come from the canonical CI system; no tests were run.');}));
r.get('/code/previews/:id',wrap(async(req,res)=>{const doc=await scopedChange(req);ok(res,{available:Boolean(doc.preview?.url&&doc.preview.revision===doc.revision),preview:doc.preview,revision:doc.revision,checks:doc.checks,source:'Canonical preview provider'});}));

r.get('/access-requests',wrap(async(req,res)=>{await NvAccessRequest.updateMany({requested_by:req.user._id,status:{$in:['requested','approved','active']},expiresAt:{$lte:new Date()}},{$set:{status:'expired'}});ok(res,await NvAccessRequest.find({requested_by:req.user._id}).populate('service_id','name').populate('environment_id','name').sort({createdAt:-1}).lean());}));
r.post('/access-requests',wrap(async(req,res)=>{
  const b=req.body;assertId(b.service_id);await assertService(req,b.service_id);const env=await environment(req,b.environment_id);validDate(b.expiresAt);
  if(!env.service_ids.some(s=>same(s,b.service_id)))throw new AppError(400,'Environment does not contain this service');
  const expiresAt=new Date(b.expiresAt);if(!Number.isFinite(expiresAt.getTime())||expiresAt<=new Date()||expiresAt>Date.now()+7*86400000)throw new AppError(400,'Access expiry must be within seven days');
  const doc=await NvAccessRequest.create({request_code:genCode('ACC'),requested_by:req.user._id,service_id:b.service_id,environment_id:b.environment_id,scope:text(b.scope,'Exact access scope',500),reason:text(b.reason,'Access purpose',3000),expiresAt});await linkDeveloperApproval(req,doc);await audit(req,'Temporary access requested',doc);ok(res,doc);
}));

// Team Lead: direct-report work and ownership only. Private assistants and learning answers never enter team views.
r.use('/team',(req,_res,next)=>{try{lead(req);next();}catch(e){next(e);}});
const teamQuery=req=>({lead_id:req.user._id});
async function member(req) {assertId(req.params.id);const m=await NvTeamMember.findOne({_id:req.params.id,manager_id:req.staff._id,status:{$in:['active','on_leave']}}).select('user_id name email title status joinedAt avatar').lean();if(!m)throw new AppError(404,'Direct report not found');return m;}
async function teamStats(req){const tasks=await NvTask.find({assignee_id:{$in:req.teamIds},private:{$ne:true}}).lean();return {members:req.teamMembers.length,active:req.teamMembers.filter(m=>m.status==='active').length,openTasks:tasks.filter(t=>OPEN.includes(t.status)).length,completed:tasks.filter(t=>t.status==='done').length,overdue:tasks.filter(t=>OPEN.includes(t.status)&&t.dueDate&&t.dueDate<new Date()).length,deliveryRate:tasks.length?Math.round(tasks.filter(t=>t.status==='done').length/tasks.length*100):null};}
r.get('/team/overview',wrap(async(req,res)=>ok(res,{stats:await teamStats(req),members:req.teamMembers,projects:await NvTeamProject.find(teamQuery(req)).lean(),tasks:await NvTask.find({assignee_id:{$in:req.teamIds},private:{$ne:true},status:{$in:OPEN}}).populate('assignee_id','name').sort({dueDate:1}).limit(40).lean()})));
r.get('/team/members',wrap(async(req,res)=>{const tasks=await NvTask.find({assignee_id:{$in:req.teamIds},private:{$ne:true}}).select('assignee_id status dueDate').lean();ok(res,req.teamMembers.map(m=>({...m,openTasks:tasks.filter(t=>same(t.assignee_id,m.user_id)&&OPEN.includes(t.status)).length,completed:tasks.filter(t=>same(t.assignee_id,m.user_id)&&t.status==='done').length})));}));
r.get('/team/members/:id',wrap(async(req,res)=>{const m=await member(req);ok(res,{...m,tasks:await NvTask.find({assignee_id:m.user_id,private:{$ne:true}}).lean(),services:await NvServiceOwnership.find({lead_id:req.user._id,$or:[{primary_id:m.user_id},{secondary_ids:m.user_id}]}).populate('service_id','name status').lean(),coaching:await NvDeveloperCoaching.find({lead_id:req.user._id,member_id:m.user_id}).lean(),access:await NvAccessRequest.find({requested_by:m.user_id}).select('request_code scope status expiresAt service_id environment_id').lean()});}));
r.get('/team/assignments',wrap(async(req,res)=>ok(res,await NvTask.find({assignee_id:{$in:req.teamIds},private:{$ne:true}}).populate('assignee_id','name').sort({updatedAt:-1}).limit(200).lean())));
r.get('/team/projects',wrap(async(req,res)=>ok(res,await NvTeamProject.find(teamQuery(req)).lean())));
r.post('/team/projects',wrap(async(req,res)=>{const members=Array.isArray(req.body.members)?req.body.members:[];if(members.some(m=>!req.teamIds.some(x=>same(m,x))))throw new AppError(403,'Project members must be direct reports');const services=Array.isArray(req.body.services)?req.body.services:[];for(const sid of services)await assertService(req,sid);const doc=await NvTeamProject.create({title:text(req.body.title,'Project title',200),description:String(req.body.description||'').slice(0,4000),lead_id:req.user._id,members,services,status:'new',priority:req.body.priority||'medium'});await audit(req,'Team project created',doc);ok(res,doc);}));
r.patch('/team/projects/:id',wrap(async(req,res)=>{assertId(req.params.id);const doc=await NvTeamProject.findOneAndUpdate({_id:req.params.id,...teamQuery(req)},{$set:pick(req.body,['status','title','description','priority'])},{returnDocument:'after',runValidators:true});if(!doc)throw new AppError(404,'Project not found');await audit(req,'Team project updated',doc);ok(res,doc);}));
// Same rule as Systems: without telemetry the stored status is not health evidence.
const withHealth=doc=>doc.service_id&&!doc.service_id.lastCheckAt?{...doc,service_id:{...doc.service_id,status:'unknown'}}:doc;
r.get('/team/services',wrap(async(req,res)=>ok(res,(await NvServiceOwnership.find(teamQuery(req)).populate('service_id','name status lastCheckAt').populate('primary_id','name').populate('secondary_ids','name').lean()).map(withHealth))));
r.get('/team/services/:id',wrap(async(req,res)=>{assertId(req.params.id);const doc=await NvServiceOwnership.findOne({_id:req.params.id,...teamQuery(req)}).populate('service_id','name status lastCheckAt').populate('primary_id','name').populate('secondary_ids','name').lean();if(!doc)throw new AppError(404,'Ownership not found');ok(res,withHealth(doc));}));
r.post('/team/services',wrap(async(req,res)=>{
  const b=req.body;assertId(b.service_id);await assertService(req,b.service_id);
  const secondary=Array.isArray(b.secondary_ids)?b.secondary_ids:[];for(const uid of [b.primary_id,...secondary])if(!req.teamIds.some(x=>same(x,uid)))throw new AppError(403,'Ownership must stay within the direct team');
  const existing=await NvServiceOwnership.findOne({service_id:b.service_id});if(existing&&!same(existing.lead_id,req.user._id))throw new AppError(403,'Ownership is managed by another team');
  const doc=await NvServiceOwnership.findOneAndUpdate({service_id:b.service_id,$or:[{lead_id:req.user._id},{lead_id:null}]},{$set:{lead_id:req.user._id,primary_id:b.primary_id,secondary_ids:secondary,onCallHours:b.onCallHours||0,capacity:b.capacity??100,notes:String(b.notes||'').slice(0,4000)}},{upsert:!existing,returnDocument:'after',runValidators:true});await audit(req,'Service ownership assigned',doc);ok(res,doc);
}));
r.get('/team/performance',wrap(async(req,res)=>ok(res,{stats:await teamStats(req),coaching:await NvDeveloperCoaching.find({lead_id:req.user._id}).populate('member_id','name').sort({createdAt:-1}).lean(),members:req.teamMembers})));
r.post('/team/coaching',wrap(async(req,res)=>{if(!req.teamMembers.some(m=>same(m.user_id,req.body.member_id)))throw new AppError(403,'Coaching is limited to direct reports');const doc=await NvDeveloperCoaching.create({lead_id:req.user._id,member_id:req.body.member_id,title:text(req.body.title,'Coaching goal',200),note:String(req.body.note||'').slice(0,5000),dueAt:req.body.dueAt||undefined});await audit(req,'Coaching note created',doc);ok(res,doc);}));
r.get('/team/access',wrap(async(req,res)=>ok(res,{canDecide:req.staffPerms.has('devops.approve'),items:await NvAccessRequest.find({requested_by:{$in:req.teamIds}}).populate('requested_by','name').populate('service_id','name').populate('environment_id','name').sort({createdAt:-1}).lean()})));
r.post('/team/access/:id/decide',requireFreshAuth,wrap(async(req,res)=>{
  if(!req.staffPerms.has('devops.approve'))throw new AppError(403,'Delegated access approval capability required');assertId(req.params.id);
  if(!['approved','rejected','revoked'].includes(req.body.status))throw new AppError(400,'Invalid access decision');
  const doc=await NvAccessRequest.findOne({_id:req.params.id,requested_by:{$in:req.teamIds,$ne:req.user._id}});if(!doc)throw new AppError(403,'Self-approval or outside-team approval is prohibited');
  if(doc.expiresAt<=new Date())throw new AppError(409,'Request has expired');if(req.body.status!=='revoked'&&doc.status!=='requested')throw new AppError(409,'Request was already decided');
  const reason=text(req.body.reason,'Decision reason',2000);
  if(doc.approval_id&&req.body.status!=='revoked'){
    const approval=await NvApproval.findOne({_id:doc.approval_id,status:'pending',entityType:'NvAccessRequest',entity_id:doc._id});
    if(!approval)throw new AppError(409,'Canonical approval was already decided');
    await decideApproval(approval,{decision:req.body.status==='approved'?'approve':'reject',note:reason,user:req.user,req,executeNow:false});
    return ok(res,await NvAccessRequest.findById(doc._id));
  }
  const updated=await NvAccessRequest.findOneAndUpdate({_id:doc._id,status:doc.status},{$set:{status:req.body.status,decision:{by:req.user._id,at:new Date(),reason}}},{returnDocument:'after'});
  if(!updated)throw new AppError(409,'Access request changed; refresh before deciding');await audit(req,'Temporary access decision recorded',updated);ok(res,updated);
}));
r.get('/team/preferences',wrap(async(req,res)=>ok(res,(await NvSalesPreferences.findOne({user_id:req.user._id}).lean())?.preferences?.developerTeam||{})));
r.put('/team/preferences',wrap(async(req,res)=>{const b=pick(req.body,['defaultView','handoverFormat','digest','focusStart','focusEnd','notifyReviews','notifyIncidents']);const doc=await NvSalesPreferences.findOneAndUpdate({user_id:req.user._id},{$set:{'preferences.developerTeam':b}},{upsert:true,returnDocument:'after'});ok(res,doc.preferences.developerTeam);}));

// Guided procedures produce accountable records. Production requests never manufacture deployment success.
const WF=[['Engineering operations',[['request_production','P','Request production approval','Prepare a scoped delivery request'],['incident_triage','I','Start incident triage','Record confirmed impact and open the canonical incident'],['prepare_release','R','Prepare staging release','Create a personal release handoff task'],['plan_handoff','H','Plan engineering handoff','Create an accountable handoff task']]],['Tasks & delivery',[['create_task','T','Create engineering task','Plan technical work'],['review_code','C','Request code review','Prepare review follow-up'],['update_runbook','D','Update runbook','Plan an Office documentation update'],['capture_evidence','E','Capture technical evidence','Prepare a scoped evidence collection task']]]];
r.get('/workflows',(_req,res)=>ok(res,WF.map(([group,list])=>({group,items:list.map(([key,letter,name,description])=>({key,letter,name,description}))}))));
r.get('/runs',wrap(async(req,res)=>ok(res,await NvWorkflowRun.find({initiatedBy:req.user._id,template_key:/^developer:/}).sort({createdAt:-1}).limit(100).lean())));
r.get('/runs/:id',wrap(async(req,res)=>{assertId(req.params.id);const doc=await NvWorkflowRun.findOne({_id:req.params.id,initiatedBy:req.user._id,template_key:/^developer:/}).lean();if(!doc)throw new AppError(404,'Workflow not found');ok(res,doc);}));
r.post('/runs',wrap(async(req,res)=>{const w=WF.flatMap(([,list])=>list).find(x=>x[0]===req.body.key);if(!w)throw new AppError(400,'Unknown engineering workflow');const input=pick(req.body.input||{},['title','service_id','environment_id','artifact','reason','rollbackPlan','impact','severity','notes']);if(input.service_id){assertId(input.service_id);await assertService(req,input.service_id);}if(input.environment_id)await environment(req,input.environment_id);ok(res,await NvWorkflowRun.create({run_code:genCode('RUN'),template_key:'developer:'+w[0],name:w[2],initiatedBy:req.user._id,input,status:'review',impact:{group:'Engineering',requiresApproval:w[0]==='request_production'}}));}));
r.post('/runs/:id/confirm',wrap(async(req,res)=>{
  assertId(req.params.id);const doc=await NvWorkflowRun.findOneAndUpdate({_id:req.params.id,initiatedBy:req.user._id,template_key:/^developer:/,status:'review'},{$set:{status:'running'}},{returnDocument:'after'});if(!doc)throw new AppError(409,'Only a fresh review can be confirmed');
  try{const b=doc.input;
    if(doc.template_key==='developer:request_production'){
      await assertService(req,b.service_id);const env=await environment(req,b.environment_id);if(!env.service_ids.some(s=>same(s,b.service_id)))throw new AppError(400,'Environment does not contain the selected service');
      const request=await NvDeliveryRequest.create({request_code:genCode('DLV'),requested_by:req.user._id,service_id:b.service_id,environment_id:b.environment_id,artifact:text(b.artifact,'Immutable artifact',300),reason:text(b.reason,'Purpose',4000),rollbackPlan:text(b.rollbackPlan,'Rollback plan',4000)});
      doc.approval_id=(await linkDeveloperApproval(req,request,{runId:doc._id}))._id;
      doc.status='awaiting_approval';doc.result={created:[{type:'Approval request',label:request.request_code,ref:request._id}],message:'Approval requested. No deployment was executed.'};
    }else if(doc.template_key==='developer:incident_triage'){
      await assertService(req,b.service_id);const incident=await NvIncident.create({inc_code:genCode('INC'),title:text(b.title,'Incident title',200),impact:text(b.impact,'Verified impact',4000),services:[b.service_id],commander_id:req.user._id,severity:b.severity||'medium'});doc.status='completed';doc.result={created:[{type:'Incident',label:incident.inc_code,ref:incident._id}]};
    }else{const task=await NvTask.create({task_code:genCode('TSK'),title:text(b.title||doc.name,'Task title',200),description:String(b.notes||'').slice(0,4000),assignee_id:req.user._id,assignedBy:req.user._id,source:'workflow'});doc.status='completed';doc.result={created:[{type:'Task',label:task.title,ref:task._id}]};}
    doc.completedAt=doc.status==='completed'?new Date():undefined;await doc.save();await audit(req,'Engineering workflow confirmed',doc);ok(res,doc);
  }catch(e){doc.status='failed';doc.error=e.message;await doc.save();throw e;}
}));

export default r;
