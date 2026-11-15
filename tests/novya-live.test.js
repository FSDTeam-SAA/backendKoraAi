import test from "node:test";
import assert from "node:assert/strict";
import { channelOverview, summarizeChannels, getSession, organizationLiveDetail, intervene, postTranscript, createSession, listSessions } from "../controller/novyaLive.controller.js";
import { NvLiveSession } from "../model/novyaLive.model.js";
import { NvOrganization } from "../model/novyaOrg.model.js";
import { NvTenantAccess } from "../model/novyaTenantAccess.model.js";
const id="507f1f77bcf86cd799439011", other="507f1f77bcf86cd799439012";
const invoke=(handler,req)=>new Promise((resolve,reject)=>handler(req,{status(){return this;},json:resolve},reject));
const noGrant=t=>t.mock.method(NvTenantAccess,"findOne",()=>({sort(){return this;},lean:async()=>null}));

test("Channel summaries count ongoing sessions from prior months and exclude unfinished durations",async t=>{
 t.mock.method(NvLiveSession,"aggregate",async pipeline=>{
  assert.deepEqual(pipeline[0].$match.$or[1].status.$in,["active","handoff","needs_review"]);
  assert.deepEqual(pipeline[1].$group.avgDuration.$avg.$cond[0].$and[1],{$eq:["$status","completed"]});
  return [{_id:"phone",total:4,active:2,today:1,needsAttention:1,failed:1,avgDuration:60,durationSamples:2,handoffs:2}];
 });
 const rows=await summarizeChannels();const phone=rows.find(c=>c.channel==="phone"),email=rows.find(c=>c.channel==="email");
 assert.equal(phone.active,2);assert.equal(phone.failureRatePct,25);assert.equal(phone.avgDurationSec,60);assert.equal(email.avgDurationSec,null);assert.equal(email.failureRatePct,null);
 const response=await invoke(channelOverview,{});assert.equal(response.data.totals.avgDurationSec,60);assert.equal(response.data.totals.needsAttention,1);
});

test("Private session context and AI notes remain redacted without a tenant grant",async t=>{
 noGrant(t);
 const fixture={_id:id,org_id:{_id:id,name:"Org"},session_code:"LIV-1",transcript:[{text:"private"}],contact:{name:"private"},intent:"private",aiNotes:"private",topic:"private",outcome:"private",provider:{callSid:"private"},intervention:{note:"private"}};
 t.mock.method(NvLiveSession,"findById",()=>({populate(){return this;},then(resolve){return Promise.resolve({...fixture,toObject:()=>({...fixture})}).then(resolve);}}));
 const response=await invoke(getSession,{params:{id},user:{_id:other}});
 for(const key of ["transcript","contact","topic","outcome","intent","aiNotes","provider","intervention"])assert.equal(response.data[key],undefined,key);
 assert.equal(response.data.tenantAccess.allowed,false);
});

test("Organization live view hides team records and rejects a location from another organization",async t=>{
 noGrant(t);
 t.mock.method(NvOrganization,"findById",()=>({select(){return this;},lean:async()=>({_id:id,name:"Org",locations:[{_id:id}],members:[{name:"private"}]})}));
 t.mock.method(NvLiveSession,"find",filter=>{assert.equal(String(filter.org_id),id);return {select(){return this;},populate(){return this;},sort(){return this;},limit(){return this;},lean:async()=>[]};});
 const response=await invoke(organizationLiveDetail,{params:{id},query:{},user:{_id:other}});assert.equal(response.data.members,undefined);assert.equal(response.data.organization.members,undefined);
 await assert.rejects(invoke(organizationLiveDetail,{params:{id},query:{location_id:other},user:{_id:other}}),/Location not found/);
});

test("Interventions reject closed sessions and invalid purposes before writing",async t=>{
 let status="completed";const save=t.mock.fn();
 t.mock.method(NvLiveSession,"findById",async()=>({status,save}));
 for(status of ["completed","failed"])await assert.rejects(invoke(intervene,{params:{id},body:{kind:"end",note:"valid purpose text"}}),/already ended/);
 status="active";
 for(const note of [5,"short","x".repeat(1001)])await assert.rejects(invoke(intervene,{params:{id},body:{kind:"join",note}}),/purpose/);
 assert.equal(save.mock.callCount(),0);
});

test("Agent transcript records reject spoofed speakers and writes to ended sessions",async t=>{
 const req={params:{id},body:{from:"customer",text:"fake customer"}};
 await assert.rejects(invoke(postTranscript,req),/from an agent/);
 await assert.rejects(invoke(postTranscript,{...req,body:{from:"agent",text:" "}}),/Transcript text/);
 t.mock.method(NvLiveSession,"findById",()=>({select:async()=>({org_id:id,status:"completed"})}));
 await assert.rejects(invoke(postTranscript,{...req,body:{from:"agent",text:"valid message"}}),/already ended/);
});

test("Session creation validates location ownership",async t=>{
 t.mock.method(NvOrganization,"exists",async filter=>{assert.equal(filter["locations._id"],other);return null;});
 const create=t.mock.method(NvLiveSession,"create",()=>{throw new Error("Must not write");});
 await assert.rejects(invoke(createSession,{body:{org_id:id,location_id:other,channel:"phone"}}),/does not belong/);
 assert.equal(create.mock.callCount(),0);
});

test("Attention filters preserve text search and paging and select only public metadata",async t=>{
 const fixture={session_code:"LIV-1"};
 t.mock.method(NvLiveSession,"find",filter=>{
  assert.equal(filter.$or.length,1);assert.deepEqual(filter.$and[0].$or[0],{status:"needs_review"});
  return {sort(value){assert.deepEqual(value,{startedAt:1});return this;},skip(value){assert.equal(value,12);return this;},limit(value){assert.equal(value,12);return this;},select(value){assert.ok(!value.includes("contact"));assert.ok(!value.includes("transcript"));return this;},populate(){return this;},lean:async()=>[fixture]};
 });
 t.mock.method(NvLiveSession,"countDocuments",async()=>1);
 const response=await invoke(listSessions,{query:{q:"LIV",attention:"true",page:"2",limit:"12",sortDir:"asc"}});
 assert.equal(response.meta.page,2);assert.equal(response.data[0].session_code,"LIV-1");
});
