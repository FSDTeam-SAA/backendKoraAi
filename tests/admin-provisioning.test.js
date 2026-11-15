import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import User from '../model/user.model.js';
import {NvRole,NvTeamMember} from '../model/novyaTeam.model.js';
import {NvAudit} from '../model/novyaSettings.model.js';
import {provisionPlatformAdmin} from '../utils/novyaAdminProvisioning.js';
import {assertPermission} from '../utils/novyaPermissions.js';
let db;
before(async()=>{db=await MongoMemoryReplSet.create({replSet:{count:1}});await mongoose.connect(db.getUri());for(const Model of[User,NvRole,NvTeamMember,NvAudit])await Model.init();});
after(async()=>{await mongoose.disconnect();await db?.stop();});
const details=email=>({name:'Test Platform Admin',email,password:'Acceptance-Aa1!'});
test('dry-run does not create accounts, roles or audit records',async()=>{
 assert.equal((await provisionPlatformAdmin(details('review@example.invalid'))).status,'ready_to_create');assert.equal(await User.countDocuments(),0);assert.equal(await NvRole.countDocuments(),0);
});
test('explicit provisioning creates a verified administrator with hashed credentials and audit evidence',async()=>{
 const data=details('new-admin@example.invalid'),result=await provisionPlatformAdmin(data,{apply:true});const user=await User.findById(result.userId).select('+password');
 assert.equal(user.role,'admin');assert.equal(user.verificationInfo.verified,true);assert.notEqual(user.password,data.password);assert.equal(await user.comparePassword(data.password),true);await assertPermission(user,'platform.administer');assert.equal(await NvAudit.countDocuments({entityId:result.memberId}),1);
});
test('duplicate requests never overwrite an existing account password or mapping',async()=>{
 const existing=await User.findOne({email:'new-admin@example.invalid'}).select('+password');await assert.rejects(provisionPlatformAdmin({...details(existing.email),password:'Different-Aa1!'},{apply:true}),/already exists/);const after=await User.findById(existing._id).select('+password');assert.equal(after.password,existing.password);assert.equal(await NvTeamMember.countDocuments({user_id:existing._id}),1);
});
test('failure to persist audit rolls back the new user and member',async t=>{
 t.mock.method(NvAudit,'create',async()=>{throw new Error('Audit unavailable');});await assert.rejects(provisionPlatformAdmin(details('rollback@example.invalid'),{apply:true}),/Audit unavailable/);assert.equal(await User.countDocuments({email:'rollback@example.invalid'}),0);assert.equal(await NvTeamMember.countDocuments({email:'rollback@example.invalid'}),0);
});
