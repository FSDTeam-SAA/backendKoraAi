import AppError from '../errors/AppError.js';
import {NvTeamMember} from '../model/novyaTeam.model.js';
import {assertPermission} from './novyaPermissions.js';
export async function staffContext(user){
 const m=await NvTeamMember.findOne({user_id:user._id}).populate('role_id','name slug permissions').lean();
 if(!m||!['active','on_leave'].includes(m.status))throw new AppError(403,'Active staff membership required');return m;
}
export async function directTeam(user,permission){
 await assertPermission(user,permission);const me=await staffContext(user);
 return NvTeamMember.find({manager_id:me._id,status:{$in:['active','on_leave']}}).select('user_id name title').lean();
}
export async function permittedStaffIds(user,permission){
 const members=await directTeam(user,permission);return [user._id,...members.map(m=>m.user_id).filter(Boolean)];
}
