import test from 'node:test';import assert from 'node:assert/strict';
import {POLICY,failedRenewalGrace,refundEligibility,customerDataRecovery,planChangeDirection,notificationRetentionState} from '../server/billing-policy.mjs';
const at='2026-12-01T12:00:00.000Z',now=Date.parse(at),seconds=Math.floor(now/1000),subscription={id:'sub_policy',status:'past_due'},invoice={status:'open',amount_remaining:799,attempted:true,created:seconds,status_transitions:{finalized_at:seconds}};
test('legacy staff slots and cancellation remain the approved defaults',()=>{assert.equal(POLICY.staffLicensing,'legacy-staff-slots');assert.equal(POLICY.cancellation,'anytime');assert.equal(POLICY.graceDays,7);assert.equal(POLICY.refundWindowDays,14);assert.equal(POLICY.dataRecoveryDays,90);assert.equal(POLICY.notificationRetentionDays,30);});
test('grace is seven calendar days from the failed renewal attempt and then expires closed',()=>{
 const start=failedRenewalGrace({subscription,invoice,now});assert.equal(start.active,true);assert.equal(start.daysRemaining,7);assert.equal(start.endsAt,'2026-12-08T12:00:00.000Z');
 assert.equal(failedRenewalGrace({subscription,invoice,now:now+7*86400000}).active,false);
 assert.equal(failedRenewalGrace({subscription:{...subscription,status:'active'},invoice,now}).active,false);
 assert.equal(failedRenewalGrace({subscription,invoice:{...invoice,status:'paid',amount_remaining:0},now}).active,false);
 assert.equal(failedRenewalGrace({subscription,invoice:{...invoice,attempted:false,attempt_count:0},now}).active,false);
});
test('first-payment refunds use a 14-day window and all refunds need human review',()=>{
 const first='2026-11-20T00:00:00.000Z';
 assert.deepEqual([refundEligibility({firstPaymentAt:first,requestedAt:'2026-11-21T00:00:00.000Z'}).eligible,refundEligibility({firstPaymentAt:first,requestedAt:'2026-11-21T00:00:00.000Z'}).requiresHumanReview],[true,true]);
 assert.equal(refundEligibility({firstPaymentAt:first,requestedAt:'2026-12-05T00:00:00.000Z'}).eligible,false);
 assert.equal(refundEligibility({firstPaymentAt:first,requestedAt:'2026-11-21T00:00:00.000Z',firstPayment:false}).status,'individual-review');
 assert.equal(refundEligibility({firstPaymentAt:first,requestedAt:'2026-11-21T00:00:00.000Z',customerType:'consumer'}).consumerRightsApply,true);
});
test('paid-access expiry opens a 90-day recovery period while financial and security records stay distinct',()=>{
 const paidThrough='2026-12-31T00:00:00.000Z';
 assert.equal(customerDataRecovery({paidThrough,now:Date.parse('2026-12-01T00:00:00.000Z')}).status,'paid-access');
 const recovery=customerDataRecovery({paidThrough,now:Date.parse('2027-01-15T00:00:00.000Z')});assert.equal(recovery.status,'recovery');assert.equal(recovery.recoveryUntil,'2027-03-31T00:00:00.000Z');assert.equal(recovery.financialRecordsRetained,'statutory');assert.equal(recovery.securityRecordsRetained,'policy');
 assert.equal(customerDataRecovery({paidThrough,now:Date.parse('2027-04-01T00:00:00.000Z')}).status,'expired');
 assert.equal(customerDataRecovery({paidThrough,now:Date.parse('2027-01-15T00:00:00.000Z'),legalHold:true}).status,'legal-hold');
});
test('upgrades are immediate with proration disclosure; downgrades take effect at renewal',()=>{
 const solo={id:'solo',amount:799},team={id:'team',amount:1499};
 assert.deepEqual(planChangeDirection({currentPlan:solo,targetPlan:team}),{allowed:true,direction:'upgrade',effective:'immediate',requiresConfirmation:true,prorationDisclosureRequired:true});
 assert.deepEqual(planChangeDirection({currentPlan:team,targetPlan:solo}),{allowed:true,direction:'downgrade',effective:'next-renewal',requiresConfirmation:true,prorationDisclosureRequired:false});
 assert.equal(planChangeDirection({currentPlan:solo,targetPlan:solo}).allowed,false);
});
test('resolved notification content is eligible for 30-day cleanup; holds and unresolved records are preserved',()=>{
 assert.equal(notificationRetentionState({resolvedAt:'2026-11-01T00:00:00.000Z',now}).status,'eligible');
 assert.equal(notificationRetentionState({resolvedAt:at,now}).status,'retained');
 assert.equal(notificationRetentionState({resolvedAt:null,now}).status,'unresolved');
 assert.equal(notificationRetentionState({resolvedAt:'2026-11-01T00:00:00.000Z',now,held:true}).status,'held');
});
