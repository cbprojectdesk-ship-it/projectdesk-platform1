import test from 'node:test';import assert from 'node:assert/strict';
import {handle} from '../server/api.mjs';
import {database,setup,ORIGIN,fixed} from './support/database.mjs';
import {recordProviderDispute,adminReviewBillingRequest} from '../server/billing-requests.mjs';
import {billingConfig,startTrial,PLAN_TERMS_VERSION} from '../server/subscriptions.mjs';
const env={QUENVIRA_CCS_ADMIN_IDS:'ccs-admin'};
async function call(db,path,body,user='alice',billingEnv=env){
 const headers={'oai-authenticated-user-id':user,'oai-authenticated-user-email':user+'@example.com'};if(body!==undefined){headers.origin=ORIGIN;headers['content-type']='application/json'}
 const response=await handle(new Request(ORIGIN+'/api/quenvira/'+path,{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)}),db,{now:fixed,bucket:db.bucket,pilotEmails:user+'@example.com',billingEnv});return {status:response.status,body:await response.json()};
}
test('manager records a refund request for human review without moving money',async()=>{
 const db=database(),w=await setup(db);try{
  const created=await call(db,'workspaces/'+w+'/billing-requests',{kind:'refund',details:'First subscription payment refund requested within 14 days.',customerType:'consumer'});
  assert.equal(created.status,201);assert.equal(created.body.kind,'refund');assert.equal(created.body.status,'open');
  const listed=await call(db,'workspaces/'+w+'/billing-requests');assert.equal(listed.status,200);assert.equal(listed.body.requests.length,1);assert.match(listed.body.requests[0].eligibility,/requiresHumanReview/);assert.match(listed.body.requests[0].eligibility,/consumerRightsApply/);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM account_restrictions').get().n,0);assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM invoice_outbox WHERE status='queued'").get().n,0);
 }finally{db.sqlite.close()}
});
test('staff cannot create or read billing requests',async()=>{
 const db=database(),w=await setup(db);try{
  const staff=await call(db,'workspaces/'+w+'/commands',{action:'staff.add',data:{name:'Fictional worker',role:'Cleaner',capacity:480},revision:0,requestId:crypto.randomUUID()});assert.equal(staff.status,200);
  db.sqlite.prepare("INSERT INTO memberships(workspace_id,user_id,role,staff_id) VALUES(?,?,'staff',?)").run(w,'worker',staff.body.result.id);
  assert.equal((await call(db,'workspaces/'+w+'/billing-requests',undefined,'worker')).status,403);
  assert.equal((await call(db,'workspaces/'+w+'/billing-requests',{kind:'refund',details:'Please refund this payment in full.'},'worker')).status,403);
 }finally{db.sqlite.close()}
});
test('CCS administrator reviews a billing request and records the outcome; ordinary users cannot',async()=>{
 const db=database(),w=await setup(db);try{
  const created=await call(db,'workspaces/'+w+'/billing-requests',{kind:'refund',details:'First payment refund requested for review.'});
  assert.equal((await call(db,'admin/billing/requests',undefined,'alice')).status,403);
  const pending=await call(db,'admin/billing/requests',undefined,'ccs-admin');assert.equal(pending.status,200);assert.equal(pending.body.requests.length,1);
  assert.equal((await call(db,'admin/billing/requests/'+created.body.id,{action:'approve',note:'Reviewed against the approved policy.'},'ccs-admin')).status,200);
  const reviewed=await call(db,'workspaces/'+w+'/billing-requests');assert.equal(reviewed.body.requests[0].status,'approved');assert.equal(reviewed.body.requests[0].decision,'approve');assert.match(reviewed.body.requests[0].outcome,/approved policy/);
 }finally{db.sqlite.close()}
});
test('a provider dispute is recorded idempotently and does not automatically restrict the account',async()=>{
 const db=database(),w=await setup(db);try{
  const first=await recordProviderDispute(db,{workspace:w,providerReference:'evt_dispute_fixture',now:fixed().toISOString()});const second=await recordProviderDispute(db,{workspace:w,providerReference:'evt_dispute_fixture',now:fixed().toISOString()});
  assert.equal(first.id,second.id);assert.equal(db.sqlite.prepare("SELECT COUNT(*) n FROM billing_requests WHERE kind='dispute'").get().n,1);assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM account_restrictions').get().n,0);
  await assert.rejects(adminReviewBillingRequest(db,{id:first.id,action:'approve',note:'Reviewed with sufficient evidence.',actor:{userId:'manager',ccsAdmin:false},now:fixed().toISOString()}),/CCS administrator/);
 }finally{db.sqlite.close()}
});

test('a plan-change request records immediate-upgrade or next-renewal direction without changing the provider subscription',async()=>{
 const db=database(),w=await setup(db);
 const billingEnv={QUENVIRA_BILLING_MODE:'test',STRIPE_RESTRICTED_KEY:'rk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',STRIPE_PORTAL_CONFIGURATION:'bpc_fixture',QUENVIRA_SITE_ORIGIN:ORIGIN,QUENVIRA_TERMS_VERSION:PLAN_TERMS_VERSION,QUENVIRA_PLAN_CATALOG:'solo-team-v1',STRIPE_SOLO_PRICE_ID:'price_solo',STRIPE_TEAM_PRICE_ID:'price_team',QUENVIRA_SELF_SERVE:'yes'};
 const config=billingConfig(billingEnv);assert.ok(config);await startTrial(db,w,fixed().toISOString());
 try{
  const created=await call(db,'workspaces/'+w+'/billing-requests',{kind:'plan-change',targetPlan:'solo',details:'Move from Team to Solo at the next renewal.'},'alice',billingEnv);
  assert.equal(created.status,201);const listed=await call(db,'workspaces/'+w+'/billing-requests',undefined,'alice',billingEnv);assert.equal(listed.body.requests.length,1);const eligibility=JSON.parse(listed.body.requests[0].eligibility);assert.equal(eligibility.direction,'downgrade');assert.equal(eligibility.effective,'next-renewal');assert.equal(eligibility.requiresConfirmation,true);assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM subscription_events').get().n,0);
 }finally{db.sqlite.close()}
});
