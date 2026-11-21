// Disposable local preview: NEVER connects to the configured production database.
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import {MongoMemoryReplSet} from 'mongodb-memory-server';
import router from '../mainroute/index.js';
import errors from '../middleware/globalErrorHandler.js';
import User from '../model/user.model.js';
import {NvRole,NvDepartment,NvTeamMember,NvOnboarding,NvCandidate,NvJobOpening,NvTimeOff,NvPerformanceReview} from '../model/novyaTeam.model.js';
import {NvPeopleAssignment} from '../model/hrExperience.model.js';
import {NvTask} from '../model/novyaOps.model.js';
import {NvCalendarEvent} from '../model/novyaCalendar.model.js';
import {roleCatalog} from '../utils/novyaRoleCatalog.js';
process.env.JWT_ACCESS_SECRET='isolated-hr-preview-access-secret';process.env.JWT_REFRESH_SECRET='isolated-hr-preview-refresh-secret';
const db=await MongoMemoryReplSet.create({replSet:{count:1}});await mongoose.connect(db.getUri());
for(const model of Object.values(mongoose.models))await model.init();
const role=await NvRole.create({name:'Preview HR',slug:'hr',permissions:roleCatalog.hr.permissions});
const leadRole=await NvRole.create({name:'Preview Head of People',slug:'head_of_people',permissions:roleCatalog.head_of_people.permissions});
const user=await User.create({name:'Sophie Wagner',email:'hr@preview.example.invalid',password:'Preview-Only-12345',role:'admin',verificationInfo:{verified:true}});
const lead=await User.create({name:'Mira Weber',email:'head@preview.example.invalid',password:'Preview-Only-12345',role:'admin',verificationInfo:{verified:true}});
const lm=await NvTeamMember.create({member_code:'PREVIEW-HEAD',user_id:lead._id,name:lead.name,email:lead.email,role_id:leadRole._id,title:'Head of People'});
await NvTeamMember.create({member_code:'PREVIEW-HR',user_id:user._id,name:user.name,email:user.email,role_id:role._id,title:'HR Specialist',manager_id:lm._id});
const depts=await NvDepartment.create(['Engineering','Operations','Sales & Partnerships','People & Culture'].map(name=>({name})));
const people=[];
for(const [i,name] of ['Lena Hoffmann','Ben Fischer','Mila Becker','Jonas Winter','Nora Albrecht','Finn Fischer','Emilia Hartmann'].entries()){
 const member=await NvTeamMember.create({member_code:'PREVIEW-'+i,name,email:'member'+i+'@preview.example.invalid',title:['Operations Admin','Product Engineer','Sales Partner','Support Specialist'][i%4],department_id:depts[i%4]._id,status:i===1?'invited':'active',employment:{startDate:new Date(),contractType:'permanent',workModel:'Hybrid',location:'Berlin',hrOwner:String(user._id)}});people.push(member);
 await NvPeopleAssignment.create({actor_id:user._id,entityType:'member',entity_id:member._id,purposes:['directory','people_operations','absence_review','performance_review'],fields:['directory','employment','absence','performance'],expiresAt:new Date(Date.now()+86400000)});
}
await NvOnboarding.create(people.slice(0,4).map((m,i)=>({member_id:m._id,kind:'onboarding',progress:i*25,tasks:[{label:'Employment agreement',owner:'HR',done:i>0},{label:'Verify identity and IAM request',owner:'Admin',done:i>1},{label:'Required learning evidence',owner:'Learn',done:false}]})));
await NvTask.create(['Review onboarding file','Prepare probation review','Review absence request','Update role change documentation','Complete required privacy learning','Prepare interview checklist','Follow up on signed contract','Review employee work pattern','Coordinate first day plan'].map((title,i)=>({task_code:'PREVIEW-TASK-'+i,title,status:i===2?'blocked':i<4?'in_progress':'todo',priority:i<3?'high':'medium',assignee_id:user._id,assignedBy:user._id,dueDate:new Date(Date.now()+(i-2)*3600000)})));
await NvCalendarEvent.create(['Review role request','Onboarding sync','Prepare contracts'].map((title,i)=>({title,owner_id:user._id,startsAt:new Date(Date.now()+i*3600000+3600000),endsAt:new Date(Date.now()+i*3600000+5400000)})));
const job=await NvJobOpening.create({title:'People Operations Specialist'});
await NvPeopleAssignment.create({actor_id:user._id,entityType:'job',entity_id:job._id,purposes:['recruiting'],fields:['recruiting'],expiresAt:new Date(Date.now()+86400000)});
for(const [i,name] of ['Emilia Hartmann','Lukas Braun','Anna Weber'].entries()){const c=await NvCandidate.create({job_id:job._id,name,email:'candidate'+i+'@preview.example.invalid',stage:['applied','screen','interview'][i]});await NvPeopleAssignment.create({actor_id:user._id,entityType:'candidate',entity_id:c._id,purposes:['recruiting'],fields:['recruiting'],expiresAt:new Date(Date.now()+86400000)});}
await NvTimeOff.create({member_id:people[0]._id,type:'vacation',startDate:new Date(),endDate:new Date(Date.now()+86400000),days:2,status:'pending'});
await NvPerformanceReview.create({member_id:people[0]._id,period:'2026 H2',status:'draft',goals:[{title:'Document handover',progress:60}]});
const app=express();app.use(cors({origin:['http://localhost:3014','http://127.0.0.1:3014'],credentials:true}));app.use(express.json());app.use('/api/v1',router);app.use(errors);
const server=app.listen(5015,()=>console.log('Isolated HR preview API ready on 5015'));
async function stop(){server.close();await mongoose.disconnect();await db.stop();process.exit(0)}process.on('SIGINT',stop);process.on('SIGTERM',stop);
