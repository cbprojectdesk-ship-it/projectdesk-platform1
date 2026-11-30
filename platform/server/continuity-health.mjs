// Redacted evidence only. A saved artifact never proves automation completion or restoration.
export function continuityHealth({now=Date.now(),lastBackupAt=null,lastBackupFailureAt=null,expectedBackup=false,maxBackupAgeMs=25*3600000,taskState=null,artifactVerified=false,lastMonitorAt=null,maxMonitorAgeMs=3600000}={}){
 const valid=n=>Number.isFinite(n)&&n>0&&n<=now;
 return {
  backup_failed:valid(lastBackupFailureAt)&&(!valid(lastBackupAt)||lastBackupFailureAt>=lastBackupAt),
  backup_missed:expectedBackup&&(!valid(lastBackupAt)||now-lastBackupAt>maxBackupAgeMs),
  automation_finalisation_unresolved:taskState==='failed'&&artifactVerified,
  automation_failed:taskState==='failed'&&!artifactVerified,
  monitor_missed:lastMonitorAt!==null&&(!valid(lastMonitorAt)||now-lastMonitorAt>maxMonitorAgeMs),
 };
}
export const PROPOSED_ALERT_EMAIL='charles@ccscreativetech.co.uk';
export function operationalEmail(event,platform){
 if(!['Adverquay','Quenvira'].includes(platform)||!event||!/^[-a-z0-9_:]{1,180}$/i.test(event.id)||!/^[_a-z]{1,60}$/.test(event.code)||!['open','recovery'].includes(event.phase))throw Error('Invalid redacted incident');
 return {subject:`${platform} operational ${event.phase}: ${event.code}`,text:`Platform: ${platform}\nSignal: ${event.code}\nState: ${event.phase}\nReference: ${event.id}\n\nHuman assessment required. Check the private operational evidence. Do not automatically rotate keys, suspend customers, restore production, submit regulatory notifications or activate billing. For a potentially reportable data breach, begin the documented 72-hour awareness assessment and escalation procedure.`};
}
