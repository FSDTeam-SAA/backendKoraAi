import AppError from '../errors/AppError.js';
import {NvTeamMember} from '../model/novyaTeam.model.js';
import {assertPermission} from './novyaPermissions.js';
// A dashboard page fires several requests at once and each one needs the caller's staff record.
// Share one lookup per user for a few seconds; every caller gets its own copy.
const STAFF_TTL_MS=5000,staffCache=new Map();
export const clearStaffContext=userId=>userId==null?staffCache.clear():staffCache.delete(String(userId));
const loadStaff=user=>{
 const key=String(user._id),hit=staffCache.get(key);
 if(hit&&Date.now()-hit.at<STAFF_TTL_MS)return hit.promise;
 const promise=NvTeamMember.findOne({user_id:user._id}).populate('role_id','name slug permissions').lean();
 staffCache.set(key,{at:Date.now(),promise});promise.catch(()=>staffCache.delete(key));
 if(staffCache.size>5000)staffCache.delete(staffCache.keys().next().value);
 return promise;
};
export async function staffContext(user){
 const found=await loadStaff(user),m=found&&structuredClone(found);
 if(!m||!['active','on_leave'].includes(m.status))throw new AppError(403,'Active staff membership required');return m;
}
export async function directTeam(user,permission){
 await assertPermission(user,permission);const me=await staffContext(user);
 return NvTeamMember.find({manager_id:me._id,status:{$in:['active','on_leave']}}).select('user_id name title').lean();
}
export async function permittedStaffIds(user,permission){
 const members=await directTeam(user,permission);return [user._id,...members.map(m=>m.user_id).filter(Boolean)];
}
