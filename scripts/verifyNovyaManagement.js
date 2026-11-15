import "dotenv/config";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import {NvOrganization,NvOrgActivity} from "../model/novyaOrg.model.js";
import {orgList,orgOverview,orgRecord,managementActivity} from "../controller/novyaManagement.controller.js";
const invoke=(handler,req)=>new Promise((resolve,reject)=>handler(req,{status(){return this;},json:resolve},reject));
try{
 await mongoose.connect(process.env.MONGO_DB_URL,{serverSelectionTimeoutMS:10000});
 const count=await NvOrganization.countDocuments();
 const summary=await invoke(orgOverview,{query:{}});
 assert.equal(summary.data.portfolio.total,count);
 const list=await invoke(orgList,{query:{limit:8}});
 assert.equal(list.meta.total,count);assert.ok(Array.isArray(list.meta.plans));assert.ok(Array.isArray(list.meta.riskDrivers));
 for(const o of list.data){assert.equal(typeof o.memberCount,"number");assert.ok(o.usagePercent===null||Number.isFinite(o.usagePercent));}
 if(list.data[0]){const response=await invoke(orgRecord,{params:{id:String(list.data[0]._id)},query:{}});assert.ok(response.data.organization);assert.ok(Array.isArray(response.data.contracts));}
 for(const key of list.meta.riskDrivers.slice(0,1)){const filtered=await invoke(orgList,{query:{riskDriver:key}});assert.ok(filtered.data.every(o=>o.health.signals.some(s=>s.key===key)));}
 const activity=await invoke(managementActivity,{query:{limit:6}});assert.equal(activity.meta.totalEvents,await NvOrgActivity.countDocuments());assert.equal(typeof activity.meta.today,"number");
 console.log("Verified management overview, organization counts, member and usage metrics, risk-driver filtering, organization record and activity pagination. No database writes.");
}catch(error){console.error(`Management verification failed: ${error.name}: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi,"[redacted]")}`);process.exitCode=1;}finally{await mongoose.disconnect();}
