import test from "node:test";
import assert from "node:assert/strict";
import { customerMetrics, customerTimeline } from "../utils/novyaCustomer.js";

test("customer totals count receipts once and subtract completed refunds", () => {
  const payments = [{type:"invoice",status:"paid",amount:100},{type:"payment",status:"paid",amount:100},{type:"refund",status:"paid",amount:20},{type:"refund",status:"pending",amount:40},{type:"invoice",status:"overdue",amount:50}];
  const result = customerMetrics({}, [], payments);
  assert.equal(result.lifetimeValue,80);
  assert.equal(result.averageTicket,100);
  assert.equal(result.openBalance,50);
  assert.equal(result.refunds,1);
});
test("attendance excludes future bookings and includes completed and missed visits", () => {
  const result = customerMetrics({}, [{status:"completed"},{status:"cancelled"},{status:"no_show"},{status:"upcoming",appointmentDate:"2026-10-12"},{status:"upcoming",appointmentDate:"2026-09-01"}], [], [], [], new Date("2026-10-08T00:00:00Z"));
  assert.equal(result.attendanceRate,33);
  assert.equal(result.upcoming,1);
  assert.equal(customerMetrics({}).attendanceRate,null);
});
test("customer document and note summaries reflect saved metadata", () => {
  const result = customerMetrics({}, [], [], [{status:"signed",file:{sizeBytes:1024}},{status:"pending",file:{sizeBytes:2048}}], [{category:"preferences"},{category:"kora"}]);
  assert.equal(result.storageBytes,3072);
  assert.equal(result.signedDocuments,1);
  assert.equal(result.openDocuments,1);
  assert.equal(result.teamNotes,1);
  assert.equal(result.koraNotes,1);
});
test("activity merges records in descending date order", () => {
  const result = customerTimeline([{_id:"a",status:"completed",appointmentDate:"2026-10-01"}], [{_id:"p",status:"paid",transaction_date:"2026-10-03",amount:62}], [{_id:"n",title:"Preference",createdAt:"2026-10-02"}]);
  assert.deepEqual(result.map(r=>r._id),["payment-p","note-n","appointment-a"]);
});
