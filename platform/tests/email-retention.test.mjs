import test from 'node:test';
import assert from 'node:assert/strict';
import {database,setup,request} from './support/database.mjs';
import {runEmailRetention,createNotificationHold,releaseNotificationHold} from '../server/email-retention.mjs';
import {assertRecipientAvailable} from '../server/invoice-delivery.mjs';
const now='2026-11-30T12:00:00.000Z';
const insert=(db,w,id,status)=>db.sqlite.prepare("INSERT INTO invoice_outbox(id,workspace_id,invoice_id,mode,payload,status,next_attempt_at,created_at,updated_at) VALUES(?,?,?,'test',?,?,?,'2026-10-01T00:00:00.000Z','2026-10-01T00:00:00.000Z')").run(id,w,id,JSON.stringify({to:['fixture@example.invalid'],subject:'Private subject',text:'Private message'}),status,now);
test('retention preserves recovery and legal holds; scrubs resolved copies with suppression and financial records intact',async()=>{
 const db=database(),w=await setup(db);try{
  insert(db,w,'recoverable','retry');insert(db,w,'terminal','bounced');insert(db,w,'held','accepted');
  const hold=await createNotificationHold(db,{workspace:w,outboxId:'held',user:'alice',reason:'Fictional lawful investigation',now});
  assert.deepEqual(await runEmailRetention(db,{workspace:w,mode:'test',now}),{scrubbed:1,recoveryRequired:1,held:1,apply:false});
  await runEmailRetention(db,{workspace:w,mode:'test',now,apply:true});await runEmailRetention(db,{workspace:w,mode:'test',now,apply:true});
  const rows=Object.fromEntries(db.sqlite.prepare('SELECT id,payload,status FROM invoice_outbox').all().map(r=>[r.id,r]));
  assert.equal(rows.recoverable.status,'review');assert.match(rows.recoverable.payload,/Private message/);assert.match(rows.held.payload,/Private message/);assert.equal(rows.terminal.payload.includes('fixture@example.invalid'),false);assert.equal(JSON.parse(rows.terminal.payload).retentionScrubbed,true);
  await assert.rejects(assertRecipientAvailable(db,w,{payload:JSON.stringify({to:['fixture@example.invalid']})}),/suppressed|bounced|complaint/i);
  assert.equal(db.sqlite.prepare("SELECT count(*) n FROM invoice_email_events WHERE status='retention_recovery_required'").get().n,1);
  assert.equal(db.sqlite.prepare("SELECT count(*) n FROM invoice_email_events WHERE status='retention_payload_scrubbed'").get().n,1);
  await releaseNotificationHold(db,{workspace:w,id:hold.id,user:'alice',now});assert.equal((await runEmailRetention(db,{workspace:w,mode:'test',now,apply:true})).scrubbed,1);
 }finally{db.sqlite.close();}
});
test('hold control and retention endpoint enforce workspace managers and explicit activation',async()=>{
 const db=database(),w=await setup(db);try{insert(db,w,'private','accepted');
  await assert.rejects(createNotificationHold(db,{workspace:w,outboxId:'private',user:'outsider',reason:'No authority',now}),/manager/);
  assert.equal((await request(db,'workspaces/'+w+'/email-retention',{mode:'test',apply:true})).status,503);
  assert.equal((await request(db,'workspaces/'+w+'/email-retention',{mode:'test'},'outsider')).status,404);
  assert.match(db.sqlite.prepare("SELECT payload FROM invoice_outbox WHERE id='private'").get().payload,/Private message/);
 }finally{db.sqlite.close();}
});
test('audit failure rolls back payload minimisation',async()=>{
 const db=database(),w=await setup(db);try{insert(db,w,'audit-fault','accepted');db.sqlite.exec("CREATE TRIGGER reject_retention_audit BEFORE INSERT ON invoice_email_events WHEN NEW.status='retention_payload_scrubbed' BEGIN SELECT RAISE(ABORT,'fictional audit failure'); END");
  await assert.rejects(runEmailRetention(db,{workspace:w,mode:'test',now,apply:true}),/fictional audit failure/);assert.match(db.sqlite.prepare("SELECT payload FROM invoice_outbox WHERE id='audit-fault'").get().payload,/Private message/);
 }finally{db.sqlite.close();}
});
