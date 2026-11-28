// Named-user licensing, minimal client-risk signals and human review.
// This module never suspends an account automatically and never sends a message.
export const NAMED_USER_TERMS_VERSION='2026-11-28';
export const NAMED_USER_NOTICE='Quenvira subscriptions are licensed per named user. Each authorised user must have their own individual account. Sharing login credentials, exceeding your subscription\'s user allowance or attempting to circumvent licensing restrictions is prohibited. Quenvira uses proportionate security and account monitoring measures to protect subscribers and prevent subscription misuse. Confirmed misuse may result in account restrictions or suspension in accordance with the subscription terms. You may use your individual account across compatible personal devices for legitimate business purposes.';

export class LicensingProblem extends Error {
 constructor(status,message){super(message);this.status=status}
}
const fail=(status,message)=>{throw new LicensingProblem(status,message)};

export function assertNamedUserTerms(body,version=NAMED_USER_TERMS_VERSION){
 if(body.acceptNamedUserTerms!==true||body.namedUserTermsVersion!==version)fail(400,'Review and accept the named-user licence and fair-use notice first.');
}
export async function namedUserTermsAccepted(db,workspace,version=NAMED_USER_TERMS_VERSION){
 const account=await db.prepare('SELECT named_user_terms_version,named_user_terms_accepted_at FROM subscription_accounts WHERE workspace_id=?').bind(workspace).first();
 return account?.named_user_terms_version===version&&!!account.named_user_terms_accepted_at;
}
export async function recordNamedUserTerms(db,workspace,user,body,timestamp,version=NAMED_USER_TERMS_VERSION){
 assertNamedUserTerms(body,version);
 const saved=await db.batch([
  db.prepare("UPDATE subscription_accounts SET named_user_terms_version=?,named_user_terms_accepted_at=?,named_user_terms_accepted_by=? WHERE workspace_id=? AND EXISTS(SELECT 1 FROM memberships WHERE workspace_id=? AND user_id=? AND role='manager') RETURNING named_user_terms_version,named_user_terms_accepted_at,named_user_terms_accepted_by").bind(version,timestamp,user,workspace,workspace,user),
  db.prepare("INSERT OR IGNORE INTO events (workspace_id,id,user_id,action,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM subscription_accounts a JOIN memberships m ON a.workspace_id=m.workspace_id WHERE a.workspace_id=? AND m.user_id=? AND m.role='manager' AND a.named_user_terms_version=? AND a.named_user_terms_accepted_at IS NOT NULL)").bind(workspace,'named-user-terms-'+version,user,'named-user-terms.accept.'+version,timestamp,workspace,user,version)
 ]);
 if(!saved[0].results?.length)fail(403,'Current manager permission is required to accept the named-user licence.');
 return {accepted:true,version,acceptedAt:saved[0].results[0].named_user_terms_accepted_at};
}

// The existing approved catalogue counts active staff profiles plus the owner.
// A pending invitation is shown as reserved capacity so managers cannot over-invite.
export function seatUsage(state,plan,pendingInvitations=0,policy=seatPolicy()){
 const activeStaff=Array.isArray(state?.staff)?state.staff.filter(s=>s.active!==false&&s.id!==policy.ownerStaffId).length:0;
 const ownerSeats=policy.ownerConsumesSeat?1:0;
 const used=ownerSeats+activeStaff;
 const allowance=plan?(policy.ownerConsumesSeat?plan.maxPeople:plan.maxStaff):null;
 const remaining=allowance===null?null:Math.max(0,allowance-used);
 return {
  policy:policy.id,
  ownerSeats,
  ...(policy.ownerStaffId?{ownerStaffId:policy.ownerStaffId}:{}),
  activeStaff,
  allocated:used,
  allowance,
  remaining,
  pendingInvitations,
  availableForInvite:remaining===null?null:Math.max(0,remaining-pendingInvitations),
  overLimit:allowance!==null&&used>allowance
 };
}

export function seatPolicy(env={}){
 const value=env.QUENVIRA_SEAT_POLICY||'legacy-staff-slots';
 if(!['legacy-staff-slots','owner-inclusive'].includes(value))fail(503,'Unknown seat policy configuration.');
 return value==='owner-inclusive'?{id:'owner-inclusive',ownerConsumesSeat:true}:{id:'legacy-staff-slots',ownerConsumesSeat:false};
}

export function riskPolicy(env={}){
 const integer=(key,fallback,min,max)=>{const raw=env[key];if(raw===undefined)return fallback;const n=Number(raw);if(!Number.isInteger(n)||n<min||n>max)fail(503,key+' needs a bounded integer.');return n};
 return {
  clientsPerDay:integer('QUENVIRA_RISK_CLIENTS_PER_DAY',6,2,50),
  rapidClientMinutes:integer('QUENVIRA_RISK_RAPID_CLIENT_MINUTES',15,1,120),
  rapidClientCount:integer('QUENVIRA_RISK_RAPID_CLIENT_COUNT',3,2,20),
  requestRateLimit:integer('QUENVIRA_RISK_REQUEST_RATE',90,20,119),
  seatEventsPerDay:integer('QUENVIRA_RISK_SEAT_EVENTS_PER_DAY',8,2,100),
  signalCooldownMinutes:integer('QUENVIRA_RISK_SIGNAL_COOLDOWN_MINUTES',360,10,1440),
  retentionDays:integer('QUENVIRA_RISK_RETENTION_DAYS',30,7,90)
 };
}

const sha256=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))).map(b=>b.toString(16).padStart(2,'0')).join('');
function deviceLabel(ua=''){
 const browser=/Edg\//.test(ua)?'Edge':/Firefox\//.test(ua)?'Firefox':/Chrome\//.test(ua)?'Chrome':/Safari\//.test(ua)?'Safari':'Unknown browser';
 const os=/iPhone|iPad|iPod/.test(ua)?'iOS':/Android/.test(ua)?'Android':/Windows/.test(ua)?'Windows':/Mac OS X/.test(ua)?'macOS':/Linux/.test(ua)?'Linux':'unknown device';
const form=/iPad|Tablet/.test(ua)?'tablet':/Mobile|iPhone|iPod|Android/.test(ua)?'mobile':'desktop';
 return browser+' on '+os+' ('+form+')';
}
export async function clientContext(request){
 const ua=request.headers.get('user-agent')||'';
 const language=request.headers.get('accept-language')||'';
 const platform=request.headers.get('sec-ch-ua-platform')||'';
 const mobile=request.headers.get('sec-ch-ua-mobile')||'';
 const network=request.headers.get('cf-connecting-ip')||request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'';
 const region=(request.headers.get('cf-ipcountry')||'').toUpperCase().slice(0,2)||null;
 return {
  clientHash:await sha256([ua,language,platform,mobile].join('\n')),
  networkHash:await sha256(network||'no-network'),
  deviceLabel:deviceLabel(ua),
  region
 };
}
async function addSignal(db,workspace,userId,staffId,kind,severity,summary,client,at,policy){
 const cooldown=new Date(Date.parse(at)-policy.signalCooldownMinutes*60000).toISOString();
 const prior=await db.prepare('SELECT id FROM security_signals WHERE workspace_id=? AND user_id=? AND kind=? AND created_at>=? LIMIT 1').bind(workspace,userId,kind,cooldown).first();
 if(prior)return false;
 const existing=await db.prepare("SELECT id FROM security_cases WHERE workspace_id=? AND subject_user_id=? AND kind=? AND status IN ('open','verification_requested','warned','review') ORDER BY updated_at DESC LIMIT 1").bind(workspace,userId,kind).first();
 const caseId=existing?.id||('case-'+crypto.randomUUID());
 await db.batch([
  db.prepare('INSERT INTO security_signals (id,workspace_id,user_id,staff_id,kind,severity,summary,client_hash,network_hash,region,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(crypto.randomUUID(),workspace,userId,staffId||null,kind,severity,summary,client.clientHash,client.networkHash,client.region,at),
  existing?db.prepare('UPDATE security_cases SET summary=?,updated_at=? WHERE id=?').bind(summary,at,caseId):db.prepare('INSERT INTO security_cases (id,workspace_id,subject_user_id,subject_staff_id,kind,severity,status,summary,evidence,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').bind(caseId,workspace,userId,staffId||null,kind,severity,'open',summary,JSON.stringify({device:client.deviceLabel,region:client.region||'unknown'}),at,at)
 ]);
 return true;
}
export async function recordClientAndSignals(db,{workspace,userId,staffId,request,timestamp,policy=riskPolicy()}){
 const client=await clientContext(request),at=timestamp;
 const retention=new Date(Date.parse(at)-policy.retentionDays*24*60*60*1000).toISOString();
 await db.batch([db.prepare('DELETE FROM account_clients WHERE workspace_id=? AND last_seen<?').bind(workspace,retention),db.prepare('DELETE FROM security_signals WHERE workspace_id=? AND created_at<?').bind(workspace,retention)]);
 await db.prepare('INSERT INTO account_clients (workspace_id,user_id,staff_id,client_hash,network_hash,device_label,region,first_seen,last_seen,request_count) VALUES (?,?,?,?,?,?,?,?,?,1) ON CONFLICT(workspace_id,user_id,client_hash) DO UPDATE SET last_seen=excluded.last_seen,request_count=request_count+1,staff_id=excluded.staff_id,device_label=excluded.device_label,region=excluded.region').bind(workspace,userId,staffId||null,client.clientHash,client.networkHash,client.deviceLabel,client.region,at,at).run();
 const since=new Date(Date.parse(at)-24*60*60*1000).toISOString(),recent=new Date(Date.parse(at)-policy.rapidClientMinutes*60000).toISOString();
 const clients=await db.prepare('SELECT client_hash,device_label,region,last_seen,request_count FROM account_clients WHERE workspace_id=? AND user_id=? AND last_seen>=? ORDER BY last_seen DESC').bind(workspace,userId,since).all();
 const rows=clients.results||[],distinct=new Set(rows.map(r=>r.client_hash)).size,regions=new Set(rows.map(r=>r.region).filter(Boolean)),rapid=rows.filter(r=>r.client_hash!==client.clientHash&&r.last_seen>=recent).length;
 const attempts=await db.prepare('SELECT count FROM command_attempts WHERE workspace_id=? AND user_id=? AND window_start=?').bind(workspace,userId,new Date(Math.floor(Date.parse(at)/60000)*60000).toISOString()).first();
 const seatEvents=await db.prepare('SELECT COUNT(*) AS n FROM seat_events WHERE workspace_id=? AND created_at>=?').bind(workspace,since).first();
 const signals=[];
 if(distinct>policy.clientsPerDay&&await addSignal(db,workspace,userId,staffId,'multiple-clients','low',`${distinct} distinct client signatures were seen in 24 hours.`,client,at,policy))signals.push('multiple-clients');
 if(rapid>=policy.rapidClientCount&&await addSignal(db,workspace,userId,staffId,'rapid-device-switch','medium',`${rapid} other client signatures were active in the last ${policy.rapidClientMinutes} minutes.`,client,at,policy))signals.push('rapid-device-switch');
 if(regions.size>1&&await addSignal(db,workspace,userId,staffId,'region-change','low',`Activity was seen from ${regions.size} network regions in 24 hours.`,client,at,policy))signals.push('region-change');
 if(Number(attempts?.count||0)>policy.requestRateLimit&&await addSignal(db,workspace,userId,staffId,'request-rate','medium','Authenticated command activity exceeded the advisory rate threshold.',client,at,policy))signals.push('request-rate');
 if(staffId&&Number(seatEvents?.n||0)>=policy.seatEventsPerDay&&await addSignal(db,workspace,userId,staffId,'seat-churn','medium','Repeated staff-seat activation or assignment activity was recorded in 24 hours.',client,at,policy))signals.push('seat-churn');
 return {client,distinctClients:distinct,regions:[...regions],signals};
}

export async function securityOverview(db,workspace,{state,plan,pendingInvitations=0,policy=seatPolicy(),now=new Date(),env={}}){
 const since=new Date(now.getTime()-24*60*60*1000).toISOString(),expired=new Date(now.getTime()-riskPolicy(env).retentionDays*24*60*60*1000).toISOString();
 const [clients,cases,seatEvents,restrictions]=await Promise.all([
  db.prepare('SELECT user_id,staff_id,device_label,region,last_seen,request_count FROM account_clients WHERE workspace_id=? AND last_seen>=? ORDER BY last_seen DESC LIMIT 40').bind(workspace,since).all(),
  db.prepare("SELECT id,subject_user_id,subject_staff_id,kind,severity,status,summary,created_at,updated_at FROM security_cases WHERE workspace_id=? AND status IN ('open','verification_requested','warned','review') ORDER BY updated_at DESC LIMIT 50").bind(workspace).all(),
  db.prepare('SELECT action,staff_id,created_at FROM seat_events WHERE workspace_id=? AND created_at>=? ORDER BY created_at DESC LIMIT 50').bind(workspace,since).all(),
  db.prepare("SELECT user_id,reason,created_at FROM account_restrictions WHERE workspace_id=? AND status='active'").bind(workspace).all()
 ]);
 // Retention is bounded and removes pseudonymous observations, not review cases.
 await db.batch([db.prepare('DELETE FROM account_clients WHERE workspace_id=? AND last_seen<?').bind(workspace,expired),db.prepare('DELETE FROM security_signals WHERE workspace_id=? AND created_at<?').bind(workspace,expired)]);
 return {
  seats:seatUsage(state,plan,pendingInvitations,policy),
  clients:clients.results,
  warnings:(cases.results||[]).map(c=>({...c,actions:['acknowledge','request-verification','warn','resolve','dismiss','refer']})),
  seatEvents:seatEvents.results,
  restrictions:restrictions.results,
  retentionDays:riskPolicy(env).retentionDays,
  note:'Signals are advisory. No automatic suspension, deletion, revocation or charge is performed.'
 };
}

export async function reviewCase(db,workspace,actor,body,timestamp){
 const allowed=['acknowledge','request-verification','warn','resolve','dismiss','refer'];
 if(!allowed.includes(body.action))fail(400,'Choose a valid security review action.');
 if(typeof body.id!=='string'||!/^case-[\w-]{1,100}$/.test(body.id))fail(400,'Choose a valid security case.');
 const existing=await db.prepare('SELECT * FROM security_cases WHERE id=? AND workspace_id=?').bind(body.id,workspace).first();
 if(!existing)fail(404,'Security case not found.');
 const note=typeof body.note==='string'?body.note.trim().slice(0,1000):'';
 const status={acknowledge:'verification_requested','request-verification':'verification_requested',warn:'warned',resolve:'resolved',dismiss:'dismissed',refer:'review'}[body.action];
 const resolved=['resolved','dismissed'].includes(status);
 await db.batch([
  db.prepare('UPDATE security_cases SET status=?,updated_at=?,reviewed_by=?,resolution=?,resolved_at=? WHERE id=? AND workspace_id=?').bind(status,timestamp,actor.userId,note,resolved?timestamp:null,existing.id,workspace),
  db.prepare('INSERT INTO security_case_actions (id,case_id,workspace_id,actor_user_id,action,note,created_at) VALUES (?,?,?,?,?,?,?)').bind(crypto.randomUUID(),existing.id,workspace,actor.userId,body.action,note,timestamp)
 ]);
 return {id:existing.id,status,action:body.action,reviewedBy:actor.userId};
}

export function ccsAdminIds(env={}){
 return String(env.QUENVIRA_CCS_ADMIN_IDS||'').split(',').map(v=>v.trim()).filter(Boolean);
}
export function isCcsAdmin(user,email,env={}){
 const ids=ccsAdminIds(env);return ids.length>0&&(ids.includes(user)||ids.includes(email));
}
export async function adminCases(db,{status,limit=200}={}){
 const states=Array.isArray(status)?status:['open','verification_requested','warned','review'];
 const placeholders=states.map(()=>'?').join(',');
 const result=await db.prepare(`SELECT id,workspace_id,subject_user_id,subject_staff_id,kind,severity,status,summary,evidence,created_at,updated_at,reviewed_by,resolution FROM security_cases WHERE status IN (${placeholders}) ORDER BY updated_at DESC LIMIT ?`).bind(...states,Math.min(Math.max(Number(limit)||200,1),500)).all();
 return {cases:result.results};
}
export async function adminCase(db,caseId,body,actor,timestamp){
 if(typeof caseId!=='string'||!/^case-[\w-]{1,100}$/.test(caseId))fail(400,'Invalid security case.');
 const existing=await db.prepare('SELECT * FROM security_cases WHERE id=?').bind(caseId).first();
 if(!existing)fail(404,'Security case not found.');
 const action=body.action,note=typeof body.note==='string'?body.note.trim().slice(0,1000):'';
 if(!['restrict','reinstate','resolve','dismiss','warn','refer'].includes(action))fail(400,'Choose a valid administrator action.');
 if(action==='restrict'||action==='reinstate')if(!note||note.length<10)fail(400,'Record a review note of at least 10 characters.');
 const target=await db.prepare('SELECT role FROM memberships WHERE workspace_id=? AND user_id=?').bind(existing.workspace_id,existing.subject_user_id).first();
 if(!target)fail(409,'The subject is no longer a member of this workspace.');
 if(action==='restrict'){
  if(target.role!=='staff')fail(409,'Manager/owner accounts require a separate ownership and recovery review.');
  const active=await db.prepare("SELECT id FROM account_restrictions WHERE workspace_id=? AND user_id=? AND status='active'").bind(existing.workspace_id,existing.subject_user_id).first();
  if(!active)await db.prepare("INSERT INTO account_restrictions (id,workspace_id,user_id,status,reason,case_id,created_by,created_at) VALUES (?,?,?,'active',?,?,?,?)").bind(crypto.randomUUID(),existing.workspace_id,existing.subject_user_id,note,caseId,actor.userId,timestamp).run();
 }
 if(action==='reinstate')await db.prepare("UPDATE account_restrictions SET status='lifted',lifted_by=?,lifted_at=?,appeal=? WHERE workspace_id=? AND user_id=? AND status='active'").bind(actor.userId,timestamp,note,existing.workspace_id,existing.subject_user_id).run();
 const status=action==='resolve'?'resolved':action==='dismiss'?'dismissed':action==='reinstate'?'resolved':existing.status;
 await db.batch([
  db.prepare('UPDATE security_cases SET status=?,updated_at=?,reviewed_by=?,resolution=? WHERE id=?').bind(status,timestamp,actor.userId,note||existing.resolution,caseId),
  db.prepare('INSERT INTO security_case_actions (id,case_id,workspace_id,actor_user_id,action,note,created_at) VALUES (?,?,?,?,?,?,?)').bind(crypto.randomUUID(),caseId,existing.workspace_id,actor.userId,action,note,timestamp)
 ]);
 return {id:caseId,status,action,reviewedBy:actor.userId};
}
export async function activeRestriction(db,workspace,user){
 return db.prepare("SELECT id,reason,created_at FROM account_restrictions WHERE workspace_id=? AND user_id=? AND status='active'").bind(workspace,user).first();
}
export async function restrictedAccount(db,user){
 return db.prepare("SELECT id,workspace_id,reason,created_at FROM account_restrictions WHERE user_id=? AND status='active' LIMIT 1").bind(user).first();
}
export async function recordSeatEvent(db,workspace,staffId,userId,action,timestamp){
 await db.prepare('INSERT INTO seat_events (id,workspace_id,staff_id,user_id,action,created_at) VALUES (?,?,?,?,?,?)').bind(crypto.randomUUID(),workspace,staffId,userId,action,timestamp).run();
}
