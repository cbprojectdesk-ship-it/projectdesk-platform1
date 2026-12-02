import {test} from 'node:test';import assert from 'node:assert/strict';
import {checkContinuity} from '../scripts/continuity-watch.mjs';
test('outage, failed finalisation with verified artifact, and missed backup are separate redacted signals',async()=>{
 let calls=0;const result=await checkContinuity({platform:'Adverquay',evidence:{expectedBackup:true,taskState:'failed',artifactVerified:true}},{now:100000,transport:async()=>{calls++;return new Response('unavailable',{status:503});}});
 assert.equal(result.signals.service_outage,true);assert.equal(result.signals.backup_missed,true);assert.equal(result.signals.automation_finalisation_unresolved,true);assert.equal(result.signals.backup_failed,false);assert.equal(result.alertsEnabled,false);assert.equal(calls,1);
});
test('healthy service cannot hide a missed monitor heartbeat; no email without exact approved destination',async()=>{
 const result=await checkContinuity({platform:'Quenvira',evidence:{lastMonitorAt:1,maxMonitorAgeMs:1000},alert:{enabled:true,approvedDestination:'unapproved@example.invalid',key:'fixture',from:'fixture@example.invalid'}},{now:100000,transport:async()=>new Response('{"status":"ok"}')});
 assert.equal(result.signals.service_outage,false);assert.equal(result.signals.monitor_missed,true);assert.equal(result.alertsEnabled,false);assert.equal(result.providerAccepted,0);
});
test('explicit alert activation uses the CCS destination and stable incident keys without claiming delivery',async()=>{
 const calls=[];const result=await checkContinuity({platform:'Adverquay',alert:{enabled:true,approvedDestination:'charles@ccscreativetech.co.uk',key:'fixture-never-real',from:'fixture@example.invalid'}},{now:100000,transport:async(url,options)=>{calls.push({url,options});return url.includes('resend.com')?new Response('{}'):new Response('bad',{status:503});}});
 assert.equal(calls.length,2);assert.deepEqual(JSON.parse(calls[1].options.body).to,['charles@ccscreativetech.co.uk']);assert.equal(result.providerAccepted,1);assert.equal(result.deliveryVerified,false);assert.equal(JSON.stringify(result).includes('fixture-never-real'),false);
});
test('payment, security, application-error and scheduled-task signals are prepared without claiming activation',async()=>{
 const {continuityHealth}=await import('../server/continuity-health.mjs');
 const now=100000;
 let s=continuityHealth({now,paymentWebhookFailureAt:90000,securityIncidentAt:90000,applicationErrorAt:90000,expectedTask:true,lastTaskAt:1,maxTaskAgeMs:1000});
 assert.deepEqual([s.payment_webhook_failed,s.security_incident,s.application_error,s.task_missed],[true,true,true,true]);
 s=continuityHealth({now,paymentWebhookFailureAt:90000,paymentWebhookSuccessAt:95000,securityIncidentAt:90000,securityIncidentResolvedAt:95000,applicationErrorAt:90000,applicationErrorResolvedAt:95000,expectedTask:true,lastTaskAt:99000,maxTaskAgeMs:1000});
 assert.deepEqual([s.payment_webhook_failed,s.security_incident,s.application_error,s.task_missed],[false,false,false,false]);
});
