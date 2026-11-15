import express from 'express';import crypto from 'node:crypto';
import User from '../model/user.model.js';import {NvTeamMember} from '../model/novyaTeam.model.js';
import {requireFreshAuth} from '../middleware/freshAuth.js';
import {base32,encryptMfa,decryptMfa,totpCounter} from '../utils/novyaMfa.js';
import AppError from '../errors/AppError.js';import catchAsync from '../utils/catchAsync.js';import {logAudit} from '../utils/novyaHelpers.js';
const r=express.Router();r.use(requireFreshAuth);
r.post('/setup',catchAsync(async(req,res)=>{
 const u=await User.findById(req.user._id);if(u.mfa.enabled)throw new AppError(409,'MFA already enabled');
 const secret=crypto.randomBytes(20);u.mfa.pendingSecret=encryptMfa(secret);u.mfa.pendingExpiresAt=new Date(Date.now()+15*60000);await u.save();const encoded=base32(secret);
 res.json({success:true,data:{secret:encoded,uri:`otpauth://totp/NOVYA:${encodeURIComponent(u.email)}?secret=${encoded}&issuer=NOVYA&algorithm=SHA1&digits=6&period=30`}});
}));
r.post('/confirm',catchAsync(async(req,res)=>{
 const u=await User.findById(req.user._id).select('+mfa.pendingSecret');if(!u.mfa.pendingSecret||u.mfa.pendingExpiresAt<=new Date())throw new AppError(409,'MFA setup expired');
 const counter=totpCounter(decryptMfa(u.mfa.pendingSecret),req.body.code);if(counter===null)throw new AppError(401,'Invalid second factor');
 u.mfa.secret=u.mfa.pendingSecret;u.mfa.pendingSecret=undefined;u.mfa.enabled=true;u.mfa.verifiedAt=new Date();u.mfa.lastCounter=counter;u.tokenVersion++;await u.save();await NvTeamMember.updateOne({user_id:u._id},{$set:{'access.twoFactor':true}});await logAudit(req,{action:'Second factor enabled',category:'security',entityType:'User',entityId:u._id});res.json({success:true,message:'MFA enabled; sign in again with a fresh code'});
}));
r.post('/disable',catchAsync(async(req,res)=>{
 const u=await User.findById(req.user._id).select('+mfa.secret');if(!u.mfa.enabled)throw new AppError(409,'MFA not enabled');const counter=totpCounter(decryptMfa(u.mfa.secret),req.body.code,u.mfa.lastCounter);if(counter===null)throw new AppError(401,'Fresh second factor required');
 u.mfa.enabled=false;u.mfa.secret=undefined;u.tokenVersion++;await u.save();await NvTeamMember.updateOne({user_id:u._id},{$set:{'access.twoFactor':false}});await logAudit(req,{action:'Second factor disabled',category:'security',entityType:'User',entityId:u._id});res.json({success:true,message:'MFA disabled; sessions revoked'});
}));export default r;
