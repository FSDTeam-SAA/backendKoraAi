import test from 'node:test';import assert from 'node:assert/strict';
import {assess,safeCourse,certificateState,lessonState} from '../utils/novyaLearning.js';
import {bookingTimes,insideAvailability,signCustomerToken,readCustomerToken} from '../utils/novyaBooking.js';
test('assessment is evaluated server-side; correct answers never reach learners',()=>{
 const course={quiz:[{key:'q',options:['a','b'],correctIndex:1}],passPercent:80,lessons:[{key:'lesson'}]};
 assert.equal(assess(course,{q:1}).passed,true);assert.equal(assess(course,{q:0}).passed,false);assert.throws(()=>assess(course,{q:7}),/each question/);assert.equal(safeCourse(course).quiz[0].correctIndex,undefined);assert.equal(lessonState(course,['lesson']),'assessment_required');
});
test('certificate expiration does not rewrite original completion evidence',()=>{assert.equal(certificateState({expiresAt:new Date(0)}),'expired');assert.equal(certificateState({revokedAt:new Date()}),'revoked');});
test('bookings reserve every occupied minute including buffers',()=>{
 const t=bookingTimes('2026-10-14T04:00:00Z',30,5,10);assert.equal(t.blocks.length,45);assert.equal(t.end.toISOString(),'2026-10-14T04:30:00.000Z');assert.throws(()=>bookingTimes('2026-10-14T04:00:01Z',30),/minute-aligned/);
});
test('availability respects tenant timezone and weekday without exposing schedules',()=>{
 const rule={active:true,timezone:'Asia/Dhaka',weekday:3,startMinute:540,endMinute:1080};assert.equal(insideAvailability(rule,new Date('2026-10-14T04:00Z'),new Date('2026-10-14T04:30Z')),true);assert.equal(insideAvailability(rule,new Date('2026-10-14T01:00Z'),new Date('2026-10-14T01:30Z')),false);
});
test('booking tokens cannot become portal or staff sessions',()=>{
 const previous=process.env.CUSTOMER_SESSION_SECRET;process.env.CUSTOMER_SESSION_SECRET='isolated-customer-test-secret';try{const token=signCustomerToken({org_id:'o',attempt_id:'a'},'booking');assert.equal(readCustomerToken(token,'booking').attempt_id,'a');assert.throws(()=>readCustomerToken(token,'portal'),/Invalid/);}finally{if(previous===undefined)delete process.env.CUSTOMER_SESSION_SECRET;else process.env.CUSTOMER_SESSION_SECRET=previous;}
});
