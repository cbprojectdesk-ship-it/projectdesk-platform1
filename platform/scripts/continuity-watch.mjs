// Independent no-cost monitor adapter. No schedule is installed or activated here.
// Config comes from stdin on a secure executor; never put credentials in argv.
import {continuityHealth,operationalEmail,PROPOSED_ALERT_EMAIL} from '../server/continuity-health.mjs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
export async function checkContinuity(config,{transport=fetch,now=Date.now()}={}){
 const url=config.platform==='Adverquay'?'https://adverquay.ccscreativetech.co.uk/?area=world':config.platform==='Quenvira'?'https://quenvira-business-demo.sprogg1973.chatgpt.site/api/quenvira/health':null;
 if(!url)throw Error('Unknown platform');
 let serviceOutage=true;
 try{const response=await transport(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(5000),headers:{'Cache-Control':'no-cache'}});
  const text=await response.text();serviceOutage=!response.ok||(config.platform==='Quenvira'?JSON.parse(text).status!=='ok':!text.includes('Adverquay'));
 }catch{/* Fixed redacted signal, never provider responses or secrets. */}
 const signals={...continuityHealth({...config.evidence,now}),service_outage:serviceOutage};
 const active=Object.entries(signals).filter(([,on])=>on).map(([code])=>code);
 let accepted=0;
 const alert=config.alert;
 const allowed=alert?.enabled===true&&alert.approvedDestination===PROPOSED_ALERT_EMAIL&&typeof alert.key==='string'&&alert.key&&typeof alert.from==='string'&&alert.from;
 if(allowed)for(const code of active){
  const event={id:config.platform.toLowerCase()+':'+code+':'+Math.floor(now/86400000),code,phase:'open'};
  const content=operationalEmail(event,config.platform);
  try{const response=await transport('https://api.resend.com/emails',{method:'POST',redirect:'error',signal:AbortSignal.timeout(5000),headers:{Authorization:'Bearer '+alert.key,'Content-Type':'application/json','Idempotency-Key':'continuity/'+event.id},body:JSON.stringify({from:alert.from,to:[PROPOSED_ALERT_EMAIL],...content})});if(response.ok)accepted++;}catch{/* The result reports unaccepted alerts to the independent runner. */}
 }
 return {platform:config.platform,healthy:active.length===0,signals,alertsEnabled:!!allowed,providerAccepted:accepted,deliveryVerified:false,productionChanged:false};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{let input='';for await(const chunk of process.stdin){input+=chunk;if(input.length>16384)throw Error('Input too large');}const result=await checkContinuity(JSON.parse(input));console.log(JSON.stringify(result));if(!result.healthy||result.alertsEnabled&&result.providerAccepted<Object.values(result.signals).filter(Boolean).length)process.exitCode=2;}
 catch{console.error('CONTINUITY_CHECK_NOT_VERIFIED');process.exitCode=1;}
}
