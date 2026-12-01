import {runEmailRetention,createNotificationHold,releaseNotificationHold} from './email-retention.mjs';
import {stripeFailureDiagnostic} from './stripe-diagnostics.mjs';
import {publicPlans,selectPlan,fitsPlan,LARGE_TEAM_MESSAGE} from './plans.mjs';
import * as F from './team-features.mjs';
import {websiteEnquiry} from './website-enquiries.mjs';
import {jobPhotoKey,decodeJobPhoto,prepareJobPhoto} from './job-photos.mjs';
import {EmailProblem,assertRecipientAvailable,authoriseDispatcher,emailConfig,prepareDelivery,enqueueStatement,deliveryHistory,dispatchEmails,emailWebhook} from './invoice-delivery.mjs';
import {health} from './health.mjs';
import {billingReview,billingConfig,liveVerificationConfig,stripeClient,startTrial,entitlement,checkout,portal,webhook,assertDeletable,SubscriptionProblem,TERMS_VERSION,assertServiceTerms,serviceTermsAccepted,acceptServiceTerms,firstPaidInvoiceAt} from './subscriptions.mjs';
import {createBillingRequest,listBillingRequests,adminBillingRequests,adminReviewBillingRequest,refundRequestEligibility} from './billing-requests.mjs';
import {planChangeDirection} from './billing-policy.mjs';
import {createBusinessBackup,prepareBusinessRestore,BACKUP_LIMIT} from './business-backup.mjs';
import {photoKey,decodePhoto,setStaffPhoto} from './staff-photos.mjs';
import {saveSupplier,issueInvoice,creditInvoice,assertFinancialRestore} from './billing.mjs';
import * as D from './domain.mjs';
import {mayCreateWorkspace} from './enrollment.mjs';
import {verifyIdentityProof} from './identity-proof.mjs';
import {LicensingProblem,NAMED_USER_TERMS_VERSION,NAMED_USER_NOTICE,assertNamedUserTerms,recordNamedUserTerms,namedUserTermsAccepted,seatUsage,seatPolicy,riskPolicy,recordClientAndSignals,securityOverview,reviewCase,isCcsAdmin,adminCases,adminCase,activeRestriction,restrictedAccount} from './licensing.mjs';
import {securityNotificationCatalog} from './security-notifications.mjs';
const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
class Problem extends Error{constructor(status,message){super(message);this.status=status}}
const problem=(status,message)=>{throw new Problem(status,message)};
const empty=()=>({version:1,customers:[],staff:[],jobs:[],invoices:[],audit:[]});
const id=()=>crypto.randomUUID();
const today=now=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
const hashToken=async token=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)))).map(b=>b.toString(16).padStart(2,'0')).join('');
const validId=v=>typeof v==='string'&&/^[\w-]{1,100}$/.test(v);
const manager=m=>{if(m.role!=='manager')problem(403,'Manager access required.')};
function project(state,m){
 if(m.role==='manager')return state;
 const jobs=state.jobs.filter(j=>j.staffId===m.staff_id).map(({price,invoiceId,quoteId,...j})=>j);
 const customerIds=new Set(jobs.map(j=>j.customerId));
 return {version:1,jobs,customers:state.customers.filter(c=>customerIds.has(c.id)).map(({email,active,checklistTemplate,...c})=>c),staff:state.staff.filter(s=>s.id===m.staff_id),invoices:[],audit:[],availability:(state.availability||[]).filter(r=>r.staffId===m.staff_id),leaveRequests:(state.leaveRequests||[]).filter(r=>r.staffId===m.staff_id),notifications:F.notificationsFor(state,{role:m.role,staffId:m.staff_id})};
}
async function readBody(request,maximum=16384){
 if(!request.headers.get('content-type')?.startsWith('application/json'))problem(415,'Use JSON requests.');
 if(Number(request.headers.get('content-length')||0)>maximum)problem(413,'Request too large.');
 const reader=request.body?.getReader();if(!reader)problem(400,'JSON body required.');let size=0,chunks=[];
 while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>maximum){await reader.cancel();problem(413,'Request too large.')}chunks.push(value)}
 try{const bytes=new Uint8Array(size);let n=0;for(const c of chunks){bytes.set(c,n);n+=c.length}const value=JSON.parse(new TextDecoder().decode(bytes));if(!value||typeof value!=='object'||Array.isArray(value))problem(400,'JSON object required.');return value}catch(e){if(e instanceof Problem)throw e;problem(400,'Invalid JSON.');}
}
async function consumeCommandAttempt(db,workspace,user,timestamp,limit=120){
 const windowStart=new Date(Math.floor(Date.parse(timestamp)/60000)*60000).toISOString();
 // Keep the counter bounded on a long-lived account. One day is sufficient
 // because the active minute is all this limiter needs.
 await db.prepare('DELETE FROM command_attempts WHERE workspace_id=? AND user_id=? AND window_start < ?').bind(workspace,user,new Date(Date.parse(timestamp)-24*60*60*1000).toISOString()).run();
 const row=await db.prepare('INSERT INTO command_attempts (workspace_id,user_id,window_start,count) VALUES (?,?,?,1) ON CONFLICT(workspace_id,user_id,window_start) DO UPDATE SET count=count+1 RETURNING count').bind(workspace,user,windowStart).first();
 if(Number(row?.count)>limit)problem(429,'Too many requests. Wait a minute and try again.');
}
async function membership(db,workspace,user){
 if(!validId(workspace))problem(404,'Workspace not found.');
 const m=await db.prepare('SELECT * FROM memberships WHERE workspace_id = ? AND user_id = ?').bind(workspace,user).first();
 if(!m||!['manager','staff'].includes(m.role))problem(404,'Workspace not found.');return m;
}
async function load(db,workspace){const row=await db.prepare('SELECT * FROM workspaces WHERE id = ?').bind(workspace).first();if(!row)problem(404,'Workspace not found.');let state;try{state=JSON.parse(row.document)}catch{problem(503,'Workspace data needs recovery.')}if(!D.validateState(state))problem(503,'Workspace data needs recovery.');return {row,state}}
/** @param {Request} request @param {D1Database | undefined} db @param {{now?: () => Date, bucket?: R2Bucket, pilotEmails?: string, billingEnv?: Cloudflare.Env, billingClient?: any, emailDispatchLimit?: number}} [options] */
export async function handle(request,db,{now=()=>new Date(),bucket,pilotEmails,billingEnv={},billingClient,emailDispatchLimit=5}={}){
 try{
  if(new URL(request.url).pathname==='/api/quenvira/website-enquiry')return websiteEnquiry(request,{...billingEnv,BUCKET:bucket});
  if(new URL(request.url).pathname==='/api/quenvira/health')return health(request,db,{bucket,billingEnv});
  const requestPath=new URL(request.url).pathname;
  const billingPath=requestPath==='/api/quenvira/subscription-webhook';
  if(requestPath==='/api/quenvira/subscription-webhook/live'){
   const config=liveVerificationConfig(billingEnv);
   return json(await webhook(request,undefined,config,config?(billingClient||await stripeClient(config)):null));
  }
  // Webhooks authenticate their raw body independently of browser identity/CSRF.
  if(requestPath==='/api/quenvira/email-dispatch'){await authoriseDispatcher(request,billingEnv);return json(await dispatchEmails(db,emailConfig(billingEnv),{now}))}
  if(requestPath==='/api/quenvira/email-webhook')return json(await emailWebhook(request,db,billingEnv,{now}));
  if(billingPath){const config=billingConfig(billingEnv);return json(await webhook(request,db,config,config?(billingClient||await stripeClient(config)):null))}
  // Sites dispatch must overwrite identity headers and keep the Worker origin private.
  const user=request.headers.get('oai-authenticated-user-id');
  const email=request.headers.get('oai-authenticated-user-email');
  // Be strict about the identity the managed host supplies. A malformed or
  // oversized identity is treated as unauthenticated rather than used as a
  // user ID or returned to the browser.
  if(!user||!email||user.length>100||email.length>200||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))problem(401,'Sign in with ChatGPT to continue.');
  const identityProofSecret=billingEnv.QUENVIRA_IDENTITY_PROOF_SECRET;
  if(identityProofSecret&&!await verifyIdentityProof(request,user,email,identityProofSecret))problem(401,'Sign in with ChatGPT to continue.');
  if(!db)problem(503,'Persistent storage is not configured.');
  const url=new URL(request.url),path=url.pathname.replace(/^\/api\/quenvira\/?/,'').split('/').filter(Boolean);
  const timestamp=now().toISOString(),asOf=today(new Date(timestamp));
  const config=billingConfig(billingEnv);let client=billingClient;
  const getClient=async()=>client||(client=await stripeClient(config));
  if(!['GET','POST'].includes(request.method))problem(405,'Method not allowed.');
  if(request.method==='POST'){
   if(request.headers.get('origin')!==url.origin||request.headers.get('sec-fetch-site')==='cross-site')problem(403,'Same-origin request required.');
  }
  if(path.length===1&&path[0]==='session'&&request.method==='GET'){
   const result=await db.prepare('SELECT w.id, w.name, m.role FROM workspaces w JOIN memberships m ON m.workspace_id = w.id WHERE m.user_id = ? ORDER BY w.created_at').bind(user).all();
   return json({user:{id:user,email},workspaces:result.results,today:asOf,documentMode:config?.mode==='live'?'live':'test',canCreateWorkspace:mayCreateWorkspace(email,pilotEmails)||!!config?.selfServe,namedUserTermsVersion:NAMED_USER_TERMS_VERSION,namedUserTermsNotice:NAMED_USER_NOTICE,...(config?{termsVersion:config.termsVersion||TERMS_VERSION,termsUrl:config.plans?'/subscription-terms-solo-team.html':'/subscription-terms.html'}:{})});
  }
  if(path.join('/')==='invitations/accept'&&request.method==='POST'){
   const body=await readBody(request);if(typeof body.token!=='string'||!/^[a-f0-9-]{72}$/.test(body.token))problem(400,'Invalid invitation.');
   const hash=await hashToken(body.token);
   const invitation=await db.prepare('SELECT * FROM invitations WHERE hash = ?').bind(hash).first();
   if(!invitation||invitation.email!==email.toLowerCase()||invitation.expires_at<=timestamp||(invitation.accepted_by&&invitation.accepted_by!==user))problem(403,'Invitation is unavailable for this account.');
   if(await restrictedAccount(db,user))problem(403,'This account is restricted pending human review. Contact CCS to request review, reinstatement or an appeal.');
   let staffSeatLimit=2147483647;
   if(config?.plans){const access=await entitlement(db,invitation.workspace_id,config,await getClient(),Date.parse(timestamp));if(!access.canWrite||!access.staffAccess)problem(403,'This plan does not allow staff sign-in. Ask the manager to review the subscription.');staffSeatLimit=selectPlan(config,access.plan).maxStaffAccounts;}
   const {state}=await load(db,invitation.workspace_id);if(!state.staff.some(s=>s.id===invitation.staff_id&&s.active!==false))problem(409,'This staff record is no longer available.');
   const existing=await db.prepare('SELECT * FROM memberships WHERE workspace_id = ? AND user_id = ?').bind(invitation.workspace_id,user).first();
   if(existing&&(existing.role!=='staff'||existing.staff_id!==invitation.staff_id))problem(409,'This account already has a different membership.');
   const seated=await db.prepare("SELECT user_id FROM memberships WHERE workspace_id=? AND role='staff' AND staff_id=?").bind(invitation.workspace_id,invitation.staff_id).first();
   if(seated&&seated.user_id!==user)problem(409,'This named staff seat is already linked to another account. Each named user needs their own seat.');
   const seats=await db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE workspace_id=? AND role='staff'").bind(invitation.workspace_id).first();
   if(!existing&&seats.n>=staffSeatLimit)problem(409,LARGE_TEAM_MESSAGE);
   await db.batch([
    db.prepare("INSERT OR IGNORE INTO memberships (workspace_id,user_id,role,staff_id) SELECT workspace_id,?,'staff',staff_id FROM invitations WHERE hash = ? AND email = ? AND expires_at > ? AND (accepted_by IS NULL OR accepted_by = ?) AND (EXISTS (SELECT 1 FROM memberships WHERE workspace_id=invitations.workspace_id AND user_id=?) OR (SELECT COUNT(*) FROM memberships WHERE workspace_id=invitations.workspace_id AND role='staff') < ?)").bind(user,hash,email.toLowerCase(),timestamp,user,user,staffSeatLimit),
    db.prepare('UPDATE invitations SET accepted_by = ? WHERE hash = ? AND accepted_by IS NULL AND EXISTS (SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ? AND staff_id = ?)').bind(user,hash,invitation.workspace_id,user,invitation.staff_id),
    db.prepare("INSERT INTO seat_events (id,workspace_id,staff_id,user_id,action,created_at) SELECT ?,?,?,?, 'accepted',? WHERE EXISTS (SELECT 1 FROM memberships WHERE workspace_id=? AND user_id=? AND role='staff' AND staff_id=?)").bind(id(),invitation.workspace_id,invitation.staff_id,user,timestamp,invitation.workspace_id,user,invitation.staff_id)
   ]);
   await membership(db,invitation.workspace_id,user);return json({workspaceId:invitation.workspace_id});
  }
  if(path.length===1&&path[0]==='workspaces'&&request.method==='POST'){
   const body=await readBody(request);if(typeof body.name!=='string'||!body.name.trim()||body.name.length>100)problem(400,'Business name must be 1–100 characters.');
   if(!mayCreateWorkspace(email,pilotEmails)&&!config?.selfServe)problem(403,'New business workspaces are currently invitation-only. Explore the public demo or contact ccscreativetech@gmail.com to request pilot access.');
   if(config){assertNamedUserTerms(body);if(config.mode==='live')assertServiceTerms(body,config.termsVersion)}
   // Stable per-user creation ID makes retries create at most one initial workspace.
   const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(user));
   const workspace='w-'+Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('');
   await db.batch([
    db.prepare('INSERT OR IGNORE INTO workspaces (id,name,revision,document,created_at,updated_at) VALUES (?,?,0,?,?,?)').bind(workspace,body.name.trim(),JSON.stringify(empty()),timestamp,timestamp),
    db.prepare("INSERT OR IGNORE INTO memberships (workspace_id,user_id,role,staff_id) VALUES (?,?,'manager',NULL)").bind(workspace,user)
   ]);if(config)await startTrial(db,workspace,timestamp);if(config?.mode==='live')await acceptServiceTerms(db,workspace,user,body,timestamp,config.termsVersion);if(config)await recordNamedUserTerms(db,workspace,user,body,timestamp);return json({workspaceId:workspace},201);
  }
  if(path[0]==='admin'&&path[1]==='security'){
   if(!isCcsAdmin(user,email,billingEnv))problem(403,'CCS administrator access required.');
   if(path.length===3&&path[2]==='cases'&&request.method==='GET'){
    const status=url.searchParams.get('status');return json(await adminCases(db,{status:status?[status]:undefined,limit:url.searchParams.get('limit')}));
   }
   if(path.length===4&&path[2]==='cases'&&request.method==='POST'){
    const body=await readBody(request);return json(await adminCase(db,path[3],body,{userId:user},timestamp));
   }
   problem(404,'Route not found.');
  }
  if(path[0]==='admin'&&path[1]==='billing'){
   if(!isCcsAdmin(user,email,billingEnv))problem(403,'CCS administrator access required.');
   if(path.length===3&&path[2]==='requests'&&request.method==='GET'){
    const status=url.searchParams.get('status');return json(await adminBillingRequests(db,{status:status?[status]:undefined,limit:url.searchParams.get('limit')}));
   }
   if(path.length===4&&path[2]==='requests'&&request.method==='POST'){
    const body=await readBody(request);
    try{return json(await adminReviewBillingRequest(db,{id:path[3],action:body.action,note:body.note,actor:{userId:user,ccsAdmin:true},now:timestamp}))}catch(e){problem(400,e.message)}
   }
   problem(404,'Route not found.');
  }
  if(path.length<2||path[0]!=='workspaces')problem(404,'Route not found.');
  const workspace=path[1],m=await membership(db,workspace,user);
  const {row,state}=await load(db,workspace);
  if(m.role==='staff'&&!state.staff.some(s=>s.id===m.staff_id&&s.active!==false))problem(403,'This staff profile is inactive. Ask your manager for access.');
  let planAccess;
  const access=async()=>planAccess||(planAccess=await entitlement(db,workspace,config,await getClient(),Date.parse(timestamp)));
  if(config?.plans&&m.role==='staff'&&!(await access()).staffAccess)problem(403,'Staff access is unavailable on this plan. Ask your manager to review the subscription.');
  if(m.role==='staff'){const restriction=await activeRestriction(db,workspace,user)||await restrictedAccount(db,user);if(restriction)problem(403,'This account is restricted pending human review. Records have not been deleted. Contact CCS to request review, reinstatement or an appeal.')}
  try{await recordClientAndSignals(db,{workspace,userId:user,staffId:m.staff_id,request,timestamp,policy:riskPolicy(billingEnv)})}catch(e){if(e instanceof LicensingProblem)throw e}
  if(path.length===3&&path[2]==='subscription'){
   manager(m);
   if(request.method==='GET'){if(!config)return json({enabled:false,status:'pilot',canWrite:true});const current=await entitlement(db,workspace,config,await getClient(),Date.parse(timestamp));const plan=selectPlan(config,current.plan);const pending=await db.prepare('SELECT COUNT(*) AS n FROM invitations WHERE workspace_id=? AND expires_at>? AND accepted_by IS NULL').bind(workspace,timestamp).first();return json({enabled:true,mode:config.mode,namedUserTermsVersion:NAMED_USER_TERMS_VERSION,namedUserTermsNotice:NAMED_USER_NOTICE,namedUserTermsAccepted:await namedUserTermsAccepted(db,workspace),...(config.plans?{plans:publicPlans(config)}:{}),termsVersion:config.termsVersion||TERMS_VERSION,...await billingReview(db,workspace),termsAccepted:await serviceTermsAccepted(db,workspace,config.termsVersion),...current,seats:seatUsage(state,plan,pending?.n||0,{...seatPolicy(billingEnv),ownerStaffId:m.staff_id||undefined})})}
   const body=await readBody(request);
   if(!config)problem(503,'Subscriptions are not activated.');
   if(body.action==='accept-terms'){assertServiceTerms(body,config.termsVersion);assertNamedUserTerms(body);await startTrial(db,workspace,timestamp);const accepted=await acceptServiceTerms(db,workspace,user,body,timestamp,config.termsVersion);await recordNamedUserTerms(db,workspace,user,body,timestamp);return json(accepted)}
   if(body.action==='checkout'){assertNamedUserTerms(body);const result=await checkout(db,workspace,email,body,config,await getClient(),timestamp);await recordNamedUserTerms(db,workspace,user,body,timestamp);return json(result)}
   if(body.action==='portal')return json(await portal(db,workspace,config,await getClient()));
   problem(400,'Unknown subscription action.');
  }
  if(path.length===3&&path[2]==='security'){
   manager(m);
   let current={canWrite:true,plan:null},providerUnavailable=false;
   if(config){try{current=await access()}catch(e){if(!(e instanceof SubscriptionProblem))throw e;current={canWrite:false,status:'provider_unavailable',plan:null};providerUnavailable=true}}
   const plan=config?selectPlan(config,current.plan):null;
   const pending=await db.prepare('SELECT COUNT(*) AS n FROM invitations WHERE workspace_id=? AND expires_at>? AND accepted_by IS NULL').bind(workspace,timestamp).first();
   if(request.method==='GET'){
    seatPolicy(billingEnv);
    const overview=await securityOverview(db,workspace,{state,plan,pendingInvitations:pending?.n||0,policy:{...seatPolicy(billingEnv),ownerStaffId:m.staff_id||undefined},now:new Date(timestamp),env:billingEnv});
    return json({...overview,providerUnavailable,subscription:current,namedUserTermsVersion:NAMED_USER_TERMS_VERSION,namedUserTermsNotice:NAMED_USER_NOTICE,namedUserTermsAccepted:config?await namedUserTermsAccepted(db,workspace):null,notifications:securityNotificationCatalog(),recovery:{signOutPath:'/signout-with-chatgpt?return_to=%2F',support:'mailto:ccscreativetech@gmail.com'}});
   }
   const body=await readBody(request);
   if(body.action==='review-case')return json(await reviewCase(db,workspace,{userId:user},{...body,action:body.caseAction||body.reviewAction},timestamp));
   if(body.action==='accept-named-user-terms'){const result=await recordNamedUserTerms(db,workspace,user,body,timestamp);return json(result)}
   problem(400,'Unknown security action.');
  }
  if(path.length===3&&path[2]==='billing-requests'){
   manager(m);
   if(request.method==='GET')return json({requests:await listBillingRequests(db,workspace,user)});
   const body=await readBody(request);
   if(!['refund','plan-change'].includes(body.kind))problem(400,'Choose refund or plan-change.');
   let eligibility=null;
   if(body.kind==='refund'){
    let firstPaymentAt=null;
    if(config){try{firstPaymentAt=await firstPaidInvoiceAt(db,workspace,config,await getClient())}catch(e){if(!(e instanceof SubscriptionProblem))throw e}}
    eligibility=refundRequestEligibility({firstPaymentAt,requestedAt:timestamp,firstPayment:body.firstPayment!==false,customerType:body.customerType==='consumer'?'consumer':'business'});
   }else{
    if(!config?.plans)problem(503,'Plan changes are not available in this configuration.');
    const current=await access(),currentPlan=selectPlan(config,current.plan),target=selectPlan(config,body.targetPlan);
    if(!target)problem(400,'Choose an available target plan.');
    const direction=planChangeDirection({currentPlan,targetPlan:target});
    if(!direction.allowed)problem(409,direction.reason);
    if(direction.direction==='upgrade'&&body.confirm!==true)problem(400,'Confirm the disclosed prorated upgrade charge before requesting the change.');
    eligibility={...direction,targetPlan:target.id,confirmationRecorded:body.confirm===true};
   }
   try{return json(await createBillingRequest(db,{workspace,user,kind:body.kind,details:body.details,now:timestamp,eligibility}),201)}catch(e){problem(400,e.message)}
  }
  // An expired subscription keeps read/export, revocation and deletion paths.
  // Paid workflow mutations require a fresh authoritative provider check.
  const needsEntitlement=request.method==='POST'&&(path[2]==='commands'||path[2]==='invitations'||path[2]==='email-dispatch');
  let recovery=false;
  if(config&&needsEntitlement){
   // Recovery and access-removal maintenance must stay available after a trial
   // or paid period lapses, or while the provider is unreachable, so records and
   // access are never trapped behind billing. Normal commands remain gated.
   const maintenanceBody=(path[2]==='invitations'||path[2]==='commands'&&path.length===3)?await readBody(request.clone()):null;
   const permittedMaintenance=path[2]==='invitations'&&maintenanceBody?.revoke||path.length===3&&path[2]==='commands'&&maintenanceBody?.action==='staff.active'&&maintenanceBody?.data?.active===false;
   recovery=path[2]==='commands'&&(path[3]==='backup'||maintenanceBody?.action==='backup.restore');
   if(config.mode==='live'&&!permittedMaintenance&&!recovery&&!await serviceTermsAccepted(db,workspace,config.termsVersion))problem(403,'A manager must accept the current business terms in Settings before editing. Viewing and exports remain available.');
   if(!permittedMaintenance&&!recovery&&!(await access()).canWrite)problem(402,planAccess.overLimit?(planAccess.staffAccess?LARGE_TEAM_MESSAGE:'Existing staff records or access exceed the current plan. Records and exports remain available; contact support before changing the plan.'):'Your trial or subscription has ended. A manager can manage the subscription in Settings. Records and exports remain available.');
  }
  if(path.length===3&&path[2]==='email-retention'&&request.method==='POST'){
   manager(m);const body=await readBody(request);
   if(body.action==='hold')return json(await createNotificationHold(db,{workspace,outboxId:body.outboxId,user,reason:body.reason,now:timestamp}));
   if(body.action==='release-hold'){await releaseNotificationHold(db,{workspace,id:body.id,user,now:timestamp});return json({ok:true});}
   if(body.apply===true&&billingEnv.QUENVIRA_RETENTION_ENABLED!=='true')problem(503,'Routine retention application is not enabled. Dry-run and legal holds remain available.');
   return json(await runEmailRetention(db,{workspace,mode:body.mode,now:timestamp,apply:body.apply===true}));
  }
  if(path.length===3&&path[2]==='email-history'&&request.method==='GET'){manager(m);return json({configured:!!emailConfig(billingEnv),deliveries:await deliveryHistory(db,workspace)})}
  if(path.length===3&&path[2]==='email-dispatch'&&request.method==='POST'){manager(m);return json(await dispatchEmails(db,emailConfig(billingEnv),{now,workspace,limit:emailDispatchLimit}))}
  if(path.length===2&&request.method==='GET')return json({workspaceId:workspace,name:row.name,revision:row.revision,actor:{role:m.role,staffId:m.staff_id},today:asOf,documentMode:config?.mode==='live'?'live':'test',state:project(state,m)});
  if(path.length===3&&path[2]==='backup-file'&&request.method==='GET'){manager(m);try{return json(await createBusinessBackup(state,row.name,workspace,bucket,timestamp))}catch(e){const safe=['Photo storage is unavailable. A complete backup could not be created.','A staff photo is unavailable. A complete backup could not be created.','A job photo is unavailable. A complete backup could not be created.','Backup exceeds the 20 MB limit.'];problem(503,safe.includes(e.message)?e.message:'A complete business backup could not be created. Try again or contact support.')}}
  if(path.length===6&&path[2]==='jobs'&&path[4]==='photos'&&request.method==='GET'){
   const j=state.jobs.find(j=>j.id===path[3]&&(m.role==='manager'||j.staffId===m.staff_id));
   if(!j?.photos?.some(p=>p.id===path[5]))problem(404,'Job photo not found.');if(!bucket)problem(503,'Photo storage is unavailable.');
   const photo=await bucket.get(jobPhotoKey(workspace,j.id,path[5]));if(!photo)problem(404,'Job photo not found.');
   return new Response(photo.body,{headers:{'Content-Type':'image/jpeg','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'",'Referrer-Policy':'no-referrer'}});
  }
  if(path.length===5&&path[2]==='staff'&&path[4]==='photo'&&request.method==='GET'){
   const staff=state.staff.find(s=>s.id===path[3]);if(!staff||m.role!=='manager'&&m.staff_id!==staff.id)problem(404,'Staff photo not found.');
   if(!staff.photoId)problem(404,'Staff photo not found.');if(!bucket)problem(503,'Photo storage is unavailable.');
   const photo=await bucket.get(photoKey(workspace,staff.id,staff.photoId));if(!photo)problem(404,'Staff photo not found.');
   return new Response(photo.body,{headers:{'Content-Type':'image/jpeg','Cross-Origin-Resource-Policy':'same-origin','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'",'Referrer-Policy':'no-referrer'}});
  }
  if(path.length===3&&path[2]==='delete'&&request.method==='POST'){
   manager(m);if(config)await assertDeletable(db,workspace,await getClient());const body=await readBody(request);if(body.confirmName!==row.name)problem(400,'Business name does not match.');
   const removed=await db.batch([db.prepare("DELETE FROM workspaces WHERE id = ? AND EXISTS (SELECT 1 FROM memberships WHERE workspace_id = workspaces.id AND user_id = ? AND role = 'manager') RETURNING id").bind(workspace,user)]);if(!removed[0].results?.length)problem(403,'Manager access changed. Reload before editing.');
   let photoCleanupPending=false;
   if(bucket){try{let cursor;do{const page=await bucket.list({prefix:workspace+'/',limit:1000,...(cursor?{cursor}:{})});if(page.objects.length)await bucket.delete(page.objects.map(o=>o.key));cursor=page.truncated?page.cursor:undefined;}while(cursor)}catch{photoCleanupPending=true;console.error('Quenvira photo cleanup requires operator attention.');}}
   return json({deleted:true,photoCleanupPending});
  }
  if(path.length===3&&path[2]==='invitations'){
   manager(m);
   if(request.method==='GET'){
    const rows=await db.prepare('SELECT hash, email, staff_id, expires_at, accepted_by FROM invitations WHERE workspace_id = ? ORDER BY created_at DESC LIMIT 50').bind(workspace).all();
    return json({invitations:rows.results});
   }
   const body=await readBody(request);
   if(body.revoke){
    const invite=await db.prepare('SELECT * FROM invitations WHERE workspace_id = ? AND hash = ?').bind(workspace,body.revoke).first();if(!invite)problem(404,'Invitation not found.');
    const revoked=await db.batch([
     db.prepare("DELETE FROM memberships WHERE workspace_id = ? AND role = 'staff' AND staff_id = ? AND user_id IN (SELECT accepted_by FROM invitations WHERE workspace_id = ? AND staff_id = ? AND email = ?) AND EXISTS (SELECT 1 FROM memberships AS authority WHERE authority.workspace_id = ? AND authority.user_id = ? AND authority.role = 'manager')").bind(workspace,invite.staff_id,workspace,invite.staff_id,invite.email,workspace,user),
     db.prepare("DELETE FROM invitations WHERE workspace_id = ? AND staff_id = ? AND email = ? AND EXISTS (SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ? AND role = 'manager')").bind(workspace,invite.staff_id,invite.email,workspace,user),
     db.prepare("INSERT INTO events (workspace_id,id,user_id,action,created_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ? AND role = 'manager') RETURNING id").bind(workspace,id(),user,'member.revoke',timestamp,workspace,user),
    db.prepare("INSERT INTO seat_events (id,workspace_id,staff_id,user_id,action,created_at) SELECT ?,?,?,?, 'revoked',? WHERE EXISTS (SELECT 1 FROM events WHERE workspace_id=? AND action='member.revoke' AND user_id=? AND created_at=?)").bind(id(),workspace,invite.staff_id,user,timestamp,workspace,user,timestamp)
    ]);if(!revoked[2].results?.length)problem(403,'Manager access changed. Reload before editing.');return json({revoked:true});
   }
   if(config?.plans&&!(await access()).staffAccess)problem(403,'Solo is for the owner only. Choose Team before inviting staff.');
   if(typeof body.email!=='string'||body.email.length>150||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)||!state.staff.some(s=>s.id===body.staffId&&s.active!==false))problem(400,'Choose a staff member and valid account email.');
   const pending=await db.prepare('SELECT COUNT(*) AS n FROM invitations WHERE workspace_id = ? AND expires_at > ? AND accepted_by IS NULL').bind(workspace,timestamp).first();if(pending.n>=20)problem(429,'Revoke unused invitations before creating more.');
   let reservation=null;
   if(config){const policy={...seatPolicy(billingEnv),ownerStaffId:m.staff_id||undefined},plan=selectPlan(config,(await access()).plan),usage=seatUsage(state,plan,pending.n,policy);if(!plan)problem(409,'A current plan is required before inviting staff.');if(usage.availableForInvite!==null&&usage.availableForInvite<=0)problem(409,'Your named-user allowance has no unreserved seats. Choose a larger approved plan or deactivate an unused profile before inviting another person.');reservation={policy,limit:policy.ownerConsumesSeat?plan.maxPeople:plan.maxStaff,ownerOffset:policy.ownerConsumesSeat?1:0}}
   const ownerFilter=reservation?.policy.ownerStaffId?' AND json_extract(s.value,\'$.id\')<>?':'';
   const seatClause=reservation?` AND ((SELECT COUNT(*) FROM workspaces w,json_each(w.document,'$.staff') s WHERE w.id=? AND COALESCE(json_extract(s.value,'$.active'),1)=1${ownerFilter})+${reservation.ownerOffset}+(SELECT COUNT(*) FROM invitations WHERE workspace_id=? AND expires_at > ? AND accepted_by IS NULL)) < ?`:'';
   const seatBinds=reservation?[workspace,...(reservation.policy.ownerStaffId?[reservation.policy.ownerStaffId]:[]),workspace,timestamp,reservation.limit]:[];
   const token=id()+id(),hash=await hashToken(token),expiresAt=new Date(new Date(timestamp).getTime()+7*86400000).toISOString();
   const invited=await db.batch([
    db.prepare("INSERT INTO invitations (hash,workspace_id,email,staff_id,expires_at,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ? AND role = 'manager') AND (SELECT COUNT(*) FROM invitations WHERE workspace_id = ? AND expires_at > ? AND accepted_by IS NULL) < 20 AND EXISTS (SELECT 1 FROM workspaces w,json_each(w.document,'$.staff') s WHERE w.id=? AND json_extract(s.value,'$.id')=? AND COALESCE(json_extract(s.value,'$.active'),1)=1)"+seatClause+" RETURNING hash").bind(hash,workspace,body.email.toLowerCase(),body.staffId,expiresAt,timestamp,workspace,user,workspace,timestamp,workspace,body.staffId,...seatBinds),
    db.prepare('INSERT INTO events (workspace_id,id,user_id,action,created_at) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM invitations WHERE workspace_id = ? AND hash = ?)').bind(workspace,id(),user,'member.invite',timestamp,workspace,hash),
    db.prepare("INSERT INTO seat_events (id,workspace_id,staff_id,user_id,action,created_at) SELECT ?,?,?,?, 'invited',? WHERE EXISTS (SELECT 1 FROM invitations WHERE workspace_id=? AND hash=?)").bind(id(),workspace,body.staffId,user,timestamp,workspace,hash)
   ]);if(!invited[0].results?.length){manager(await membership(db,workspace,user));const fresh=await load(db,workspace);if(!fresh.state.staff.some(s=>s.id===body.staffId&&s.active!==false))problem(409,'This staff profile is no longer active. Reload before creating a link.');if(config){const freshPlan=selectPlan(config,(await access()).plan),freshPending=await db.prepare('SELECT COUNT(*) AS n FROM invitations WHERE workspace_id = ? AND expires_at > ? AND accepted_by IS NULL').bind(workspace,timestamp).first(),freshUsage=seatUsage(fresh.state,freshPlan,freshPending.n,{...seatPolicy(billingEnv),ownerStaffId:m.staff_id||undefined});if(freshUsage.availableForInvite!==null&&freshUsage.availableForInvite<=0)problem(409,'Your named-user allowance has no unreserved seats. Choose a larger approved plan or deactivate an unused profile before inviting another person.')}problem(429,'Revoke unused invitations before creating more.');}return json({token,expiresAt},201);
  }
  if(path.length===3&&path[2]==='backups'&&request.method==='GET'){
   manager(m);const result=await db.prepare('SELECT revision, created_at FROM history WHERE workspace_id = ? ORDER BY revision DESC LIMIT 20').bind(workspace).all();return json({backups:result.results});
  }
  const importCommand=path.length===4&&path[2]==='commands'&&path[3]==='backup';
  const photoCommand=path.length===4&&path[2]==='commands'&&path[3]==='photo';
  if(!(path.length===3&&path[2]==='commands'||photoCommand||importCommand)||request.method!=='POST')problem(404,'Route not found.');
  if(importCommand)manager(m);
  let body;
  try{body=await readBody(request,importCommand?BACKUP_LIMIT+1024:photoCommand?360000:16384)}
  catch(error){
   // Malformed, wrong-type and oversized command bodies are still attempts.
   // Count them before rethrowing so parsing cannot be used as a bypass.
   if(error instanceof Problem&&[400,413,415].includes(error.status))await consumeCommandAttempt(db,workspace,user,timestamp);
   throw error;
  }
  if(photoCommand!==(['staff.photo','job.photo'].includes(body.action))||importCommand!==(body.action==='backup.import')){await consumeCommandAttempt(db,workspace,user,timestamp);problem(400,'Use the correct command endpoint.');}
  if(!validId(body.requestId)||!Number.isSafeInteger(body.revision)||body.revision<0||typeof body.action!=='string'||!body.data||typeof body.data!=='object'||Array.isArray(body.data)){await consumeCommandAttempt(db,workspace,user,timestamp);problem(400,'Invalid command.');}
  const requestHash=await hashToken(JSON.stringify({revision:body.revision,action:body.action,data:body.data}));
  const prior=await db.prepare('SELECT user_id, response FROM operations WHERE workspace_id = ? AND id = ?').bind(workspace,body.requestId).first();
  if(prior){if(prior.user_id!==user)problem(409,'Request ID already used.');const {_requestHash,...replay}=JSON.parse(prior.response);if(_requestHash&&_requestHash!==requestHash)problem(409,'Request ID was already used for a different command.');return json({...replay,result:m.role==='manager'?replay.result:null,replayed:true})}
  // Count every authenticated command attempt, including invalid and failed
  // commands. Operations alone cannot throttle an attacker who never commits.
  await consumeCommandAttempt(db,workspace,user,timestamp);
  const recent=await db.prepare('SELECT COUNT(*) AS n FROM operations WHERE workspace_id = ? AND user_id = ? AND created_at >= ?').bind(workspace,user,new Date(new Date(timestamp).getTime()-60000).toISOString()).first();if(recent.n>=120)problem(429,'Too many updates. Wait a minute and try again.');
  if(body.revision!==row.revision)problem(409,'Workspace changed. Reload and try again.');
  const before=structuredClone(state);const data=body.data,actor={role:m.role,staffId:m.staff_id};let result=null,emailDelivery=null,emailInvoiceId=null;
  try{
   switch(body.action){
    case 'availability.save':result=F.saveAvailability(state,actor,data,asOf);break;
    case 'leave.request':result=F.requestLeave(state,actor,data,asOf);break;
    case 'leave.decide':result=F.decideLeave(state,actor,data);break;
    case 'notification.read':result=F.readNotification(state,actor,data.id,timestamp);break;
    case 'quote.save':result=F.saveQuote(state,actor,data,asOf);break;
    case 'quote.action':result=F.quoteAction(state,actor,data,asOf,config?.mode);break;
    case 'job.photo':{
     const upload=prepareJobPhoto(state,actor,data,timestamp);
     if(upload){if(!bucket)problem(503,'Photo storage is unavailable.');const bytes=decodeJobPhoto(data.jpegBase64),photoId=await hashToken(data.jpegBase64);
      upload.id=photoId;if(state.jobs.find(j=>j.id===data.id).photos.some(p=>p!==upload&&p.id===photoId))problem(400,'This photo is already attached.');
      try{await bucket.put(jobPhotoKey(workspace,data.id,photoId),bytes,{httpMetadata:{contentType:'image/jpeg'}})}catch{problem(503,'Photo could not be saved. Try again.');}
     }result={saved:true};break;
    }
    case 'customer.save':result=D.saveCustomer(state,actor,data,data.id);break;
    case 'customer.archive':D.archiveCustomer(state,actor,data.id);break;
    case 'staff.photo':{
     manager(m);if(!state.staff.some(s=>s.id===data.id))problem(404,'Staff member not found.');
     if(data.jpegBase64===null){result=setStaffPhoto(state,actor,data.id,null);break}
     if(!bucket)problem(503,'Photo storage is unavailable.');
     const bytes=decodePhoto(data.jpegBase64),photoId=await hashToken(data.jpegBase64);
     try{await bucket.put(photoKey(workspace,data.id,photoId),bytes,{httpMetadata:{contentType:'image/jpeg'}})}catch{problem(503,'Photo could not be saved. Try again.');}
     result=setStaffPhoto(state,actor,data.id,photoId);break;
    }
    case 'staff.add':result=D.addStaff(state,actor,data);break;
    case 'staff.update':result=D.updateStaff(state,actor,data,asOf);break;
    case 'staff.active':result=D.setStaffActive(state,actor,data.id,data.active);break;
    case 'job.save':result=D.saveJob(state,actor,data,data.id);break;
    case 'job.series':result=D.updateSeries(state,actor,data,asOf);break;
    case 'job.update':{
     const job=D.getJob(state,actor,data.id);
     if(data.action==='start'&&job.date>asOf)problem(400,'Future visits cannot be started.');
     D.updateJob(state,actor,data.id,data.action,data.value);
     if(data.action==='complete'&&state.supplier?.autoDraftInvoices&&!job.invoiceId){
      // Manager opt-in authorises this server-owned draft operation, including
      // visits completed by assigned staff. Commit it atomically with the visit;
      // never return financial details to staff. A separate manager email
      // policy may issue and queue; provider dispatch is always separate.
      const invoice=D.createInvoice(state,{role:'manager'},job.id,state.supplier.autoDraftVat,asOf);
      if(state.supplier.autoEmailInvoices){
       const beforeIssue=structuredClone(invoice),beforeAudit=structuredClone(state.audit);
       try{issueInvoice(state,{role:'manager'},invoice.id,asOf,config?.mode==='live'?'live':'test');emailDelivery=prepareDelivery(state,invoice.id,emailConfig(billingEnv));await assertRecipientAvailable(db,workspace,emailDelivery);emailInvoiceId=invoice.id}
       catch{emailDelivery=null;emailInvoiceId=null;for(const key of Object.keys(invoice))delete invoice[key];Object.assign(invoice,beforeIssue);state.audit=beforeAudit;state.audit.unshift({at:timestamp,actor:'System',message:'Automatic invoice email needs manager attention. Check recipient and email configuration.'});state.audit=state.audit.slice(0,200)}
      }
     }
     break;
    }
    case 'supplier.save':result=saveSupplier(state,actor,data);break;
    case 'invoice.email.queue':manager(m);emailDelivery=prepareDelivery(state,data.id,emailConfig(billingEnv));await assertRecipientAvailable(db,workspace,emailDelivery);emailInvoiceId=data.id;state.audit.unshift({at:timestamp,actor:'Manager',message:'Queued invoice email for '+state.invoices.find(i=>i.id===data.id).number});state.audit=state.audit.slice(0,200);break;
    case 'invoice.issue':result=issueInvoice(state,actor,data.id,asOf,config?.mode==='live'?'live':'test');break;
    case 'invoice.credit':result=creditInvoice(state,actor,data.id,data.reason,asOf);break;
    case 'invoice.create':result=D.createInvoice(state,actor,data.jobId,Number(data.vat||0),asOf);break;
    case 'invoice.paid':D.markPaid(state,actor,data.id,asOf);break;
    case 'backup.import':{manager(m);const restored=await prepareBusinessRestore(state,actor,data.backup,workspace,bucket,hashToken);Object.assign(state,restored);result={restored:true,photos:data.backup.photos.length};break;}
    case 'backup.restore':{
     manager(m);if(!Number.isSafeInteger(data.revision)||data.revision<0)problem(400,'Choose a backup revision.');
     const backup=await db.prepare('SELECT document FROM history WHERE workspace_id = ? AND revision = ?').bind(workspace,data.revision).first();
     if(!backup)problem(404,'Backup not found.');const restored=JSON.parse(backup.document);
     if(!D.validateState(restored))problem(400,'Backup is invalid.');assertFinancialRestore(state,restored);F.assertFeatureRestore(state,restored);
     for(const key of ['supplier','quotes','availability','leaveRequests','notifications'])if(restored[key]===undefined)delete state[key];Object.assign(state,restored);
     state.audit.unshift({at:timestamp,actor:'Manager',message:'Restored revision '+data.revision});state.audit=state.audit.slice(0,200);break;
    }
    default:problem(400,'Unknown command.');
   }
  }catch(e){if(e instanceof Problem||e instanceof EmailProblem)throw e;if(e.backupStorage)problem(503,e.message);problem(/Manager|not assigned/.test(e.message)?403:400,e.message)}
  if(['job.save','job.series','job.update','quote.action'].includes(body.action))F.assignmentNotifications(state,before);
  if(config?.plans&&!recovery&&!(body.action==='staff.active'&&data.active===false)){const a=await access(),plan=selectPlan(config,a.plan);const members=await db.prepare("SELECT COUNT(*) AS n FROM memberships WHERE workspace_id=? AND role='staff'").bind(workspace).first();if(!plan||!fitsPlan(state,members.n,plan,{...seatPolicy(billingEnv),ownerStaffId:m.staff_id||undefined}))problem(409,plan?.staffAccess?LARGE_TEAM_MESSAGE:'Solo includes one owner-operator. Choose Team before adding more people. No records were changed.');}
  if(!D.validateState(state))problem(400,'Operation would create invalid records.');
  const document=JSON.stringify(state);if(new TextEncoder().encode(document).byteLength>524288)problem(413,'Workspace storage limit reached. Export your records and contact support.');
  const reply={revision:row.revision+1,result};
  const statements=[
   db.prepare("INSERT INTO history (workspace_id,revision,document,created_at) SELECT id,revision,document,? FROM workspaces WHERE id = ? AND revision = ? AND EXISTS (SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ? AND role = ? AND COALESCE(staff_id,'') = ?)").bind(timestamp,workspace,row.revision,workspace,user,m.role,m.staff_id||''),
   db.prepare("UPDATE workspaces SET document = ?, revision = revision + 1, last_operation = ?, updated_at = ? WHERE id = ? AND revision = ? AND EXISTS (SELECT 1 FROM memberships WHERE workspace_id = ? AND user_id = ? AND role = ? AND COALESCE(staff_id,'') = ?) RETURNING revision").bind(document,body.requestId,timestamp,workspace,row.revision,workspace,user,m.role,m.staff_id||''),
   db.prepare('INSERT INTO operations (workspace_id,id,user_id,response,created_at) SELECT id,?,?,?,? FROM workspaces WHERE id = ? AND last_operation = ?').bind(body.requestId,user,JSON.stringify({...reply,_requestHash:requestHash}),timestamp,workspace,body.requestId),
   db.prepare('INSERT INTO events (workspace_id,id,user_id,action,created_at) SELECT id,?,?,?,? FROM workspaces WHERE id = ? AND last_operation = ?').bind(body.requestId,user,body.action,timestamp,workspace,body.requestId),
   db.prepare('DELETE FROM history WHERE workspace_id = ? AND revision < ?').bind(workspace,Math.max(0,row.revision-19))
  ];
  if(body.action==='staff.active')statements.push(db.prepare("INSERT INTO seat_events (id,workspace_id,staff_id,user_id,action,created_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM workspaces WHERE id=? AND last_operation=?)").bind(id(),workspace,data.id,user,data.active?'activated':'deactivated',timestamp,workspace,body.requestId));
  if(body.action==='staff.active'&&data.active===false){
   // Only the winning revision may revoke links. A competing/stale command or
   // database failure must not partially deactivate a person or remove access.
   statements.push(
    db.prepare("DELETE FROM invitations WHERE workspace_id=? AND staff_id=? AND EXISTS(SELECT 1 FROM workspaces WHERE id=? AND last_operation=?)").bind(workspace,data.id,workspace,body.requestId),
    db.prepare("DELETE FROM memberships WHERE workspace_id=? AND role='staff' AND staff_id=? AND EXISTS(SELECT 1 FROM workspaces WHERE id=? AND last_operation=?)").bind(workspace,data.id,workspace,body.requestId)
   );
  }
  if(emailDelivery)statements.push(enqueueStatement(db,workspace,body.requestId,emailInvoiceId,emailDelivery,timestamp));
  const committed=await db.batch(statements);
  if(!committed[1].results?.length){const current=await membership(db,workspace,user);if(current.role!==m.role||current.staff_id!==m.staff_id)problem(403,'Your access changed. Reload before editing.');problem(409,'Workspace changed. Reload and try again.');}
  const response=json(reply);
  // Access-removal maintenance must never wake billing-gated queued email.
  if(body.action==='staff.active'&&data.active===false)response.headers.set('x-quenvira-email-wake','skip');
  return response;
 }catch(e){
  // Record bounded provider diagnostics, never the request, headers or key.
  const diagnostic=stripeFailureDiagnostic(e);
  if(diagnostic)console.error('Quenvira Stripe request failed',JSON.stringify(diagnostic));
  return json({error:e instanceof Problem||e instanceof SubscriptionProblem||e instanceof EmailProblem||e instanceof LicensingProblem?e.message:'Service temporarily unavailable.',code:e instanceof Problem||e instanceof SubscriptionProblem||e instanceof EmailProblem||e instanceof LicensingProblem?e.status:503},e instanceof Problem||e instanceof SubscriptionProblem||e instanceof EmailProblem||e instanceof LicensingProblem?e.status:503)
 }
}

