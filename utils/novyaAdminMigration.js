import mongoose from 'mongoose';
import User from '../model/user.model.js';
import {NvRole,NvTeamMember} from '../model/novyaTeam.model.js';
import {NvAudit} from '../model/novyaSettings.model.js';
import AppError from '../errors/AppError.js';

// Explicit migration of a pre-existing legacy administrator; never a login fallback.
export async function restoreLegacyAdmin(email,{apply=false,reason}={}){
 if(typeof email!=='string'||!email.trim())throw new AppError(400,'An exact administrator email is required');
 const user=await User.findOne({email:email.trim().toLowerCase()});
 if(!user||user.role!=='admin'||user.isBlocked||!user.verificationInfo?.verified)throw new AppError(403,'Only an existing verified, unblocked legacy administrator can be migrated');
 const existing=await NvTeamMember.findOne({user_id:user._id}).populate('role_id');
 if(existing){
  if(existing.status==='active'&&existing.role_id?.permissions?.includes('*'))return{status:'already_configured',userId:user._id,memberId:existing._id};
  throw new AppError(409,'An explicit staff mapping already exists; migration will not replace its permissions or reactivate it');
 }
 if(!apply)return{status:'migration_required',userId:user._id,targetRole:'platform_admin'};
 if(typeof reason!=='string'||reason.trim().length<10)throw new AppError(400,'An explicit migration reason is required');
 const session=await mongoose.startSession();let result;
 try{await session.withTransaction(async()=>{
  const member=await NvTeamMember.findOne({user_id:user._id}).session(session);
  if(member)throw new AppError(409,'Staff mapping changed during review; inspect it again');
  const role=await NvRole.findOneAndUpdate({slug:'platform_admin'},{$setOnInsert:{name:'Platform Admin',slug:'platform_admin',description:'NOVYA platform administrator',permissions:['*'],isSystem:true,level:100}},{upsert:true,returnDocument: 'after',session});
  if(!role.permissions.includes('*'))throw new AppError(409,'Existing platform role has custom permissions; migration will not overwrite it');
  const [created]=await NvTeamMember.create([{member_code:`ADM-${user._id}`,user_id:user._id,name:user.name,email:user.email,role_id:role._id,status:'active'}],{session});
  await NvAudit.create([{actor_id:user._id,actorName:user.name,action:'Existing legacy administrator mapped to platform role',category:'access',entityType:'NvTeamMember',entityId:created._id,entityName:user.name,before:{legacyRole:'admin',staffMapping:null},after:{role_id:role._id,status:'active'},meta:{reason:reason.trim(),source:'explicit_legacy_admin_migration'}}],{session});
  result={status:'restored',userId:user._id,memberId:created._id};
 });return result;}finally{await session.endSession();}
}
