import test from 'node:test';import assert from 'node:assert/strict';
import {validateAutomation,matchesCondition} from '../utils/novyaAutomationRuntime.js';
import {nextTimeState} from '../route/novyaMobile.route.js';
import {sanitizeHtml} from '../controller/novyaWorkspace.controller.js';
test('automation rejects loops, unsupported steps and higher-plan steps on Starter',()=>{
 assert.throws(()=>validateAutomation([{id:'one',type:'log',next:['one']}]),/cycles/);
 assert.throws(()=>validateAutomation([{id:'one',type:'unknown'}]),/Unsupported/);
 assert.throws(()=>validateAutomation([{id:'one',type:'wait',config:{seconds:30}}],false),/plan/);
 assert.doesNotThrow(()=>validateAutomation([{id:'one',type:'log',next:['two']},{id:'two',type:'finish'}]));
});
test('condition evaluation never executes code or traverses prototype paths',()=>{assert.equal(matchesCondition({field:'payment.status',op:'eq',value:'succeeded'},{payment:{status:'succeeded'}}),true);assert.throws(()=>matchesCondition({field:'constructor.prototype',op:'eq'}),/path/);});
test('time capture rejects invalid sequence rather than overwriting newer state',()=>{assert.equal(nextTimeState('off','clock_in'),'working');assert.equal(nextTimeState('working','break_start'),'break');assert.throws(()=>nextTimeState('off','clock_out'),/conflict/);});
test('generated HTML removes scripts, event handlers and unsafe URLs',()=>{const html=sanitizeHtml('<p onclick="bad()">Hello</p><script>bad()</script><a href=javascript:alert(1)>link</a><img src="https://example.com/a.png" onerror="bad()">');assert.ok(!html.includes('script'));assert.ok(!html.includes('onclick'));assert.ok(!html.includes('onerror'));assert.ok(!html.includes('javascript:'));assert.ok(html.includes('Hello'));});
