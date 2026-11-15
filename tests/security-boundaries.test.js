import test from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import User from '../model/user.model.js';
import Customer from '../model/customer.model.js';
import {NvTask} from '../model/novyaOps.model.js';
import {NvTeamMember} from '../model/novyaTeam.model.js';
import {assertPermission} from '../utils/novyaPermissions.js';
import {protect} from '../middleware/auth.middleware.js';
import {getCustomerById} from '../controller/customer.controller.js';
import {taskList} from '../controller/novyaOps.controller.js';
const id='507f1f77bcf86cd799439011',other='507f1f77bcf86cd799439012';
const invoke=(handler,req)=>new Promise((resolve,reject)=>handler(req,{status(){return this},json:resolve},reject));
test('blocks persist and OTPs are hashed, expiring and attempt-bounded',()=>{
 const u=new User({name:'Test',email:'test@example.invalid',password:'example-password',isBlocked:true});
 assert.equal(u.toObject().isBlocked,true);u.setOTP('123456');assert.notEqual(u.otp.code,'123456');assert.equal(u.isOTPValid('123456'),true);assert.equal(u.isOTPValid('654321'),false);u.otp.attempts=5;assert.equal(u.isOTPValid('123456'),false);
 u.setResetPasswordOTP('123456');u.resetPasswordOtp.expiresAt=new Date(0);assert.equal(u.isResetPasswordOTPValid('123456'),false);
});
test('revoked token versions fail before protected handlers',async t=>{
 const previous=process.env.JWT_ACCESS_SECRET;process.env.JWT_ACCESS_SECRET='isolated-test-secret';
 t.mock.method(User,'findById',async()=>({_id:id,tokenVersion:2,isBlocked:false}));
 try{const token=jwt.sign({_id:id,tokenVersion:1},process.env.JWT_ACCESS_SECRET);await assert.rejects(invoke(protect,{headers:{authorization:`Bearer ${token}`}}),/revoked/);}finally{if(previous===undefined)delete process.env.JWT_ACCESS_SECRET;else process.env.JWT_ACCESS_SECRET=previous;}
});
test('missing staff role fails closed without explicit bootstrap identity',async t=>{
 t.mock.method(NvTeamMember,'findOne',()=>({populate:()=>({lean:async()=>null})}));
 await assert.rejects(assertPermission({_id:id},'finance.write'),/staff role/);
});
test('customer details query always includes the requesting owner',async t=>{
 t.mock.method(Customer,'findOne',async filter=>{assert.equal(String(filter.owner_id),id);assert.equal(filter._id,other);return null;});
 await assert.rejects(invoke(getCustomerById,{params:{id:other},user:{_id:id,role:'business_owner'}}),/not found/);
});
test('task query filters cannot overwrite personal authorization scope',async t=>{
 t.mock.method(NvTeamMember,'findOne',()=>({populate:()=>({lean:async()=>({status:'active',role_id:{permissions:[]}})})}));
 t.mock.method(NvTask,'find',filter=>{assert.deepEqual(filter,{$and:[{assignee_id:id},{assignee_id:other}]});return{sort(){return this},skip(){return this},limit(){return this},populate(){return this},lean:async()=>[]}});
 t.mock.method(NvTask,'countDocuments',async()=>0);
 const out=await invoke(taskList,{query:{assignee_id:other},user:{_id:id,role:'admin'}});assert.deepEqual(out.data,[]);
});
