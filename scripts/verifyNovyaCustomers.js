import "dotenv/config";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import Customer from "../model/customer.model.js";
import Appointment from "../model/appointment.model.js";
import Accounting from "../model/accounting.model.js";
import { NvCustomerNote, NvCustomerDoc } from "../model/novyaOrg.model.js";
import { customerList, customerRecord, customerPrivateAccess } from "../controller/novyaManagement.controller.js";

const invoke = (handler, req) => new Promise((resolve,reject) => handler(req, {status(){return this;},json:resolve}, error => error ? reject(error) : resolve("allowed")));
try {
  await mongoose.connect(process.env.MONGO_DB_URL,{serverSelectionTimeoutMS:10000});
  const customers = await Customer.find({sampleKey:{$in:Array.from({length:5},(_,i)=>`novya-design-customer-${i+1}`)}}).sort({sampleKey:1}).lean();
  assert.equal(customers.length,5);
  const actor = {_id:new mongoose.Types.ObjectId(),role:"admin"};
  const directory = await invoke(customerList,{query:{q:"customer.demo",limit:8,sortBy:"name",sortDir:"asc"},user:actor});
  assert.equal(directory.data.length,5);
  assert.equal(directory.meta.total,5);
  assert.ok(directory.data.every(c=>c.organization && c.nextAppointment && c.loyaltyPoints>0));
  const vip = await invoke(customerList,{query:{q:"customer.demo",status:"vip"},user:actor});
  assert.equal(vip.data.length,2);
  const groups = await invoke(customerList,{query:{q:"customer.demo",group:"Beard"},user:actor});
  assert.equal(groups.data.length,1);
  for (const c of customers) {
    const params = {id:String(c._id)};
    const response = await invoke(customerRecord,{params,user:actor});
    assert.equal(response.data.metrics.totalAppointments,2);
    assert.equal(response.data.metrics.completed,1);
    assert.equal(response.data.metrics.upcoming,1);
    assert.equal(response.data.metrics.attendanceRate,100);
    assert.equal(response.data.metrics.lifetimeValue,c.totalSpend);
    assert.equal(response.data.tenantAccess.allowed,false);
    assert.deepEqual(response.data.notes,[]);
    assert.deepEqual(response.data.documents,[]);
    assert.equal(response.data.customer.notes,undefined);
    await assert.rejects(invoke(customerPrivateAccess,{params,user:actor,method:"GET"}),/tenant access grant/);
    assert.equal(await Appointment.countDocuments({customer:c._id}),2);
    assert.equal(await Accounting.countDocuments({customer_id:c._id}),2);
    assert.equal(await NvCustomerNote.countDocuments({customer_id:c._id}),3);
    assert.equal(await NvCustomerDoc.countDocuments({customer_id:c._id}),2);
    const doc = await NvCustomerDoc.findOne({customer_id:c._id}).select("+sampleContent");
    assert.match(doc.sampleContent,/Synthetic demonstration/);
  }
  console.log("Verified: 5 customers; list search/status/group filters; appointment and payment metrics; 15 notes; 10 documents; private access enforcement.");
} catch(error) {
  console.error(`Customer verification failed: ${error.name}: ${error.message.replace(/mongodb(?:\+srv)?:\/\/\S+/gi,"[redacted]")}`);
  process.exitCode=1;
} finally {await mongoose.disconnect();}
