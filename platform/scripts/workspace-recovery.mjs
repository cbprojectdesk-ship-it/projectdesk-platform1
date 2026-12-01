// Node-only operator utility. Never expose these functions as a public endpoint.
import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {validateState} from '../server/domain.mjs';

export const tables={
 workspaces:['id','name','revision','document','last_operation','created_at','updated_at'],
 memberships:['workspace_id','user_id','role','staff_id'],
 history:['workspace_id','revision','document','created_at'],
 operations:['workspace_id','id','user_id','response','created_at'],
 events:['workspace_id','id','user_id','action','created_at'],
 invitations:['hash','workspace_id','email','staff_id','expires_at','accepted_by','created_at'],
 subscription_accounts:['workspace_id','trial_end','customer_id','checkout_id','checkout_generation','terms_version','terms_accepted_at','named_user_terms_version','named_user_terms_accepted_at','named_user_terms_accepted_by'],
 subscription_events:['id','workspace_id','type','received_at'],
 invoice_outbox:['id','workspace_id','invoice_id','mode','payload','status','attempts','provider_id','first_attempt_at','next_attempt_at','lease_token','lease_until','last_error','created_at','updated_at'],
 invoice_email_events:['id','workspace_id','outbox_id','status','created_at'],
 command_attempts:['workspace_id','user_id','window_start','count'],
 account_clients:['workspace_id','user_id','staff_id','client_hash','network_hash','device_label','region','first_seen','last_seen','request_count'],
 security_signals:['id','workspace_id','user_id','staff_id','kind','severity','summary','client_hash','network_hash','region','created_at'],
 security_cases:['id','workspace_id','subject_user_id','subject_staff_id','kind','severity','status','summary','evidence','created_at','updated_at','reviewed_by','resolution','resolved_at'],
 security_case_actions:['id','case_id','workspace_id','actor_user_id','action','note','created_at'],
 seat_events:['id','workspace_id','staff_id','user_id','action','created_at'],
 account_restrictions:['id','workspace_id','user_id','status','reason','case_id','created_by','created_at','lifted_by','lifted_at','appeal'],
 notification_retention_holds:['id','workspace_id','outbox_id','reason','authorised_by','created_at','review_due','status','released_at','released_by'],
 billing_requests:['id','workspace_id','kind','status','requested_by','requested_at','details','eligibility','provider_reference','decision','decided_by','decided_at','outcome','created_at','updated_at']
};
const maximum=20*1024*1024;
const securityTables=new Set(['account_clients','security_signals','security_cases','security_case_actions','seat_events','account_restrictions']);
const laterTables=new Set(['billing_requests']);
const legacyTables=Object.fromEntries(Object.entries(tables).filter(([name])=>!name.startsWith('subscription_')&&!name.startsWith('invoice_')&&name!=='command_attempts'&&name!=='notification_retention_holds'&&!securityTables.has(name)&&!laterTables.has(name)));
const v2Tables={...Object.fromEntries(Object.entries(tables).filter(([name])=>!name.startsWith('invoice_')&&name!=='command_attempts'&&name!=='notification_retention_holds'&&!securityTables.has(name)&&!laterTables.has(name))),subscription_accounts:['workspace_id','trial_end','customer_id','checkout_id','checkout_generation','terms_version','terms_accepted_at']};
const v3LegacyTables={...v2Tables,invoice_outbox:['id','workspace_id','invoice_id','mode','payload','status','attempts','provider_id','first_attempt_at','next_attempt_at','lease_token','lease_until','last_error','created_at','updated_at'],invoice_email_events:['id','workspace_id','outbox_id','status','created_at'],command_attempts:['workspace_id','user_id','window_start','count']};
const v3Tables=Object.fromEntries(Object.entries(tables).filter(([name])=>name!=='billing_requests'));
const beforeRetentionTables=Object.fromEntries(Object.entries(v3Tables).filter(([name])=>name!=='notification_retention_holds'));
const snapshotTables=snapshot=>{if(snapshot?.format==='quenvira-logical-backup-v1')return legacyTables;if(snapshot?.format==='quenvira-logical-backup-v2')return v2Tables;if(snapshot?.format==='quenvira-logical-backup-v3')return Object.hasOwn(snapshot.tables||{},'security_cases')?(Object.hasOwn(snapshot.tables||{},'notification_retention_holds')?v3Tables:beforeRetentionTables):v3LegacyTables;return tables};
function validate(snapshot){
 if(!snapshot||!['quenvira-logical-backup-v1','quenvira-logical-backup-v2','quenvira-logical-backup-v3','quenvira-logical-backup-v4'].includes(snapshot.format)||typeof snapshot.createdAt!=='string'||!Number.isFinite(Date.parse(snapshot.createdAt))||!snapshot.tables||Object.keys(snapshot.tables).sort().join()!==Object.keys(snapshotTables(snapshot)).sort().join())throw Error('Unsupported or incomplete backup.');
 for(const [table,columns]of Object.entries(snapshotTables(snapshot))){
  const rows=snapshot.tables[table];if(!Array.isArray(rows)||rows.length>50000)throw Error('Invalid backup rows.');
  for(const row of rows){
   if(!row||Object.keys(row).sort().join()!==[...columns].sort().join()||!Object.values(row).every(v=>v===null||typeof v==='string'||Number.isSafeInteger(v)))throw Error('Invalid backup columns or values.');
   if((table==='workspaces'||table==='history')&&!validateState(JSON.parse(row.document)))throw Error('Backup contains an unsupported workspace state.');
  }
 }
 return snapshot;
}
export function snapshotDatabase(sqlite){
 // A savepoint keeps every table read in one SQLite snapshot and preserves
 // a caller's surrounding transaction. It does not make R2 exports atomic.
 sqlite.exec('SAVEPOINT quenvira_snapshot');
 try{
  const snapshot=validate({format:'quenvira-logical-backup-v4',createdAt:new Date().toISOString(),tables:Object.fromEntries(Object.entries(tables).map(([table,columns])=>[table,sqlite.prepare(`SELECT ${columns.join(',')} FROM ${table}`).all().map(row=>({...row}))]))});
  sqlite.exec('RELEASE quenvira_snapshot');return snapshot;
 }catch(error){sqlite.exec('ROLLBACK TO quenvira_snapshot');sqlite.exec('RELEASE quenvira_snapshot');throw error}
}
function requireKey(key){if(!Buffer.isBuffer(key)||key.length!==32)throw Error('A separately protected 32-byte key is required.')}
export function encryptBackup(snapshot,key){
 requireKey(key);validate(snapshot);const plaintext=Buffer.from(JSON.stringify(snapshot));if(plaintext.length>maximum)throw Error('Backup exceeds the operator utility size limit.');
 const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(Buffer.from('quenvira-backup-v1'));
 const encrypted=Buffer.concat([cipher.update(plaintext),cipher.final()]);return Buffer.from(JSON.stringify({format:'quenvira-encrypted-backup-v1',nonce:nonce.toString('base64'),tag:cipher.getAuthTag().toString('base64'),encrypted:encrypted.toString('base64')}));
}
export function decryptBackup(bytes,key){
 requireKey(key);if(!Buffer.isBuffer(bytes)||bytes.length>maximum*2)throw Error('Invalid encrypted backup size.');
 try{
  const value=JSON.parse(bytes.toString('utf8'));if(value.format!=='quenvira-encrypted-backup-v1')throw Error();
  const nonce=Buffer.from(value.nonce,'base64'),tag=Buffer.from(value.tag,'base64');if(nonce.length!==12||tag.length!==16)throw Error();
  const decipher=createDecipheriv('aes-256-gcm',key,nonce);decipher.setAAD(Buffer.from('quenvira-backup-v1'));decipher.setAuthTag(tag);
  const plaintext=Buffer.concat([decipher.update(Buffer.from(value.encrypted,'base64')),decipher.final()]);if(plaintext.length>maximum)throw Error();return validate(JSON.parse(plaintext.toString('utf8')));
 }catch{throw Error('Backup authentication or validation failed. No records restored.')}
}
export function restoreIntoEmptyDatabase(sqlite,snapshot){
 validate(snapshot);
 if(sqlite.isTransaction)throw Error('Restore requires an isolated connection outside a transaction.');
 sqlite.exec('PRAGMA foreign_keys = ON');sqlite.exec('BEGIN IMMEDIATE');
 try{
  // Lock out other writers before deciding that the restore target is empty.
  for(const table of Object.keys(tables))if(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n!==0)throw Error('Restore requires an empty isolated database.');
  for(const [table,columns]of Object.entries(snapshotTables(snapshot))){
   const insert=sqlite.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(()=>'?').join(',')})`);
   for(const row of snapshot.tables[table])insert.run(...columns.map(c=>row[c]??null));
  }
  sqlite.prepare("UPDATE invoice_outbox SET status='review',lease_token=NULL,lease_until=NULL,last_error='Restored email requires provider reconciliation.' WHERE status IN ('queued','retry','sending')").run();
  if(sqlite.prepare('PRAGMA foreign_key_check').all().length||sqlite.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Restored database failed integrity checks.');
  sqlite.exec('COMMIT');return Object.fromEntries(Object.keys(snapshot.tables).map(t=>[t,snapshot.tables[t].length]));
 }catch(error){sqlite.exec('ROLLBACK');throw error}
}

