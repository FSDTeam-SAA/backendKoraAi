import test from "node:test";
import assert from "node:assert/strict";
import {usagePercent,portfolioSummary} from "../utils/novyaManagementSummary.js";
test("usage percentages normalize different service units and exclude unlimited allowances",()=>{
 assert.equal(usagePercent([{used:50,included:100},{used:1,included:2},{used:9000,included:-1}]),50);
 assert.equal(usagePercent([{used:20,included:10}]),200);
 assert.equal(usagePercent([{used:5,included:0}]),null);
});
test("health summaries exclude unevaluated default health records",()=>{
 const summary=portfolioSummary([{status:"active",mrr:99,health:{score:100,level:"healthy"}},{status:"trial",mrr:10,health:{computedAt:new Date(),score:50,level:"at_risk"}},{status:"suspended",mrr:200,health:{computedAt:new Date(),score:20,level:"critical"}}]);
 assert.equal(summary.evaluated,2);assert.equal(summary.healthy,0);assert.equal(summary.atRisk,2);assert.equal(summary.critical,1);assert.equal(summary.averageHealth,35);assert.equal(summary.mrr,109);
});
test("empty portfolio represents missing evaluations rather than a zero health score",()=>{
 assert.equal(portfolioSummary().averageHealth,null);assert.equal(portfolioSummary().mrr,0);
});
