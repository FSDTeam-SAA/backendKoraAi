import cron from 'node-cron';
import {NvAutomation} from '../model/novyaWorkspace.model.js';
import {emitBusinessEvent,dispatchAutomationEvents} from './novyaAutomationRuntime.js';
import {processOutbox} from './novyaOutbox.js';
const schedules=new Map();
export async function refreshAutomationSchedules(){
 const rows=await NvAutomation.find({status:'active','trigger.type':'schedule'}).limit(1000).lean(),active=new Set(rows.map(a=>String(a._id)));
 for(const[id,entry]of schedules)if(!active.has(id)){entry.task.stop();entry.task.destroy();schedules.delete(id);}
 for(const a of rows){const id=String(a._id);if(schedules.get(id)?.version===a.version)continue;if(schedules.has(id)){schedules.get(id).task.destroy();schedules.delete(id);}if(!cron.validate(a.trigger.cron))continue;
  const task=cron.schedule(a.trigger.cron,async()=>{try{const at=new Date().toISOString().slice(0,16);await emitBusinessEvent(a.org_id,`schedule-${id}-${at}`,'automation.schedule','NvAutomation',a._id,{automationId:id});}catch(error){console.error('Automation schedule failed:',error.message);}}, {timezone:a.trigger.config?.timezone||'UTC',noOverlap:true});schedules.set(id,{task,version:a.version});
 }
}
export function startNovyaWorkers(){
 let busy=false,lastRefresh=0;
 const timer=setInterval(async()=>{if(busy)return;busy=true;try{if(Date.now()-lastRefresh>60000){await refreshAutomationSchedules();lastRefresh=Date.now();}await dispatchAutomationEvents();await processOutbox();}catch(error){console.error('NOVYA worker failed:',error.message);}finally{busy=false;}},3000);timer.unref();
 return()=>{clearInterval(timer);for(const{task}of schedules.values())task.destroy();schedules.clear();};
}
