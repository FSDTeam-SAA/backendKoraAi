import { model,oid } from "../utils/novyaModel.js";
export const NvTenantAccess = model("NvTenantAccess",{
  org_id:oid("NvOrganization",{required:true,index:true}),
  actor_id:oid("User",{required:true,index:true}),
  purpose:{type:String,required:true},
  scope:{type:String,enum:["live.read","live.intervene","customer.read","customer.write"],default:"live.read"},
  durationMinutes:{type:Number,min:5,max:240,default:30},
  status:{type:String,enum:["pending","active","rejected","revoked"],default:"pending",index:true},
  expiresAt:Date,approvedBy:oid("User"),approvedAt:Date,
  approval_id:oid("NvApproval"),revokedBy:oid("User"),revokedAt:Date,
},{indexes:[[{org_id:1,actor_id:1,status:1,expiresAt:1}]]});
