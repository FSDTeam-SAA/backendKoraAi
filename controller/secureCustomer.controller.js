import mongoose from 'mongoose';
import Customer from '../model/customer.model.js';
import Appointment from '../model/appointment.model.js';
import Accounting from '../model/accounting.model.js';
import AppError from '../errors/AppError.js';
import catchAsync from '../utils/catchAsync.js';
import sendResponse from '../utils/sendResponse.js';
import {customerScope} from '../utils/novyaTenancy.js';
const escape=s=>String(s).slice(0,200).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
const fields=['name','email','phone','firstName','lastName','notes','tags','preferences','marketingConsent','location'];
const clean=body=>Object.fromEntries(fields.filter(k=>body[k]!==undefined).map(k=>[k,body[k]]));
const reply=(res,data,message='Customer fetched',statusCode=200,meta)=>sendResponse(res,{statusCode,success:true,message,data,meta});
async function scope(req,write=false){return customerScope(req,write);}
async function record(req,write=false){
 if(!mongoose.Types.ObjectId.isValid(req.params.id))throw new AppError(400,'Invalid customer ID');
 const c=await Customer.findOne({_id:req.params.id,...await scope(req,write)});
 if(!c)throw new AppError(404,'Customer not found');return c;
}
async function validateEmail(email,filter,id){
 if(email&&await Customer.exists({...filter,email:String(email).toLowerCase().trim(),...(id?{_id:{$ne:id}}:{})}))throw new AppError(409,'Customer email already exists in this organization');
}
export const createCustomer=catchAsync(async(req,res)=>{
 const filter=await scope(req,true),body=clean(req.body);
 if(!body.name?.trim())throw new AppError(400,'Customer name is required');
 if(body.email)body.email=String(body.email).toLowerCase().trim();
 await validateEmail(body.email,filter);
 const c=await Customer.create({...body,...filter});reply(res,c,'Customer created',201);
});
export const getAllCustomers=catchAsync(async(req,res)=>{
 const filter=await scope(req);
 if(req.query.status)filter.status=req.query.status;
 if(req.query.search)filter.$or=['name','email','phone'].map(k=>({[k]:{$regex:escape(req.query.search),$options:'i'}}));
 const page=Math.max(1,Number.parseInt(req.query.page)||1),limit=Math.min(100,Math.max(1,Number.parseInt(req.query.limit)||10));
 const [data,total]=await Promise.all([Customer.find(filter).sort({createdAt:-1}).skip((page-1)*limit).limit(limit),Customer.countDocuments(filter)]);
 reply(res,data,'Customers fetched',200,{total,page,limit,totalPages:Math.ceil(total/limit)});
});
export const getCustomerById=catchAsync(async(req,res)=>reply(res,await record(req)));
export const updateCustomer=catchAsync(async(req,res)=>{
 const c=await record(req,true),body=clean(req.body);
 if(body.email)body.email=String(body.email).toLowerCase().trim();
 await validateEmail(body.email,await scope(req,true),c._id);
 c.set(body);await c.save();reply(res,c,'Customer updated');
});
export const deleteCustomer=catchAsync(async(req,res)=>{
 const c=await record(req,true);c.status='inactive';await c.save();reply(res,{_id:c._id,status:c.status},'Customer archived; history retained');
});
export const getCustomerHistory=catchAsync(async(req,res)=>{
 const c=await record(req);
 const [appointments,invoices]=await Promise.all([Appointment.find({customer:c._id}).populate('employee','name').sort({appointmentDate:-1}).limit(100),Accounting.find({customer_id:c._id,owner_id:c.owner_id}).sort({createdAt:-1}).limit(100)]);
 reply(res,{customer:c,appointments:{total:appointments.length,items:appointments},invoices:{total:invoices.length,items:invoices}},'Customer history');
});
export const searchCustomers=catchAsync(async(req,res)=>{
 if(String(req.query.q||'').trim().length<2)throw new AppError(400,'Search needs at least two characters');
 reply(res,await Customer.find({...await scope(req),$or:['name','email','phone'].map(k=>({[k]:{$regex:escape(req.query.q),$options:'i'}}))}).limit(10),'Customer search');
});
export const getCustomerStats=catchAsync(async(req,res)=>{
 const base=await scope(req);
 const [totalCustomers,activeCustomers,newCustomers]=await Promise.all([Customer.countDocuments(base),Customer.countDocuments({...base,status:'active'}),Customer.countDocuments({...base,createdAt:{$gte:new Date(Date.now()-30*86400000)}})]);
 reply(res,{totalCustomers,activeCustomers,newCustomers},'Customer stats');
});
export const importCustomers=catchAsync(async(req,res)=>{
 const filter=await scope(req,true);
 if(!Array.isArray(req.body.customers)||!req.body.customers.length||req.body.customers.length>100)throw new AppError(400,'Import between 1 and 100 customers');
 const imported=[],skipped=[];
 for(const [index,item]of req.body.customers.entries()){
  const body=clean(item);
  if(!body.name?.trim()){skipped.push({index,reason:'Missing name'});continue;}
  if(body.email)body.email=String(body.email).toLowerCase().trim();
  if(body.email&&await Customer.exists({...filter,email:body.email})){skipped.push({index,reason:'Duplicate email'});continue;}
  imported.push(await Customer.create({...body,...filter}));
 }
 reply(res,{imported:imported.length,totalReceived:req.body.customers.length,skipped,customers:imported},'Import completed',201);
});
