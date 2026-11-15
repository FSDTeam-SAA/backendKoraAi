import {model,oid,Mixed} from '../utils/novyaModel.js';
export const NvCourseVersion=model('NvCourseVersion',{
 courseKey:{type:String,required:true},version:{type:Number,required:true,min:1},title:{type:String,required:true},description:String,audience:[String],
 status:{type:String,enum:['draft','published','archived'],default:'draft'},lessons:[{key:String,title:String,content:String}],
 quiz:[{key:String,prompt:String,options:[String],correctIndex:Number}],passPercent:{type:Number,default:80,min:0,max:100},maxAttempts:{type:Number,default:3,min:1},certificateDays:{type:Number,min:1},owner_id:oid('User'),publishedAt:Date,
},{indexes:[[{courseKey:1,version:1},{unique:true}]]});
export const NvLearningAssignment=model('NvLearningAssignment',{
 learner_id:oid('User',{required:true,index:true}),course_id:oid('NvCourseVersion',{required:true}),assignedBy:oid('User'),required:{type:Boolean,default:false},dueAt:Date,
 state:{type:String,enum:['not_started','in_progress','assessment_required','completed'],default:'not_started'},completedLessons:[String],lastLesson:String,completedAt:Date,attempts:{type:Number,default:0},certificate_id:oid('NvCertificate'),
},{indexes:[[{learner_id:1,course_id:1},{unique:true}]]});
export const NvAssessmentAttempt=model('NvAssessmentAttempt',{
 assignment_id:oid('NvLearningAssignment',{required:true}),learner_id:oid('User',{required:true}),operationId:{type:String,required:true},answers:{type:Mixed,select:false},score:Number,passed:Boolean,at:{type:Date,default:Date.now},
},{indexes:[[{assignment_id:1,operationId:1},{unique:true}]]});
export const NvCertificate=model('NvCertificate',{learner_id:oid('User',{required:true}),assignment_id:oid('NvLearningAssignment',{required:true,unique:true}),courseKey:String,courseVersion:Number,issuedAt:Date,expiresAt:Date,revokedAt:Date,revokedBy:oid('User'),reason:String});
