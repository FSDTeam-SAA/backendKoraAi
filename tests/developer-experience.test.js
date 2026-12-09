import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import router from '../mainroute/index.js';
import errors from '../middleware/globalErrorHandler.js';
import User from '../model/user.model.js';
import { NvRole, NvTeamMember } from '../model/novyaTeam.model.js';
import { NvService, NvEnvironment, NvIncident, NvTrace, NvRelease, NvDeployment } from '../model/novyaDevops.model.js';
import { NvTask, NvApproval, NvWorkflowRun } from '../model/novyaOps.model.js';
import { decideApproval } from '../utils/novyaApprovals.js';
import { NvChangeDraft, NvAccessRequest, NvDeliveryRequest } from '../model/developerExperience.model.js';
import { NvArticle } from '../model/novyaSupport.model.js';
import { NvConversation, NvInvestigation } from '../model/novyaKora.model.js';

const secret='developer-isolated-integration-test-secret';
let db,app,users={},members={},services={},envs={},tokens={},draft;
before(async()=>{
 process.env.JWT_ACCESS_SECRET=secret;process.env.JWT_REFRESH_SECRET=secret+'-refresh';
 db=await MongoMemoryReplSet.create({replSet:{count:1}});await mongoose.connect(db.getUri());
 for(const model of Object.values(mongoose.models))await model.init();
 app=express();app.use(express.json());app.use('/api/v1',router);app.use(errors);
 const base=['devops.read','devops.write','kora.read','kora.write','learn.read'];
 const roles=await NvRole.create([{name:'Developer Test',slug:'developer',permissions:base},{name:'Developer Lead Test',slug:'developer_lead',permissions:[...base,'devops.team']},{name:'Other Staff Test',slug:'supporter',permissions:['support.read','support.write']}]);
 for(const key of ['dev','other','lead','outside','support']){users[key]=await User.create({name:key,email:key+'@developer.example.invalid',password:'test-only-123456',role:'admin',verificationInfo:{verified:true}});tokens[key]=jwt.sign({_id:users[key]._id,role:'admin',tokenVersion:0,auth_time:Math.floor(Date.now()/1000)},secret,{expiresIn:'1h'});}
 members.lead=await NvTeamMember.create({member_code:'DL',user_id:users.lead._id,name:'lead',email:users.lead.email,role_id:roles[1]._id,status:'active'});
 for(const key of ['dev','other','outside','support'])members[key]=await NvTeamMember.create({member_code:'D'+key,user_id:users[key]._id,name:key,email:users[key].email,role_id:key==='support'?roles[2]._id:roles[0]._id,manager_id:['dev','other'].includes(key)?members.lead._id:null,status:'active'});
 services.mine=await NvService.create({name:'Messaging Bridge',slug:'messaging-bridge-test',owner_ids:[users.dev._id],status:'unknown'});
 services.other=await NvService.create({name:'Other isolated service',slug:'other-service-test',owner_ids:[users.outside._id]});
 envs.mine=await NvEnvironment.create({name:'Staging EU',slug:'dev-test-staging',service_ids:[services.mine._id],variables:[{key:'PROVIDER_TOKEN',isSecret:true,storedIn:'vault'}],config:{secret:'never expose'}});
 envs.other=await NvEnvironment.create({name:'Other production',slug:'dev-test-prod',service_ids:[services.other._id]});
});
after(async()=>{await mongoose.disconnect();if(db)await db.stop();});
const call=(method,path,body,who='dev')=>request(app)[method]('/api/v1/dev-experience'+path).set('Authorization','Bearer '+tokens[who]).send(body);
const get=(path,who)=>call('get',path,undefined,who);
const post=(path,body,who)=>call('post',path,body,who);

test('developer context requires the correct active role and authentication',async()=>{
 const r=await get('/context');assert.equal(r.status,200);assert.equal(r.body.data.role,'developer');assert.equal(r.body.data.teamLead,false);
 assert.equal((await get('/context','support')).status,403);assert.equal((await request(app).get('/api/v1/dev-experience/context')).status,401);
});
test('team lead only sees direct reports and members cannot open team views',async()=>{
 const r=await get('/context','lead');assert.equal(r.status,200);assert.deepEqual(r.body.data.members.map(x=>x.name).sort(),['dev','other']);
 assert.equal((await get('/team/members')).status,403);assert.equal((await get('/team/members/'+members.outside._id,'lead')).status,404);
});
test('service, environment and release scope stays inside assigned ownership',async()=>{
 const r=await get('/services');assert.deepEqual(r.body.data.map(x=>x.name),['Messaging Bridge']);
 assert.equal((await get('/services/'+services.other._id)).status,404);assert.equal((await get('/environments/'+envs.other._id)).status,404);
 const release=await NvRelease.create({version:'test-hidden-release',service_ids:[services.other._id]});assert.equal((await get('/releases/'+release._id)).status,404);
});
test('environment responses expose protected handles without raw config',async()=>{
 const r=await get('/environments/'+envs.mine._id);assert.equal(r.status,200);assert.equal(r.body.data.config,undefined);assert.equal(r.body.data.variables[0].value,'••••••••');assert.ok(!JSON.stringify(r.body).includes('never expose'));
});
test('missing telemetry is unknown and never fabricated healthy',async()=>{
 const r=await get('/services/'+services.mine._id);assert.equal(r.body.data.health,'unknown');const overview=await get('/overview');assert.equal(overview.status,200);assert.equal(overview.body.data.focus.checksPassed,null);
});
test('developer cannot read or assign another member personal tasks',async()=>{
 const t=await NvTask.create({task_code:'D-PRIVATE',title:'Other personal task',assignee_id:users.other._id,private:true});assert.equal((await get('/tasks/'+t._id)).status,404);
 assert.equal((await get('/tasks?member='+users.other._id)).status,403);assert.equal((await post('/tasks',{title:'Unauthorized',assignee_id:users.other._id})).status,403);
 assert.equal((await get('/tasks/'+t._id,'lead')).status,404);const list=await get('/tasks?team=true','lead');assert.ok(!list.body.data.items.some(x=>x._id===String(t._id)));
});
test('task create/update maintains comments, checklist and canonical history',async()=>{
 const r=await post('/tasks',{title:'Review retry guard',checklist:['Read diff','Validate evidence']});assert.equal(r.status,200);const id=r.body.data._id;
 const updated=await call('patch','/tasks/'+id,{status:'in_progress',comment:'Started review'});assert.equal(updated.status,200);assert.equal(updated.body.data.comments[0].text,'Started review');assert.equal(updated.body.data.subtasks.length,2);
});
test('incident state transitions require cause and recovery evidence',async()=>{
 let r=await post('/incidents',{title:'Messaging acknowledgements delayed',impact:'Confirmed delayed messages',services:[String(services.mine._id)]});assert.equal(r.status,200);const id=r.body.data._id;
 assert.equal((await post('/incidents/'+id+'/state',{status:'resolved',reason:'skip'})).status,409);
 for(const status of ['triaged','investigating','identified','remediating','monitoring']){r=await post('/incidents/'+id+'/state',{status,reason:'Verified diagnostic evidence'});assert.equal(r.status,200,r.body.message);}
 assert.equal((await post('/incidents/'+id+'/state',{status:'resolved',reason:'Recovered'})).status,400);
 await call('patch','/incidents/'+id,{rootCause:'Provider retry loop'});r=await post('/incidents/'+id+'/state',{status:'resolved',reason:'Recovery verified',evidence:'Provider report confirms delivery'});assert.equal(r.status,200);assert.ok(r.body.data.resolvedAt);
});
test('unassigned incidents are hidden',async()=>{
 const doc=await NvIncident.create({inc_code:'INC-HIDDEN',title:'Private service incident',services:[services.other._id],commander_id:users.outside._id});assert.equal((await get('/incidents/'+doc._id)).status,404);
});
test('trace scope and redaction protect secret values and personal information',async()=>{
 const trace=await NvTrace.create({trace_id:'trace-test-mask',rootService:'Messaging Bridge',status:'error',durationMs:250,logs:[{message:'token=private123 user@example.com Bearer very-secret-value',level:'ERROR'}],spans:[{service:'Messaging Bridge',operation:'retry',attributes:{password:'raw-secret',safe:'visible'}}]});
 const r=await get('/traces/'+trace._id);assert.equal(r.status,200);const body=JSON.stringify(r.body);assert.ok(!body.includes('private123'));assert.ok(!body.includes('user@example.com'));assert.ok(!body.includes('raw-secret'));assert.ok(!body.includes('very-secret-value'));assert.ok(body.includes('visible'));
 const hidden=await NvTrace.create({trace_id:'hidden',rootService:'Other isolated service'});assert.equal((await get('/traces/'+hidden._id)).status,404);
});
test('change draft saves use revisions and invalidate old approval',async()=>{
 let r=await post('/code/changes',{title:'Retry guard',service_id:String(services.mine._id),repo:'novya/platform',branch:'feature/retry-guard'});assert.equal(r.status,200);draft=r.body.data;
 r=await call('patch','/code/changes/'+draft._id,{revision:1,files:[{path:'src/retry.ts',content:'export const retry = 3;'}]});assert.equal(r.status,200);assert.equal(r.body.data.revision,2);draft=r.body.data;
 assert.equal((await call('patch','/code/changes/'+draft._id,{revision:1,title:'Stale'})).status,409);
 assert.equal((await post('/code/changes/'+draft._id+'/review')).status,200);
 r=await post('/code/changes/'+draft._id+'/review',{decision:'approved',revision:2,note:'Reviewed exact revision'},'lead');assert.equal(r.status,200,r.body.message);
 r=await call('patch','/code/changes/'+draft._id,{revision:2,title:'Material revision'});assert.equal(r.body.data.revision,3);assert.equal(r.body.data.status,'draft');assert.equal(r.body.data.review?.revision,undefined);
});
test('self approval and simulated CI outcomes are prohibited',async()=>{
 const own=await NvChangeDraft.create({title:'Lead own change',owner_id:users.lead._id,service_id:services.mine._id,status:'in_review',files:[{path:'a.js',content:'a'}]});
 assert.equal((await post('/code/changes/'+own._id+'/review',{decision:'approved',revision:1,note:'self'},'lead')).status,403);
 assert.equal((await post('/code/changes/'+draft._id+'/checks')).status,503);assert.equal((await get('/code/previews/'+draft._id)).body.data.available,false);
});
test('deployment requests create approval records without executing a deployment',async()=>{
 const before=await NvDeployment.countDocuments();const b={service_id:String(services.mine._id),environment_id:String(envs.mine._id),artifact:'registry/bridge@sha256:test',reason:'Scoped retry guard',rollbackPlan:'Restore previous artifact'};
 assert.equal((await post('/deployments/request',{...b,change_id:draft._id})).status,409);
 const r=await post('/deployments/request',b);assert.equal(r.status,200);assert.equal(r.body.data.status,'pending_approval');assert.equal(await NvDeployment.countDocuments(),before);assert.equal(await NvDeliveryRequest.countDocuments(),1);
 const approval=await NvApproval.findById(r.body.data.approval_id);assert.equal(approval.entityType,'NvDeliveryRequest');
 await decideApproval(approval,{decision:'approve',note:'Exact request reviewed',user:users.lead,req:{user:users.lead},executeNow:false});
 assert.equal((await NvDeliveryRequest.findById(r.body.data._id)).status,'approved');assert.equal(await NvDeployment.countDocuments(),before);
 assert.equal((await post('/deployments/request',{...b,environment_id:String(envs.other._id)})).status,404);
});
test('access requests require expiry, target and explicit delegated approval',async()=>{
 const b={service_id:String(services.mine._id),environment_id:String(envs.mine._id),scope:'read masked diagnostics',reason:'Incident investigation',expiresAt:new Date(Date.now()+3600000).toISOString()};
 assert.equal((await post('/access-requests',{...b,expiresAt:new Date(Date.now()-1000).toISOString()})).status,400);
 const r=await post('/access-requests',b);assert.equal(r.status,200);assert.equal(r.body.data.status,'requested');
 assert.equal((await post('/team/access/'+r.body.data._id+'/decide',{status:'approved',reason:'review'},'lead')).status,403);
 await NvTeamMember.updateOne({_id:members.lead._id},{$set:{'access.permissionsOverride':['devops.approve']}});
 assert.equal((await post('/team/access/'+r.body.data._id+'/decide',{status:'approved',reason:'Purpose verified'},'lead')).status,200);
 const own=await NvAccessRequest.create({...b,request_code:'ACC-SELF',requested_by:users.lead._id});assert.equal((await post('/team/access/'+own._id+'/decide',{status:'approved',reason:'self'},'lead')).status,403);
});
test('team projects and service ownership cannot assign outsiders',async()=>{
 assert.equal((await post('/team/projects',{title:'Bad project',members:[String(users.outside._id)]},'lead')).status,403);
 assert.equal((await post('/team/projects',{title:'Engineering platform',members:[String(users.dev._id)]},'lead')).status,200);
 assert.equal((await post('/team/services',{service_id:String(services.mine._id),primary_id:String(users.outside._id)},'lead')).status,403);
 assert.equal((await post('/team/services',{service_id:String(services.mine._id),primary_id:String(users.dev._id),capacity:80},'lead')).status,200);
});
test('personal assistant folders stay private even from the team lead',async()=>{
 const r=await post('/folders',{name:'My engineering work'});assert.equal(r.status,200);
 const c=await NvConversation.create({conv_code:'DEV-CONV-PRIVATE',owner_id:users.dev._id,title:'Personal reasoning'});assert.equal((await get('/conversations/'+c._id,'lead')).status,404);
 const inv=await post('/investigations',{title:'Scoped engineering analysis'});assert.equal(inv.status,200);assert.equal(inv.body.data.subjectType,'system');
 assert.equal((await get('/investigations/'+inv.body.data._id,'lead')).status,404);
 assert.equal((await call('patch','/investigations/'+inv.body.data._id,{status:'completed',summary:'No issue found'})).status,400);
});
test('Help Center only publishes developer guidance and private feedback requests',async()=>{
 const [article,draftArticle]=await NvArticle.create([{title:'Developer workspace setup',audience:'developers',status:'published',category:'Getting Started'},{title:'Unpublished draft',audience:'developers',status:'draft'}]);
 const list=await get('/help/articles?status=draft');assert.deepEqual(list.body.data.items.map(x=>x.title),['Developer workspace setup']);assert.equal((await get('/help/articles/'+draftArticle._id)).status,404);
 assert.equal((await post('/help/articles/'+article._id+'/feedback',{helpful:true})).status,200);
 assert.equal((await post('/help/requests',{title:'Missing editor guidance',category:'Missing documentation',description:'Please add editor setup instructions'})).status,200);
 assert.equal((await get('/help/requests','other')).body.data.length,0);
});
test('workflow confirm is replay safe and production requests remain pending approval',async()=>{
 const b={key:'request_production',input:{title:'Retry guard rollout',service_id:String(services.mine._id),environment_id:String(envs.mine._id),artifact:'immutable@sha256:123',reason:'Scoped change',rollbackPlan:'Restore old artifact'}};
 const draftRun=await post('/runs',b);assert.equal(draftRun.status,200);const id=draftRun.body.data._id;
 const result=await post('/runs/'+id+'/confirm');assert.equal(result.status,200);assert.equal(result.body.data.status,'awaiting_approval');assert.equal((await post('/runs/'+id+'/confirm')).status,409);
 const approval=await NvApproval.findById(result.body.data.approval_id);await decideApproval(approval,{decision:'approve',user:users.lead,req:{user:users.lead},executeNow:false});
 const completed=await NvWorkflowRun.findById(id);assert.equal(completed.status,'completed');assert.equal(completed.result.created.length,1);assert.match(completed.result.message,/No deployment was executed/);
});
test('engineering action proposals use canonical independent approval and cancellation',async()=>{
 const proposal=await post('/actions',{title:'Review service retry policy',description:'Prepare a scoped engineering proposal'});assert.equal(proposal.status,200);
 const approval=await NvApproval.findById(proposal.body.data.approval_id);assert.equal(approval.entityType,'NvAction');assert.equal(approval.status,'pending');
 assert.equal((await post('/actions/'+proposal.body.data._id+'/approve',{},'dev')).status,403);
 assert.equal((await post('/actions/'+proposal.body.data._id+'/cancel')).status,200);
 assert.equal((await NvApproval.findById(approval._id)).status,'cancelled');
});
test('personal brain refuses secrets, tokens and credentials',async()=>{
 assert.equal((await post('/memory',{title:'Deploy key',content:'password=hunter2'})).status,400);
 assert.equal((await post('/memory',{title:'Token',content:'Bearer abcdefghijklmnop'})).status,400);
 const ok=await post('/memory',{title:'Review style',content:'Prefers short diffs with tests first'});assert.equal(ok.status,200);
 assert.equal((await call('patch','/memory/'+ok.body.data._id,{content:'api_key: AKIAABCDEFGHIJKLMNOP'})).status,400);
});
test('team lead assigns an incident commander only inside the direct team',async()=>{
 const r=await post('/incidents',{title:'Commander test incident',impact:'Verified impact',services:[String(services.mine._id)]});assert.equal(r.status,200);const id=r.body.data._id;
 assert.equal((await call('patch','/incidents/'+id,{commander_id:String(users.lead._id)})).status,403);
 assert.equal((await call('patch','/incidents/'+id,{commander_id:String(users.outside._id)},'lead')).status,403);
 const ok=await call('patch','/incidents/'+id,{commander_id:String(users.other._id),reason:'On call'},'lead');assert.equal(ok.status,200);assert.equal(String(ok.body.data.commander_id),String(users.other._id));
});
