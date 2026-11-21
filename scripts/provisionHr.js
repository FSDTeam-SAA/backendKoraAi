import 'dotenv/config';
import mongoose from 'mongoose';
import {randomBytes} from 'node:crypto';
import {writeFile} from 'node:fs/promises';
import User from '../model/user.model.js';
import {NvRole,NvTeamMember} from '../model/novyaTeam.model.js';
import {roleCatalog} from '../utils/novyaRoleCatalog.js';
try {
 if(!process.env.MONGO_DB_URL)throw new Error('MONGO_DB_URL is not configured');
 await mongoose.connect(process.env.MONGO_DB_URL,{serverSelectionTimeoutMS:15000});
 let email='hr@novya.example.test';
 if(await User.exists({email}))email='hr.'+randomBytes(3).toString('hex')+'@novya.example.test';
 if(!process.argv.includes('--apply'))console.log(JSON.stringify({mode:'inspect',email,role:'hr'}));
 else {
 let role=await NvRole.findOne({slug:'hr'});
 if(!role)role=await NvRole.create({...roleCatalog.hr,slug:'hr',isSystem:true});
 if(!role.permissions.includes('people.read')||!role.permissions.includes('people.write'))throw new Error('HR role permissions need review; no account created');
 const password='Hr!'+randomBytes(14).toString('base64url')+'9a';
 const user=await User.create({name:'HR Specialist',email,password,role:'admin',verificationInfo:{verified:true},isBlocked:false});
 try{await NvTeamMember.create({member_code:'HR-'+randomBytes(5).toString('hex').toUpperCase(),user_id:user._id,name:user.name,email,role_id:role._id,status:'active',title:'HR Specialist - People Operations'});}catch(e){await User.deleteOne({_id:user._id});throw e;}
 await writeFile(new URL('../.env.hr-login.local',import.meta.url),`# Newly created HR login. Keep private.\nHR_EMAIL=${email}\nHR_PASSWORD=${password}\n`);
 const base='http://localhost:'+(process.env.PORT||5000)+'/api/v1';let verified=false;
 try {const r=await fetch(base+'/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password}),signal:AbortSignal.timeout(15000)});const login=await r.json();if(!r.ok||!login.data?.accessToken)throw new Error(login.message||'Login failed');const c=await fetch(base+'/hr-experience/context',{headers:{Authorization:'Bearer '+login.data.accessToken},signal:AbortSignal.timeout(15000)});const context=await c.json();if(!c.ok||context.data?.role!=='hr')throw new Error(context.message||'HR role verification failed');verified=true;await fetch(base+'/auth/logout',{method:'POST',headers:{Authorization:'Bearer '+login.data.accessToken},signal:AbortSignal.timeout(5000)});}catch(e){console.log(JSON.stringify({verificationError:e.message}));}
 console.log(JSON.stringify({created:true,email,role:'hr',loginVerified:verified,apiBase:base,credentialsFile:'.env.hr-login.local'}));
 }
}catch(e){console.error(e.message);process.exitCode=1;}finally{await mongoose.disconnect();}
