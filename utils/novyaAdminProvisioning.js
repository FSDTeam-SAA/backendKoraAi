import mongoose from 'mongoose';
import User from '../model/user.model.js';
import {NvRole,NvTeamMember} from '../model/novyaTeam.model.js';
import {NvAudit} from '../model/novyaSettings.model.js';
import AppError from '../errors/AppError.js';

export async function provisionPlatformAdmin({name,email,password},{apply=false}={}){
 email=String(email||'').trim().toLowerCase();name=String(name||'NOVYA Platform Admin').trim();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!name||typeof password!=='string'||password.length<8)throw new AppError(400,'Name, valid email and a password of at least eight characters are required');
 if(await User.exists({email}))throw new AppError(409,'Account already exists; no credentials or permissions were changed');
 if(!apply)return{status:'ready_to_create',email,name,role:'Platform Admin',permissions:['*']};
 const session=await mongoose.startSession();let result;
 try{await session.withTransaction(async()=>{
  if(await User.exists({email}).session(session))throw new AppError(409,'Account already exists; no credentials or permissions were changed');
  let role=await NvRole.findOne({$or:[{slug:'platform_admin'},{name:'Platform Admin'}]}).session(session);
  if(role&&!role.permissions.includes('*')){
   role=await NvRole.findOne({slug:'platform_admin_full'}).session(session);
   if(role&&!role.permissions.includes('*'))throw new AppError(409,'Existing administrator role has custom permissions; no existing role was modified');
   if(!role)[role]=await NvRole.create([{name:'Platform Admin (Full)',slug:'platform_admin_full',permissions:['*'],isSystem:true,level:100}],{session});
  }
  if(!role)[role]=await NvRole.create([{name:'Platform Admin',slug:'platform_admin',permissions:['*'],isSystem:true,level:100}],{session});
  const[user]=await User.create([{name,email,password,role:'admin',isBlocked:false,verificationInfo:{verified:true}}],{session});
  const[member]=await NvTeamMember.create([{member_code:`ADM-${user._id}`,user_id:user._id,name,email,role_id:role._id,status:'active'}],{session});
  await NvAudit.create([{actorName:'User-authorized account provisioning',action:'New Platform Admin account created',category:'access',entityType:'NvTeamMember',entityId:member._id,entityName:name,after:{user_id:user._id,role_id:role._id,status:'active'},meta:{source:'explicit_new_admin_account_request',email,permissions:['*']}}],{session});
  result={status:'created',email,userId:user._id,memberId:member._id,role:role.name};
 });return result;}finally{await session.endSession();}
}
