import test from 'node:test';
import assert from 'node:assert/strict';
import {handle} from '../server/api.mjs';
import {database,setup,fixtures,request,ORIGIN,fixed} from './support/database.mjs';
import {startTrial,PLAN_TERMS_VERSION,billingConfig} from '../server/subscriptions.mjs';
import {NAMED_USER_TERMS_VERSION,seatUsage,seatPolicy} from '../server/licensing.mjs';
import {fitsPlan} from '../server/plans.mjs';
import {securityNotification,securityNotificationCatalog} from '../server/security-notifications.mjs';

const env={QUENVIRA_BILLING_MODE:'test',STRIPE_RESTRICTED_KEY:'rk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',STRIPE_PORTAL_CONFIGURATION:'bpc_fixture',QUENVIRA_SITE_ORIGIN:ORIGIN,QUENVIRA_TERMS_VERSION:PLAN_TERMS_VERSION,QUENVIRA_PLAN_CATALOG:'solo-team-v2',STRIPE_SOLO_PRICE_ID:'price_solo',STRIPE_TEAM_PRICE_ID:'price_team',STRIPE_TEAM10_PRICE_ID:'price_team10',STRIPE_TEAM15_PRICE_ID:'price_team15',STRIPE_TEAM20_PRICE_ID:'price_team20',QUENVIRA_SELF_SERVE:'yes',QUENVIRA_CCS_ADMIN_IDS:'ccs-admin',QUENVIRA_SEAT_POLICY:'owner-inclusive'};
const config=billingConfig(env),terms={acceptTerms:true,termsVersion:PLAN_TERMS_VERSION,acceptNamedUserTerms:true,namedUserTermsVersion:NAMED_USER_TERMS_VERSION};
const headers=user=>({'oai-authenticated-user-id':user,'oai-authenticated-user-email':user+'@example.com'});
async function call(db,path,body,user='alice',extraHeaders={}){
 const requestHeaders={...headers(user),...extraHeaders};if(body!==undefined){requestHeaders.origin=ORIGIN;requestHeaders['content-type']='application/json'}
 const response=await handle(new Request(ORIGIN+'/api/quenvira/'+path,{method:body===undefined?'GET':'POST',headers:requestHeaders,body:body===undefined?undefined:JSON.stringify(body)}),db,{now:fixed,bucket:db.bucket,pilotEmails:'alice@example.com',billingEnv:env,billingClient:{}});
 return {status:response.status,body:await response.json()};
}
async function teamFixture(){const db=database(),w=await setup(db);await startTrial(db,w,fixed().toISOString());return {db,w};}
async function fourStaff(db,w){const result=[];for(let n=0;n<4;n++){const current=await call(db,'workspaces/'+w);const r=await call(db,'workspaces/'+w+'/commands',{action:'staff.add',data:{name:'Seat '+n,role:'Cleaner',capacity:480},revision:current.body.revision,requestId:crypto.randomUUID()});assert.equal(r.status,200);result.push(r.body.result.id)}return result}

test('seat policy is owner-inclusive across the approved five bands',()=>{
 assert.deepEqual(seatPolicy({}),{id:'legacy-staff-slots',ownerConsumesSeat:false});
 assert.deepEqual(seatPolicy({QUENVIRA_SEAT_POLICY:'owner-inclusive'}),{id:'owner-inclusive',ownerConsumesSeat:true});
 assert.throws(()=>seatPolicy({QUENVIRA_SEAT_POLICY:'staff-only'}),/Unknown seat policy/);
 const people=Array.from({length:4},(_,n)=>({id:'s'+n,active:true}));
 for(const plan of config.plans){
  const seats=seatUsage({staff:people},plan,2,seatPolicy({QUENVIRA_SEAT_POLICY:'owner-inclusive'}));
  assert.equal(seats.allocated,5);assert.equal(seats.allowance,plan.maxPeople);assert.equal(seats.remaining,Math.max(0,plan.maxPeople-5));assert.equal(seats.pendingInvitations,2);assert.equal(seats.availableForInvite,Math.max(0,plan.maxPeople-7));
 }
 assert.equal(seatUsage({staff:[{id:'inactive',active:false}]},config.plans[0],0).activeStaff,0);
 // Existing approved enforcement is the legacy staff-slot policy. Owner-inclusive is configurable but not silently enabled.
 const four=Array.from({length:4},(_,n)=>({id:'four'+n,active:true})),five=[...four,{id:'five',active:true}],team=config.plans.find(p=>p.id==='team');
 assert.equal(seatUsage({staff:four},team,0,seatPolicy({})).allocated,4);assert.equal(seatUsage({staff:four},team,0,seatPolicy({})).remaining,1);assert.equal(seatUsage({staff:four},team,0,seatPolicy({QUENVIRA_SEAT_POLICY:'owner-inclusive'})).allocated,5);assert.equal(seatUsage({staff:four},team,0,seatPolicy({QUENVIRA_SEAT_POLICY:'owner-inclusive'})).remaining,0);
 assert.equal(fitsPlan({staff:five},0,team,seatPolicy({})),true);assert.equal(fitsPlan({staff:five},0,team,seatPolicy({QUENVIRA_SEAT_POLICY:'owner-inclusive'})),false);
});

test('owner-inclusive policy does not double-count an owner who also has a staff profile',()=>{
 const plan={maxPeople:5,maxStaff:5,maxStaffAccounts:4,staffAccess:true},owner={id:'owner',active:true},four=Array.from({length:4},(_,n)=>({id:'four'+n,active:true})),policy={ownerConsumesSeat:true,ownerStaffId:'owner'},state={staff:[owner,...four]};
 assert.equal(fitsPlan(state,4,plan,policy),true);
 assert.equal(seatUsage(state,plan,0,policy).allocated,5);
 assert.equal(seatUsage(state,plan,0,policy).ownerStaffId,'owner');
 assert.equal(fitsPlan({staff:[...state.staff,{id:'fifth',active:true}]},5,plan,policy),false);
});

test('named-user terms are mandatory at registration and checkout and are recorded with identity and timestamp',async()=>{
 const db=database();try{
  assert.equal((await call(db,'workspaces',{name:'No licence acceptance'})).status,400);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM workspaces').get().n,0);
  const created=await call(db,'workspaces',{name:'Licensed business',...terms});assert.equal(created.status,201);
  const account=db.sqlite.prepare('SELECT * FROM subscription_accounts').get();
  assert.equal(account.named_user_terms_version,NAMED_USER_TERMS_VERSION);assert.equal(account.named_user_terms_accepted_by,'alice');assert.ok(account.named_user_terms_accepted_at);
  const subscription=await call(db,'workspaces/'+created.body.workspaceId+'/subscription');assert.equal(subscription.body.namedUserTermsAccepted,true);assert.equal(subscription.body.namedUserTermsVersion,NAMED_USER_TERMS_VERSION);assert.equal(subscription.body.seats.policy,'owner-inclusive');
  assert.equal((await call(db,'workspaces/'+created.body.workspaceId+'/subscription',{action:'checkout',plan:'solo',acceptTerms:true,termsVersion:PLAN_TERMS_VERSION})).status,400);
 }finally{db.sqlite.close()}
});

test('the owner plus four staff fill the Team allowance; the fifth active profile and another invitation are rejected atomically',async()=>{
 const {db,w}=await teamFixture();try{
  await fourStaff(db,w);
  const before=await request(db,'workspaces/'+w);
  const current=await call(db,'workspaces/'+w);assert.equal((await call(db,'workspaces/'+w+'/commands',{action:'staff.add',data:{name:'Fifth',role:'Cleaner',capacity:480},revision:current.body.revision,requestId:crypto.randomUUID()})).status,409);
  assert.equal((await call(db,'workspaces/'+w+'/invitations',{email:'fifth@example.com',staffId:before.body.state.staff[0].id})).status,409);
  const report=await call(db,'workspaces/'+w+'/security');
  assert.equal(report.status,200);assert.deepEqual(report.body.seats,{policy:'owner-inclusive',ownerSeats:1,activeStaff:4,allocated:5,allowance:5,remaining:0,pendingInvitations:0,availableForInvite:0,overLimit:false});
  assert.equal((await call(db,'workspaces/'+w+'/security',undefined,'worker')).status,404);
 }finally{db.sqlite.close()}
});

test('an owner staff profile is excluded from both seat display and invitation reservation',async()=>{
 const {db,w}=await teamFixture();try{
  const ids=await fourStaff(db,w);
  db.sqlite.prepare("UPDATE memberships SET staff_id=? WHERE workspace_id=? AND user_id='alice'").run(ids[0],w);
  const report=await call(db,'workspaces/'+w+'/security');
  assert.equal(report.status,200);assert.equal(report.body.seats.activeStaff,3);assert.equal(report.body.seats.allocated,4);assert.equal(report.body.seats.remaining,1);
  assert.equal((await call(db,'workspaces/'+w+'/invitations',{email:'seat@example.com',staffId:ids[1]})).status,201);
  assert.equal((await call(db,'workspaces/'+w+'/invitations',{email:'overflow@example.com',staffId:ids[2]})).status,409);
 }finally{db.sqlite.close()}
});

test('two simultaneous invitation attempts cannot reserve the same final seat',async()=>{
 const {db,w}=await teamFixture();try{
  for(let n=0;n<3;n++){const current=await call(db,'workspaces/'+w);assert.equal((await call(db,'workspaces/'+w+'/commands',{action:'staff.add',data:{name:'Concurrent '+n,role:'Cleaner',capacity:480},revision:current.body.revision,requestId:crypto.randomUUID()})).status,200)}
  const staffId=(await call(db,'workspaces/'+w)).body.state.staff[0].id;
  const [first,second]=await Promise.all([call(db,'workspaces/'+w+'/invitations',{email:'race1@example.com',staffId}),call(db,'workspaces/'+w+'/invitations',{email:'race2@example.com',staffId})]);
  assert.deepEqual([first.status,second.status].sort(),[201,409]);assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM invitations').get().n,1);
 }finally{db.sqlite.close()}
});

test('one staff seat cannot be linked to a second authentication identity',async()=>{
 const {db,w}=await teamFixture();try{
  const person=await fixtures(db,w);const first=await call(db,'workspaces/'+w+'/invitations',{email:'worker@example.com',staffId:person.staffId});assert.equal(first.status,201);
  assert.equal((await call(db,'invitations/accept',{token:first.body.token},'worker')).status,200);
  const second=await call(db,'workspaces/'+w+'/invitations',{email:'worker2@example.com',staffId:person.staffId});assert.equal(second.status,201);
  const rejected=await call(db,'invitations/accept',{token:second.body.token},'worker2');assert.equal(rejected.status,409);assert.match(rejected.body.error,/named staff seat/i);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM memberships WHERE role='staff' AND staff_id=?").get(person.staffId).n,1);
 }finally{db.sqlite.close()}
});

test('risk signals are pseudonymous, configurable and advisory; three personal devices do not create a warning',async()=>{
 const db=database();try{const w=await setup(db);
  for(const [i,device] of ['desktop','mobile','tablet'].entries())assert.equal((await call(db,'workspaces/'+w,undefined,'alice',{'user-agent':'Chrome/'+i+' '+device,'cf-connecting-ip':'192.0.2.'+(i+1),'cf-ipcountry':'GB'})).status,200);
  let report=await call(db,'workspaces/'+w+'/security',undefined,'alice',{'user-agent':'Chrome/0 desktop','cf-connecting-ip':'192.0.2.1','cf-ipcountry':'GB'});assert.equal(report.body.warnings.length,0);assert.equal(report.body.retentionDays,30);
  for(let i=0;i<7;i++)assert.equal((await call(db,'workspaces/'+w,undefined,'alice',{'user-agent':'Chrome/'+i+' client-'+i,'cf-connecting-ip':'198.51.100.'+i,'cf-ipcountry':i%2?'GB':'FR'})).status,200);
  report=await call(db,'workspaces/'+w+'/security',undefined,'alice',{'user-agent':'Chrome/0 desktop','cf-connecting-ip':'192.0.2.1','cf-ipcountry':'GB'});assert.ok(report.body.warnings.some(c=>c.kind==='multiple-clients'));
  const serialized=JSON.stringify(report.body);assert.equal(serialized.includes('198.51.100.'),false);assert.equal(serialized.includes('Chrome/'),false);
  const matching=db.sqlite.prepare("SELECT * FROM security_cases WHERE kind='multiple-clients'").get();assert.ok(matching);assert.equal(matching.status,'open');
  const reviewed=await call(db,'workspaces/'+w+'/security',{action:'review-case',id:matching.id,caseAction:'dismiss',note:'Fictional false-positive exercise'});assert.equal(reviewed.status,200);assert.equal(reviewed.body.status,'dismissed');
  assert.equal(db.sqlite.prepare('SELECT status FROM security_cases WHERE id=?').get(matching.id).status,'dismissed');assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM security_case_actions').get().n,1);
 }finally{db.sqlite.close()}
});

test('a CCS administrator can review and restrict a staff account only after a recorded human review, then reinstate it',async()=>{
 const db=database();try{const w=await setup(db),person=await fixtures(db,w);
  db.sqlite.prepare("INSERT INTO memberships (workspace_id,user_id,role,staff_id) VALUES (?,?,'staff',?)").run(w,'worker',person.staffId);
  const at=fixed().toISOString();db.sqlite.prepare("INSERT INTO security_cases (id,workspace_id,subject_user_id,subject_staff_id,kind,severity,status,summary,evidence,created_at,updated_at) VALUES ('case-admin',?,? ,?,'suspected-sharing','medium','open','Fictional review case','{}',?,?)").run(w,'worker',person.staffId,at,at);
  assert.equal((await call(db,'admin/security/cases')).status,403);
  const administrator=await call(db,'admin/security/cases',undefined,'ccs-admin');assert.equal(administrator.status,200);
  assert.equal((await call(db,'admin/security/cases/case-admin',{action:'restrict',note:'Human review completed; proportionate restriction.'},'ccs-admin')).status,200);
  assert.equal((await request(db,'workspaces/'+w,undefined,'worker')).status,403);
  assert.equal((await call(db,'admin/security/cases/case-admin',{action:'reinstate',note:'Appeal reviewed and access reinstated.'},'ccs-admin')).status,200);
  assert.equal((await request(db,'workspaces/'+w,undefined,'worker')).status,200);
  assert.equal(db.sqlite.prepare("SELECT COUNT(*) AS n FROM account_restrictions WHERE status='active'").get().n,0);
  assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM security_case_actions WHERE case_id=?').get('case-admin').n,2);
 }finally{db.sqlite.close()}
});

test('notification preparation is isolated and covers the subscription-protection workflow',()=>{
 const templates=securityNotificationCatalog();for(const name of ['suspicious_login','verification','credential_sharing','seat_limit','upgrade_required','formal_warning','restriction','payment_failed','payment_dispute','refund_review','package_change','resolved'])assert.ok(templates.some(t=>t.template===name));
 const message=securityNotification('formal_warning',{businessName:'Fictional Cleaning Co'});assert.match(message.subject,/fair-use/);assert.match(message.text,/warning/);assert.equal(typeof globalThis.fetch,'function');
 assert.equal(securityNotificationCatalog().length,12);
});
