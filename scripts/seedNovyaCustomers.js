import "dotenv/config";
import mongoose from "mongoose";
import Customer from "../model/customer.model.js";
import User from "../model/user.model.js";
import Appointment from "../model/appointment.model.js";
import Accounting from "../model/accounting.model.js";
import { NvOrganization, NvCustomerNote, NvCustomerDoc } from "../model/novyaOrg.model.js";

const profiles = [
  { firstName:"Sophie",lastName:"Schneider",tags:["VIP","Regular","Beard care"],service:"Skin Fade + Beard",points:250,status:"active" },
  { firstName:"Max",lastName:"Mustermann",tags:["VIP","Haircut"],service:"Classic haircut",points:180,status:"active" },
  { firstName:"Anna",lastName:"Schmidt",tags:["Regular","Color"],service:"Hair coloring",points:120,status:"active" },
  { firstName:"Lukas",lastName:"Wagner",tags:["Beard"],service:"Beard trim",points:95,status:"at_risk" },
  { firstName:"Lisa",lastName:"Müller",tags:["Sample","Inactive"],service:"Haircut & styling",points:40,status:"inactive" },
];
try {
  if (!process.env.MONGO_DB_URL) throw new Error("MONGO_DB_URL is not configured");
  await mongoose.connect(process.env.MONGO_DB_URL,{serverSelectionTimeoutMS:10000});
  const orgs = await NvOrganization.find({owner_id:{$ne:null}}).sort({createdAt:1}).lean();
  const valid = [];
  for (const org of orgs) if (await User.exists({_id:org.owner_id,role:"business_owner"})) valid.push(org);
  if (process.argv.includes("--inspect")) {
    console.log(JSON.stringify({organizations:valid.map(o=>({id:o._id,name:o.name,locations:o.locations.length})),businessOwnerCount:await User.countDocuments({role:"business_owner"}),existingSamples:await Customer.countDocuments({sampleKey:{$in:profiles.map((_,i)=>`novya-design-customer-${i+1}`)}})},null,2));
  } else {
    if (!valid.length) {
      const owners = await User.find({role:"business_owner"}).sort({createdAt:1}).select("_id");
      let owner = null;
      for (const candidate of owners) if (!await Customer.exists({owner_id:candidate._id})) {owner=candidate;break;}
      owner ||= owners[0];
      if (!owner) throw new Error("No business owner account is available to link sample customers");
      const demoOrg = await NvOrganization.findOneAndUpdate({org_code:"ORG-DEMO-CUSTOMERS"},{$setOnInsert:{name:"NOVYA Sample Studio",owner_id:owner._id,status:"active",currency:"eur",locations:[{name:"Main studio",city:"Berlin",address:"Sample location"}],tags:["Sample"]}},{upsert:true,returnDocument: 'after',runValidators:true});
      valid.push(demoOrg.toObject());
    }
    const anchor = new Date("2026-10-08T09:00:00+06:00");
    const result = [];
    for (const [i,p] of profiles.entries()) {
      const key = `novya-design-customer-${i+1}`;
      const existing = await Customer.findOne({sampleKey:key});
      const org = existing ? valid.find(o=>String(o._id)===String(existing.org_id)) || valid[0] : valid[i % valid.length];
      const owner = await User.findById(org.owner_id).select("name");
      const past = new Date(anchor); past.setDate(past.getDate()-i-2);
      const upcoming = new Date(anchor); upcoming.setDate(upcoming.getDate()+i+2);
      const amount = 62 + i * 8;
      const noteText = `Sample profile: prefers quiet appointments after 17:00. Favorite service: ${p.service}.`;
      const c = existing || await Customer.create({sampleKey:key,...p,name:`${p.firstName} ${p.lastName}`,email:`customer.demo.${i+1}@example.com`,phone:`+49 30 000000${i+1}`,org_id:org._id,owner_id:org.owner_id,location:org.locations[0]?.name || "",marketingConsent:i<3,loyaltyPoints:p.points,currency:org.currency?.toUpperCase()||"EUR",totalSpend:amount,totalAppointments:2,lastAppointment:past,notes:noteText,preferences:{service:p.service,employee:owner.name,contactChannel:"Email",day:"Friday",time:"After 17:00",paymentMethod:"Card"},koraInsight:`Sample insight: ${p.firstName} prefers ${p.service} and afternoon visits.`,reminders:[{title:"Follow-up",dueAt:upcoming,detail:"Sample reminder for next visit"}]});
      for (const [suffix,day,status,start] of [["past",past,"completed","14:00"],["next",upcoming,"upcoming","17:00"]]) {
        const title = `[${key}-${suffix}] ${p.service}`;
        if (!await Appointment.exists({customer:c._id,title})) await Appointment.create({customer:c._id,employee:org.owner_id,createdBy:org.owner_id,appointmentDate:day,startTime:start,endTime:start==="14:00"?"15:00":"18:00",status,title,service:p.service,location:c.location,bookingNotes:"Synthetic sample appointment"});
      }
      for (const type of ["invoice","payment"]) {
        const transaction_id = `DEMO-C${i+1}-${type.toUpperCase()}`;
        if (!await Accounting.exists({transaction_id})) await Accounting.create({transaction_id,owner_id:org.owner_id,customer_id:c._id,amount,type,status:"paid",transaction_date:past,description:`Sample ${type}: ${p.service}`});
      }
      for (const [category,title,body,pinned] of [["preferences","Prefers quiet appointments",noteText,true],["service","Service feedback",`Sample feedback: enjoys ${p.service}.`,false],["kora","Kora summary updated","Sample summary: afternoon visits and email contact preferred.",false]]) {
        if (!await NvCustomerNote.exists({customer_id:c._id,title})) await NvCustomerNote.create({customer_id:c._id,title,text:body,category,pinned,author_id:org.owner_id,authorName:category==="kora"?"Kora (sample)":owner.name});
      }
      for (const [name,type,status] of [["Sample customer intake","intake","uploaded"],["Sample communication consent","consent","signed"]]) {
        const sampleContent = `NOVYA SAMPLE DOCUMENT\nCustomer: ${c.name}\nOrganization: ${org.name}\nDocument: ${name}\n\nSynthetic demonstration content only. No real consent or signature is represented.\n`;
        if (!await NvCustomerDoc.exists({customer_id:c._id,name})) await NvCustomerDoc.create({customer_id:c._id,name,type,status,signedAt:status==="signed"?past:undefined,description:"Synthetic sample document",sampleContent,file:{mime:"text/plain",sizeBytes:Buffer.byteLength(sampleContent)},uploadedBy:org.owner_id});
      }
      result.push({id:c._id,name:c.name,organization:org.name,created:!existing});
    }
    console.log(JSON.stringify({customers:result,total:await Customer.countDocuments({sampleKey:{$in:profiles.map((_,i)=>`novya-design-customer-${i+1}`)}})},null,2));
  }
} catch (error) {
  console.error(`Customer seed failed: ${error.name}: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi,"[redacted]")}`);
  process.exitCode=1;
} finally { await mongoose.disconnect(); }
