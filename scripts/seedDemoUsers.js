import 'dotenv/config';
import mongoose from 'mongoose';
import {randomBytes} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import User from '../model/user.model.js';

// Inserts only these five User documents. Existing accounts are never changed.
const profiles = [
 {name:'Demo Sales Partner',email:'demo.partner@novya.example.test',role:'sale_partner',phoneNumber:'+8801700000101'},
 {name:'Demo Studio Owner',email:'demo.owner.one@novya.example.test',role:'business_owner',phoneNumber:'+8801700000102',businessName:'Demo Studio One',parent:0},
 {name:'Demo Clinic Owner',email:'demo.owner.two@novya.example.test',role:'business_owner',phoneNumber:'+8801700000103',businessName:'Demo Studio Two',parent:0},
 {name:'Demo Studio Employee',email:'demo.employee.one@novya.example.test',role:'employee',phoneNumber:'+8801700000104',parent:1},
 {name:'Demo Clinic Employee',email:'demo.employee.two@novya.example.test',role:'employee',phoneNumber:'+8801700000105',parent:2},
];
const credentialsPath=new URL('../.env.demo-users.local',import.meta.url);
const filter={email:{$in:profiles.map(profile=>profile.email)}};
const apply=process.argv.includes('--apply');
try {
 if(!process.env.MONGO_DB_URL)throw new Error('MONGO_DB_URL is not configured');
 if(apply&&process.env.NODE_ENV==='production')throw new Error('This development seed does not write to production');
 await mongoose.connect(process.env.MONGO_DB_URL,{serverSelectionTimeoutMS:10000});
 const existing=await User.find(filter).select('_id name email role addedBy businessOwnerId').lean();
 for(const record of existing) {
  const profile=profiles.find(profile=>profile.email===record.email);
  if(record.name!==profile.name||record.role!==profile.role)throw new Error('A demo email is already used by a different account; no existing accounts will be overwritten');
 }
 const before=await User.countDocuments();
 if(!apply) {
  for(const {parent,...profile} of profiles)await new User({...profile,password:'Validation-only-A1!',verificationInfo:{verified:true}}).validate();
  console.log(JSON.stringify({mode:'inspect',database:mongoose.connection.name,totalUsers:before,existingDemoUsers:existing.length,toCreate:5-existing.length,profiles:profiles.map(({name,email,role})=>({name,email,role}))},null,2));
 }else {
  let credentialText='';try{credentialText=await readFile(credentialsPath,'utf8');}catch(error){if(error.code!=='ENOENT')throw error;}
  if(!credentialText)credentialText='# Local demo credentials. Do not commit or share publicly.\n';
  const created=[];const resolved=[];
  for(const [index,{parent,...profile}] of profiles.entries()) {
   let record=existing.find(user=>user.email===profile.email);
   const parentId=parent===undefined?null:resolved[parent]._id;
   if(record) {
    if(parentId&&String(record.addedBy)!==String(parentId))throw new Error('Existing demo account has an unexpected parent');
    if(profile.role==='employee'&&String(record.businessOwnerId)!==String(parentId))throw new Error('Existing demo employee has an unexpected owner');
   } else {
    const password=`${randomBytes(18).toString('base64url')}Aa1!`;
    const doc=new User({...profile,password,addedBy:parentId,...(profile.role==='employee'?{businessOwnerId:parentId,jobTitle:'Demo team member',shiftStartTime:'09:00 AM',shiftEndTime:'06:00 PM'}:{}),timezone:'Asia/Dhaka',bio:'Synthetic demo account for dashboard development.',verificationInfo:{verified:true}});
    await doc.validate();
    // Keep credentials before saving so an interrupted run cannot lose the new password.
    credentialText+=`\nDEMO_USER_${index+1}_EMAIL=${profile.email}\nDEMO_USER_${index+1}_ROLE=${profile.role}\nDEMO_USER_${index+1}_PASSWORD=${password}\n`;
    await writeFile(credentialsPath,credentialText,{mode:0o600});
    await doc.save();
    const persisted=await User.findById(doc._id).select('+password');
    if(persisted.password===password||!await persisted.comparePassword(password))throw new Error('Password hashing verification failed');
    record=doc.toObject();created.push(profile.email);
   }
   resolved.push(record);
  }
  const actual=await User.find(filter).select('_id name email role addedBy businessOwnerId verificationInfo').lean();
  if(actual.length!==5)throw new Error('Expected exactly five demo User records');
  console.log(JSON.stringify({database:mongoose.connection.name,created:created.length,demoUsers:actual.length,totalUsersBefore:before,totalUsersAfter:await User.countDocuments(),roles:actual.reduce((counts,user)=>(counts[user.role]=(counts[user.role]||0)+1,counts),{}),users:actual,credentialsFile:'.env.demo-users.local'},null,2));
 }
}catch(error){console.error(`Demo user seed failed: ${error.name}: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi,'[redacted]')}`);process.exitCode=1;}finally{await mongoose.disconnect();}
