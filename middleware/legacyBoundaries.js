import AppError from '../errors/AppError.js';import catchAsync from '../utils/catchAsync.js';
import Employee from '../model/employee.model.js';import Accounting from '../model/accounting.model.js';import Lead from '../model/lead.model.js';import Customer from '../model/customer.model.js';
import {assertPermission} from '../utils/novyaPermissions.js';
// The router decodes :id, so the guards must test the decoded segment too.
const idSegment=req=>{try{return decodeURIComponent(req.path.split('/')[1]||'');}catch{return '';}};
export const legacyAdminBoundary=catchAsync(async(req,_res,next)=>{if(req.user.role==='admin')await assertPermission(req.user,'platform.administer');next();});
export const legacyOwnerEmployee=catchAsync(async(req,_res,next)=>{
 if(!['business_owner','employee'].includes(req.user.role))throw new AppError(403,'Use governed staff or tenant-access APIs');next();
});
export const legacyEmployeeRecord=catchAsync(async(req,_res,next)=>{
 const id=idSegment(req);if(!/^[a-f\d]{24}$/i.test(id||''))return next();
 const filter=req.user.role==='business_owner'?{owner_id:req.user._id}:req.user.role==='employee'?{userId:req.user._id}:null;
 if(!filter||!await Employee.exists({_id:id,...filter}))throw new AppError(404,'Employee not found');next();
});
export const legacyAccounting=catchAsync(async(req,_res,next)=>{
 if(req.user.role!=='business_owner')throw new AppError(403,'Operational finance requires owner scope');
 const id=idSegment(req);if(/^[a-f\d]{24}$/i.test(id||'')&&!await Accounting.exists({_id:id,owner_id:req.user._id}))throw new AppError(404,'Invoice not found');
 // PATCH /:id/pay is the audited cash settlement (fresh sign-in, receipt, exact amount); see recordPayment.
 if(req.method!=='GET'&&!/^\/[a-f\d]{24}\/pay\/?$/i.test(req.path)){
  if(req.body?.owner_id&&String(req.body?.owner_id)!==String(req.user._id))throw new AppError(403,'Owner cannot be changed');
  if(req.body?.customer_id&&!await Customer.exists({_id:req.body?.customer_id,owner_id:req.user._id}))throw new AppError(404,'Customer not found');
  if(req.body?.status&&req.body?.status!=='pending')throw new AppError(409,'Financial settlement state is provider-owned');
 }
 next();
});
export const legacySales=catchAsync(async(req,_res,next)=>{
 if(req.user.role==='admin'){await assertPermission(req.user,'platform.administer');return next();}
 if(req.user.role!=='sale_partner')throw new AppError(403,'Assigned sales scope required');
 const id=idSegment(req);if(/^[a-f\d]{24}$/i.test(id||'')&&!await Lead.exists({_id:id,owner_id:req.user._id,org_id:null}))throw new AppError(404,'Assigned lead not found');
 if(req.method!=='GET'&&(req.body?.owner_id||req.body?.territory_id))throw new AppError(403,'Assignment changes require delegated leadership');next();
});
