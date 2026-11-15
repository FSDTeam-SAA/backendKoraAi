import {NvOutbox} from '../model/novyaProvider.model.js';
import {NvChannelConversation} from '../model/novyaProvider.model.js';
import {sendEmail} from './sendEmail.js';
import AppError from '../errors/AppError.js';
export async function enqueue({operationId,kind,payload,org_id,createdBy}){
 return NvOutbox.findOneAndUpdate({operationId},{$setOnInsert:{kind,payload,org_id,createdBy}},{upsert:true,returnDocument: 'after'});
}
export async function sendWhatsApp({to,text}){
 if(!/^whatsapp:\+\d{7,15}$/.test(String(to))||!text)throw new AppError(400,'Valid WhatsApp address and message required');
 const sid=process.env.TWILIO_ACCOUNT_SID,token=process.env.TWILIO_AUTH_TOKEN,from=process.env.TWILIO_WHATSAPP_FROM;
 if(!sid||!token||!from)throw new AppError(503,'WhatsApp provider is not configured');
 const response=await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,{method:'POST',headers:{Authorization:`Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({To:to,From:from,Body:text}),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new AppError(502,'Messaging provider rejected delivery');const data=await response.json();return{reference:data.sid,status:data.status};
}
export async function processOutbox(){
 const job=await NvOutbox.findOneAndUpdate({$or:[{status:'queued',nextAttemptAt:{$lte:new Date()}},{status:'processing',leaseUntil:{$lt:new Date()}}],attempts:{$lt:5}},{$set:{status:'processing',leaseUntil:new Date(Date.now()+60000)},$inc:{attempts:1}},{returnDocument: 'after'}).select('+payload');
 if(!job)return null;
 try{
  let result;
  if(job.kind==='email'){await sendEmail(job.payload.to,job.payload.subject,job.payload.text);result={status:'sent'};}
  else if(job.kind==='whatsapp'){
   // Twilio message submission has no application idempotency guarantee. Never replay an uncertain submitted send.
   if(job.attempts>1)throw new AppError(409,'Uncertain message submission requires operator reconciliation');result=await sendWhatsApp(job.payload);
  }else throw new AppError(503,'No provider adapter configured for this job kind');
  job.status='succeeded';job.completedAt=new Date();job.providerReference=result.reference;
 }catch(error){job.error=String(error.message).slice(0,500);job.status=job.kind==='whatsapp'||job.attempts>=5?'failed':'queued';job.nextAttemptAt=new Date(Date.now()+2**job.attempts*30000);}
 await job.save();return job;
}
