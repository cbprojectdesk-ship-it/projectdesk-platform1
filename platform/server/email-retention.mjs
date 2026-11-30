// Copies of email content only. Never deletes invoices, customers or finance records.
const day=86400000;
export async function notificationRecipientHash(email){return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(email.trim().toLowerCase()))),x=>x.toString(16).padStart(2,'0')).join('');}
async function manager(db,workspace,user){const row=await db.prepare("SELECT role FROM memberships WHERE workspace_id=? AND user_id=?").bind(workspace,user).first();if(row?.role!=='manager')throw Error('Workspace manager access required.');}
export async function createNotificationHold(db,{workspace,outboxId,user,reason,now=new Date().toISOString()}){
 await manager(db,workspace,user);if(typeof reason!=='string'||!reason.trim()||reason.length>500)throw Error('Document the lawful hold reason.');
 const row=await db.prepare('SELECT id FROM invoice_outbox WHERE id=? AND workspace_id=?').bind(outboxId,workspace).first();if(!row)throw Error('Notification not found in this workspace.');
 const id=crypto.randomUUID();await db.batch([
  db.prepare("INSERT INTO notification_retention_holds(id,workspace_id,outbox_id,reason,authorised_by,created_at,review_due,status) VALUES(?,?,?,?,?,?,?,'active')").bind(id,workspace,outboxId,reason.trim(),user,now,new Date(Date.parse(now)+30*day).toISOString()),
  db.prepare("INSERT INTO invoice_email_events(id,workspace_id,outbox_id,status,created_at) VALUES(?,?,?,'retention_hold_created',?)").bind(crypto.randomUUID(),workspace,outboxId,now),
 ]);return {id};
}
export async function releaseNotificationHold(db,{workspace,id,user,now=new Date().toISOString()}){
 await manager(db,workspace,user);
 const row=await db.prepare("SELECT outbox_id FROM notification_retention_holds WHERE id=? AND workspace_id=? AND status='active'").bind(id,workspace).first();if(!row)throw Error('Active hold not found in this workspace.');
 await db.batch([db.prepare("UPDATE notification_retention_holds SET status='released',released_at=?,released_by=? WHERE id=? AND workspace_id=? AND status='active'").bind(now,user,id,workspace),db.prepare("INSERT INTO invoice_email_events(id,workspace_id,outbox_id,status,created_at) VALUES(?,?,?,'retention_hold_released',?)").bind(crypto.randomUUID(),workspace,row.outbox_id,now)]);
}
export async function runEmailRetention(db,{workspace,mode,now=new Date().toISOString(),apply=false}){
 if(!workspace||!['live','test'].includes(mode)||!Number.isFinite(Date.parse(now)))throw Error('Explicit workspace, mode and time required.');
 const cutoff=new Date(Date.parse(now)-30*day).toISOString();
 const rows=(await db.prepare(`SELECT id,status,payload,lease_until FROM invoice_outbox WHERE workspace_id=? AND mode=? AND created_at<=? AND payload<>'{}' AND coalesce(json_extract(payload,'$.retentionScrubbed'),0)=0 ORDER BY created_at,id LIMIT 500`).bind(workspace,mode,cutoff).all()).results;
 let scrubbed=0,recoveryRequired=0,held=0;
 for(const row of rows){
  const hold=await db.prepare("SELECT id FROM notification_retention_holds WHERE workspace_id=? AND outbox_id=? AND status='active' LIMIT 1").bind(workspace,row.id).first();
  if(hold){held++;continue;}if(row.lease_until&&row.lease_until>now){held++;continue;}
  if(['queued','retry','sending','review'].includes(row.status)){
   recoveryRequired++;if(!apply)continue;
   await db.batch([
    db.prepare("UPDATE invoice_outbox SET status='review',last_error='Retention recovery review required; payload preserved.',updated_at=? WHERE id=? AND workspace_id=? AND status IN ('queued','retry','sending','review') AND coalesce(last_error,'')<>'Retention recovery review required; payload preserved.' AND (lease_until IS NULL OR lease_until<=?)").bind(now,row.id,workspace,now),
    db.prepare("INSERT INTO invoice_email_events(id,workspace_id,outbox_id,status,created_at) SELECT ?,workspace_id,id,'retention_recovery_required',? FROM invoice_outbox WHERE id=? AND changes()>0").bind(crypto.randomUUID(),now,row.id),
   ]);continue;
  }
  if(!['accepted','delivered','bounced','complained','cancelled','failed'].includes(row.status)){held++;continue;}
  if(!apply){scrubbed++;continue;}
  const payload=JSON.parse(row.payload),recipient=payload.to?.[0];if(typeof recipient!=='string'){held++;continue;}
  const minimized=JSON.stringify({retentionScrubbed:true,recipientHash:await notificationRecipientHash(recipient)});
  const results=await db.batch([
   db.prepare(`UPDATE invoice_outbox SET payload=?,updated_at=? WHERE id=? AND workspace_id=? AND payload=? AND status IN ('accepted','delivered','bounced','complained','cancelled','failed') AND (lease_until IS NULL OR lease_until<=?) AND NOT EXISTS(SELECT 1 FROM notification_retention_holds h WHERE h.workspace_id=invoice_outbox.workspace_id AND h.outbox_id=invoice_outbox.id AND h.status='active')`).bind(minimized,now,row.id,workspace,row.payload,now),
   db.prepare("INSERT INTO invoice_email_events(id,workspace_id,outbox_id,status,created_at) SELECT ?,workspace_id,id,'retention_payload_scrubbed',? FROM invoice_outbox WHERE id=? AND changes()>0").bind(crypto.randomUUID(),now,row.id),
  ]);scrubbed+=Number(results[0].meta?.changes||0);
 }
 return {scrubbed,recoveryRequired,held,apply};
}
