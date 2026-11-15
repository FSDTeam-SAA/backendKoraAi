import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import User from '../model/user.model.js';
import {NvRole,NvTeamMember} from '../model/novyaTeam.model.js';
import {NvAudit} from '../model/novyaSettings.model.js';
import {restoreLegacyAdmin} from '../utils/novyaAdminMigration.js';
import {assertPermission} from '../utils/novyaPermissions.js';
let db;
before(async()=>{db=await MongoMemoryReplSet.create({replSet:{count:1}});await mongoose.connect(db.getUri());for(const Model of[User,NvRole,NvTeamMember,NvAudit])await Model.init();});
after(async()=>{await mongoose.disconnect();await db?.stop();});
const user=(name,extra={})=>User.create({name,email:`${name}@example.invalid`,password:'Acceptance-Aa1!',role:'admin',verificationInfo:{verified:true},...extra});
const options={apply:true,reason:'Restore the existing administrator role after explicit account review'};
test('migration refuses ordinary, blocked and unverified accounts',async()=>{
 for(const[name,extra]of[['owner',{role:'business_owner'}],['blocked',{isBlocked:true}],['unverified',{verificationInfo:{verified:false}}]]){const u=await user(name,extra);await assert.rejects(restoreLegacyAdmin(u.email,options),/existing verified, unblocked/);}
 assert.equal(await NvTeamMember.countDocuments(),0);
});
test('review is read-only; explicit migration restores role atomically and preserves credentials',async()=>{
 const u=await user('legacy-admin',{tokenVersion:7}),before=await User.findById(u._id).select('+password');
 assert.equal((await restoreLegacyAdmin(u.email)).status,'migration_required');assert.equal(await NvTeamMember.countDocuments({user_id:u._id}),0);
 const result=await restoreLegacyAdmin(u.email,options);assert.equal(result.status,'restored');await assertPermission(u,'platform.administer');
 const after=await User.findById(u._id).select('+password');assert.equal(after.password,before.password);assert.equal(after.tokenVersion,7);
 assert.equal(await NvAudit.countDocuments({entityId:result.memberId}),1);
 assert.equal((await restoreLegacyAdmin(u.email,options)).status,'already_configured');assert.equal(await NvAudit.countDocuments({entityId:result.memberId}),1);
});
test('migration cannot elevate or reactivate an explicit staff mapping',async()=>{
 const u=await user('specialist'),role=await NvRole.create({name:'Developer',slug:'developer',permissions:['devops.read']});
 await NvTeamMember.create({user_id:u._id,name:u.name,email:u.email,role_id:role._id,status:'active',member_code:'NOV-SPECIALIST'});
 await assert.rejects(restoreLegacyAdmin(u.email,options),/will not replace/);await assert.rejects(assertPermission(u,'platform.administer'),/Missing permission/);
});
test('failed audit rolls back the privilege mapping',async t=>{
 const u=await user('audit-failure');t.mock.method(NvAudit,'create',async()=>{throw new Error('Audit unavailable');});
 await assert.rejects(restoreLegacyAdmin(u.email,options),/Audit unavailable/);assert.equal(await NvTeamMember.countDocuments({user_id:u._id}),0);
});
