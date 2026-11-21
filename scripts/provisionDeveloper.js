// Creates a scoped Developer login without emailing anyone or changing existing accounts.
// Inspect: node scripts/provisionDeveloper.js
// Create:  node scripts/provisionDeveloper.js --apply
import 'dotenv/config';
import mongoose from 'mongoose';
import { randomBytes } from 'node:crypto';
import { writeFile, readFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import axios from 'axios';
import User from '../model/user.model.js';
import { NvRole, NvTeamMember } from '../model/novyaTeam.model.js';
import { roleCatalog } from '../utils/novyaRoleCatalog.js';

const apply=process.argv.includes('--apply');
const option=(key,fallback)=>{const i=process.argv.indexOf(key);return i>=0?process.argv[i+1]:fallback;};
const name=option('--name','Developer');
let email=option('--email','developer@novya.example.test');
try {
 if(!process.env.MONGO_DB_URL)throw new Error('MONGO_DB_URL is not configured');
 await mongoose.connect(process.env.MONGO_DB_URL,{serverSelectionTimeoutMS:15000});
 const existing=await User.exists({email});
 if(!apply){console.log(JSON.stringify({mode:'inspect',email,exists:Boolean(existing),role:'developer'}));}
 else {
  if(existing)email='developer.'+randomBytes(3).toString('hex')+'@novya.example.test';
  let role=await NvRole.findOne({slug:'developer'});
  if(!role)role=await NvRole.create({...roleCatalog.developer,slug:'developer',isSystem:true});
  const password='Dev!'+randomBytes(15).toString('base64url')+'9a';
  const user=await User.create({name,email,password,role:'admin',verificationInfo:{verified:true},isBlocked:false});
  try{await NvTeamMember.create({member_code:'DEV-'+randomBytes(5).toString('hex').toUpperCase(),user_id:user._id,name,email,role_id:role._id,status:'active',title:'Developer · Platform Engineering'});}catch(e){await User.deleteOne({_id:user._id});throw e;}
  const credentialFile=new URL('../.env.developer-login.local',import.meta.url);
  await writeFile(credentialFile,`# Newly created Developer account. Keep private.\nDEVELOPER_EMAIL=${email}\nDEVELOPER_PASSWORD=${password}\n`);
  let apiLogin='not checked',baseURL;
  try{
    const config=dotenv.parse(await readFile(new URL('../../developer-dashboard/.env',import.meta.url),'utf8'));
    baseURL=config.NEXT_PUBLIC_BASE_URL;
    if(baseURL){const response=await axios.post(baseURL.replace(/\/$/,'')+'/auth/login',{email,password},{timeout:15000});apiLogin=response.data?.success?'passed':'failed';}
  }catch(e){apiLogin=e.response?.data?.message||e.code||'unavailable';}
  console.log(JSON.stringify({created:true,email,role:'developer',active:true,apiLogin,credentialsFile:'.env.developer-login.local'}));
 }
}catch(e){console.error(e.message);process.exitCode=1;}finally{await mongoose.disconnect();}
