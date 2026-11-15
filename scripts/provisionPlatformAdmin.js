import 'dotenv/config';
import dotenv from 'dotenv';
import fs from 'node:fs/promises';
import mongoose from 'mongoose';
import {provisionPlatformAdmin} from '../utils/novyaAdminProvisioning.js';
const args=process.argv.slice(2),index=args.indexOf('--credentials-file');
try{
 const config=dotenv.parse(await fs.readFile(index<0?'.env.admin-account.local':args[index+1]));
 await mongoose.connect(process.env.MONGO_DB_URL,{autoIndex:false,autoCreate:false});
 console.log(JSON.stringify(await provisionPlatformAdmin({name:config.ADMIN_ACCOUNT_NAME,email:config.ADMIN_ACCOUNT_EMAIL,password:config.ADMIN_ACCOUNT_PASSWORD},{apply:args.includes('--apply')})));
}catch(error){console.error(`Admin account provisioning failed: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi,'[redacted]')}`);process.exitCode=1;}finally{await mongoose.disconnect();}
