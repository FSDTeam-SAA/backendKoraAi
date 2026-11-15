import 'dotenv/config';
import mongoose from 'mongoose';
import {restoreLegacyAdmin} from '../utils/novyaAdminMigration.js';
const option=name=>{const index=process.argv.indexOf(name);return index<0?undefined:process.argv[index+1];};
try{
 if(!process.env.MONGO_DB_URL)throw new Error('MONGO_DB_URL is required');
 await mongoose.connect(process.env.MONGO_DB_URL,{autoIndex:false,autoCreate:false});
 console.log(JSON.stringify(await restoreLegacyAdmin(option('--email'),{apply:process.argv.includes('--apply'),reason:option('--reason')})));
}catch(error){console.error(`Administrator migration failed: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi,'[redacted]')}`);process.exitCode=1;}finally{await mongoose.disconnect();}
