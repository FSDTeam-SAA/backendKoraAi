import crypto from 'node:crypto';import jwt from 'jsonwebtoken';
import AppError from '../errors/AppError.js';
export function signCustomerToken(value,purpose,expires='15m'){
 const key=process.env.CUSTOMER_SESSION_SECRET;if(!key)throw new AppError(503,'Customer session signing is not configured');
 return jwt.sign({...value,purpose},key,{expiresIn:expires,audience:'novya-customer',issuer:'novya'});
}
export function readCustomerToken(token,purpose){
 try{const value=jwt.verify(token,process.env.CUSTOMER_SESSION_SECRET,{audience:'novya-customer',issuer:'novya'});if(value.purpose!==purpose)throw new Error();return value;}catch{throw new AppError(401,'Invalid or expired customer session');}
}
export const otpHash=(id,code)=>crypto.createHash('sha256').update(`${id}:${code}`).digest('hex');
export function bookingTimes(startsAt,duration,before=0,after=0){
 const start=new Date(startsAt);if(!Number.isFinite(start.getTime())||start.getUTCSeconds()||start.getUTCMilliseconds()||!Number.isInteger(duration)||duration<1||duration+before+after>480)throw new AppError(400,'Valid minute-aligned start and service duration required');
 const end=new Date(start.getTime()+duration*60000),blocks=[];
 for(let at=start.getTime()-before*60000;at<end.getTime()+after*60000;at+=60000)blocks.push(new Date(at));return{start,end,blocks};
}
export function insideAvailability(rule,start,end){
 if(!rule.active||rule.validFrom&&start<new Date(rule.validFrom)||rule.validTo&&end>new Date(rule.validTo))return false;
 const parts=d=>Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:rule.timezone,weekday:'short',hour:'2-digit',minute:'2-digit',hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(d).map(p=>[p.type,p.value]));
 const a=parts(start),b=parts(end),day=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(a.weekday);
 return day===rule.weekday&&a.year===b.year&&a.month===b.month&&a.day===b.day&&Number(a.hour)*60+Number(a.minute)>=rule.startMinute&&Number(b.hour)*60+Number(b.minute)<=rule.endMinute;
}
