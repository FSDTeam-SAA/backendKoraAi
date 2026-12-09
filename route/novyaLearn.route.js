import express from 'express';import mongoose from 'mongoose';
import catchAsync from '../utils/catchAsync.js';import AppError from '../errors/AppError.js';
import {NvCourseVersion,NvLearningAssignment,NvAssessmentAttempt,NvCertificate} from '../model/novyaLearn.model.js';
import {NvArticle} from '../model/novyaSupport.model.js';
import {requirePermission} from '../utils/novyaPermissions.js';
import {permittedStaffIds} from '../utils/novyaStaffScope.js';
import {assess,safeCourse,certificateState,lessonState} from '../utils/novyaLearning.js';
import {assertId,logAudit} from '../utils/novyaHelpers.js';
const r=express.Router();
const done=(res,data)=>res.json({success:true,data});
r.get('/knowledge',catchAsync(async(req,res)=>done(res,await NvArticle.find({audience:'internal',status:'published'}).select('title summary category version publishedAt updatedAt tags').sort({updatedAt:-1}).limit(200).lean())));
r.get('/courses',catchAsync(async(req,res)=>{const q={status:'published'};if(typeof req.query.audience==='string'&&/^[a-z_]{2,30}$/.test(req.query.audience))q.$or=[{audience:req.query.audience},{audience:{$size:0}},{audience:{$exists:false}}];done(res,(await NvCourseVersion.find(q).limit(100).lean()).map(safeCourse));}));
r.get('/courses/:id',catchAsync(async(req,res)=>{assertId(req.params.id);const course=await NvCourseVersion.findOne({_id:req.params.id,status:'published'}).lean();if(!course)throw new AppError(404,'Published course not found');done(res,safeCourse(course));}));
r.get('/knowledge/:id',catchAsync(async(req,res)=>{assertId(req.params.id);const article=await NvArticle.findOne({_id:req.params.id,audience:'internal',status:'published'}).lean();if(!article)throw new AppError(404,'Published internal article not found');done(res,article);}));
r.post('/courses',requirePermission('learn.administer'),catchAsync(async(req,res)=>{
 const {courseKey,version,title,description,lessons,quiz=[],passPercent=80,certificateDays,maxAttempts=3}=req.body;
 if(!courseKey||!title||!Number.isInteger(version)||version<1||!Array.isArray(lessons)||!lessons.length||new Set(lessons.map(l=>l.key)).size!==lessons.length||lessons.some(l=>!l.key||!l.title||!l.content))throw new AppError(400,'Versioned course needs uniquely keyed lessons');
 if(!Array.isArray(quiz)||new Set(quiz.map(q=>q.key)).size!==quiz.length||quiz.some(q=>!q.key||!q.prompt||!Array.isArray(q.options)||q.options.length<2||!Number.isInteger(q.correctIndex)||q.correctIndex<0||q.correctIndex>=q.options.length))throw new AppError(400,'Invalid quiz');
 const audience=req.body.audience??[];if(!Array.isArray(audience)||audience.length>20||audience.some(a=>typeof a!=='string'||!/^[a-z_]{2,30}$/.test(a)))throw new AppError(400,'Audience must be a list of role slugs');
 const course=await NvCourseVersion.create({courseKey,version,title,description,audience:[...new Set(audience)],lessons,quiz,passPercent,certificateDays,maxAttempts,owner_id:req.user._id});await logAudit(req,{action:'Course version drafted',entityType:'NvCourseVersion',entityId:course._id});done(res,safeCourse(course));
}));
r.post('/courses/:id/publish',requirePermission('learn.administer'),catchAsync(async(req,res)=>{assertId(req.params.id);const c=await NvCourseVersion.findOneAndUpdate({_id:req.params.id,status:'draft'},{$set:{status:'published',publishedAt:new Date()}},{returnDocument: 'after'});if(!c)throw new AppError(409,'Course is not a draft; create a new version');await logAudit(req,{action:'Course version published',entityType:'NvCourseVersion',entityId:c._id});done(res,safeCourse(c));}));
r.get('/assignments',catchAsync(async(req,res)=>done(res,await NvLearningAssignment.find({learner_id:req.user._id}).populate('course_id','title courseKey version lessons').limit(100).lean())));
r.post('/assignments',catchAsync(async(req,res)=>{
 const {course_id,learner_id=req.user._id,required=false,dueAt}=req.body;assertId(course_id);assertId(learner_id);
 if(String(learner_id)!==String(req.user._id)||required||dueAt){const ids=await permittedStaffIds(req.user,'learn.oversight');if(!ids.some(id=>String(id)===String(learner_id)))throw new AppError(403,'Learner is outside assigned population');}
 const c=await NvCourseVersion.findOne({_id:course_id,status:'published'});if(!c)throw new AppError(404,'Published course not found');
 done(res,await NvLearningAssignment.findOneAndUpdate({course_id,learner_id},{$setOnInsert:{assignedBy:req.user._id,required,dueAt}},{upsert:true,returnDocument: 'after',runValidators:true}));
}));
r.post('/assignments/:id/checkpoint',catchAsync(async(req,res)=>{
 assertId(req.params.id);const a=await NvLearningAssignment.findOne({_id:req.params.id,learner_id:req.user._id}).populate('course_id');if(!a)throw new AppError(404,'Assignment not found');
 if(a.state==='completed')return done(res,a);
 const course=a.course_id,index=course.lessons.findIndex(l=>l.key===req.body.lessonKey);
 if(index<0||course.lessons.slice(0,index).some(l=>!a.completedLessons.includes(l.key)))throw new AppError(400,'Complete lessons in order');
 const set=[...new Set([...a.completedLessons,req.body.lessonKey])],state=lessonState(course,set);
 // Atomic add prevents offline replay from erasing newer progress.
 await NvLearningAssignment.updateOne({_id:a._id,state:{$ne:'completed'}},{$addToSet:{completedLessons:req.body.lessonKey},$set:{lastLesson:req.body.lessonKey,state:state==='completed'?'in_progress':state}});
 if(state==='completed')await completeAssignment(a,course);
 done(res,await NvLearningAssignment.findById(a._id));
}));
async function completeAssignment(a,course,session){
 const now=new Date();const certificate=await NvCertificate.findOneAndUpdate({assignment_id:a._id},{$setOnInsert:{learner_id:a.learner_id,courseKey:course.courseKey,courseVersion:course.version,issuedAt:now,expiresAt:course.certificateDays?new Date(now.getTime()+course.certificateDays*86400000):undefined}},{upsert:true,returnDocument: 'after',session});
 await NvLearningAssignment.updateOne({_id:a._id},{$set:{state:'completed',completedAt:now,certificate_id:certificate._id}},{session});
}
r.post('/assignments/:id/assessment',catchAsync(async(req,res)=>{
 assertId(req.params.id);if(!req.body.operationId)throw new AppError(400,'Operation ID required');
 const a=await NvLearningAssignment.findOne({_id:req.params.id,learner_id:req.user._id}).populate('course_id');if(!a)throw new AppError(404,'Assignment not found');
 const previous=await NvAssessmentAttempt.findOne({assignment_id:a._id,operationId:req.body.operationId});if(previous)return done(res,previous);
 if(a.state!=='assessment_required')throw new AppError(409,'Complete lessons before assessment');if(a.attempts>=a.course_id.maxAttempts)throw new AppError(409,'Assessment attempt limit reached');
 const outcome=assess(a.course_id,req.body.answers),session=await mongoose.startSession();let attempt;
 try{await session.withTransaction(async()=>{
  const claimed=await NvLearningAssignment.updateOne({_id:a._id,state:'assessment_required',attempts:a.attempts},{$inc:{attempts:1}},{session});if(!claimed.modifiedCount)throw new AppError(409,'Assessment changed; refresh');
  [attempt]=await NvAssessmentAttempt.create([{assignment_id:a._id,learner_id:req.user._id,operationId:req.body.operationId,answers:req.body.answers,...outcome}],{session});
  if(outcome.passed)await completeAssignment(a,a.course_id,session);
 });}finally{await session.endSession();}done(res,{_id:attempt._id,...outcome,retryAvailable:!outcome.passed&&a.attempts+1<a.course_id.maxAttempts});
}));
r.get('/certificates',catchAsync(async(req,res)=>done(res,(await NvCertificate.find({learner_id:req.user._id}).limit(100).lean()).map(c=>({...c,state:certificateState(c)})))));
r.get('/team-progress',catchAsync(async(req,res)=>{const ids=await permittedStaffIds(req.user,'learn.oversight');done(res,await NvLearningAssignment.find({learner_id:{$in:ids}}).select('learner_id course_id required dueAt state completedAt certificate_id').populate('certificate_id','issuedAt expiresAt revokedAt').limit(1000).lean());}));
export default r;
