import test from 'node:test';import assert from 'node:assert/strict';
import {planCatalog} from '../utils/novyaPlanCatalog.js';
import {computeEntitlements,assertEntitlement,downgradeBlockers} from '../utils/novyaEntitlements.js';
import {usageDecision,billingPeriod} from '../utils/novyaUsage.js';
test('approved baseline is enforced in the backend and enterprise is not unlimited',()=>{
 assert.deepEqual(Object.values(planCatalog).map(p=>p.monthlyPrice),[79,149,279,499]);
 const e=computeEntitlements({status:'active'},planCatalog.starter);assert.throws(()=>assertEntitlement(e,'marketing'),/Upgrade/);assert.doesNotThrow(()=>assertEntitlement(e,'customers',100000));assert.throws(()=>assertEntitlement(e,'users',4),/limit/);
 assert.deepEqual(computeEntitlements({status:'active'},planCatalog.enterprise).limits,{});
});
test('trial expiry and missing immutable plan versions fail closed',()=>{
 assert.equal(computeEntitlements({status:'trialing',trialEndsAt:new Date(0)},planCatalog.pro).reason,'trial_expired');assert.equal(computeEntitlements({status:'active'},null).reason,'plan_version_missing');
});
test('expired overrides cannot expand access and pro user add-ons cap at 15',()=>{
 const e=computeEntitlements({status:'active'},planCatalog.pro,{addOns:[{key:'user',quantity:20,status:'active'}],override:{approval_id:'a',reason:'temporary',startsAt:new Date(0),expiresAt:new Date(1),features:{api:true}}});assert.equal(e.limits.users,15);assert.equal(e.features.api,false);
});
test('paid overage requires consent and respects cost cap',()=>{
 assert.throws(()=>usageDecision({used:50,quantity:1,allowance:50}),/limit/);
 assert.throws(()=>usageDecision({used:50,quantity:1,allowance:50,policy:{onLimit:'overage'},unitPrice:.35}),/consent/);
 assert.throws(()=>usageDecision({used:50,quantity:1,allowance:50,policy:{onLimit:'overage',overageConsent:true,monthlyCapEur:1},spent:.9,unitPrice:.35}),/cap/);
 assert.equal(usageDecision({used:50,quantity:1,allowance:50,policy:{onLimit:'overage',overageConsent:true},unitPrice:.35}).cost,.35);
});
test('downgrade blockers retain excess configuration and usage uses billing boundaries',()=>{
 assert.equal(downgradeBlockers({locations:3,users:25},planCatalog.pro).length,2);assert.throws(()=>billingPeriod({currentPeriodStart:'2026-10-01',currentPeriodEnd:'2026-11-01'},new Date('2026-11-01')),/period/);
});
