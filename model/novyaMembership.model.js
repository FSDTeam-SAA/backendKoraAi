import { model,oid } from '../utils/novyaModel.js';
export const NvMembership = model('NvMembership',{
  user_id:oid('User',{required:true,index:true}), org_id:oid('NvOrganization',{required:true,index:true}),
  role:{type:String,enum:['owner','manager','employee','front_desk','billing'],default:'employee'},
  status:{type:String,enum:['invited','active','revoked'],default:'invited'},
  permissions:[String],locationIds:[String],expiresAt:Date,invitedBy:oid('User'),
},{indexes:[[{user_id:1,org_id:1},{unique:true}]]});
