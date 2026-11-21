import 'dotenv/config';
import mongoose from 'mongoose';
import express from 'express';
import request from 'supertest';
import { readFile } from 'node:fs/promises';
import dotenv from 'dotenv';
import router from '../mainroute/index.js';
import errors from '../middleware/globalErrorHandler.js';
try {
 const c=dotenv.parse(await readFile(new URL('../.env.developer-login.local',import.meta.url),'utf8'));
 await mongoose.connect(process.env.MONGO_DB_URL,{serverSelectionTimeoutMS:15000});
 const app=express();app.use(express.json());app.use('/api/v1',router);app.use(errors);
 const login=await request(app).post('/api/v1/auth/login').send({email:c.DEVELOPER_EMAIL,password:c.DEVELOPER_PASSWORD});
 if(login.status!==200||!login.body.data?.accessToken)throw new Error(login.body.message||'Login failed');
 const context=await request(app).get('/api/v1/dev-experience/context').set('Authorization','Bearer '+login.body.data.accessToken);
 if(context.status!==200||context.body.data?.role!=='developer')throw new Error(context.body.message||'Developer scope failed');
 console.log(JSON.stringify({email:c.DEVELOPER_EMAIL,login:'passed',developerContext:'passed',role:context.body.data.role}));
}catch(e){console.error(e.message);process.exitCode=1;}finally{await mongoose.disconnect();}
