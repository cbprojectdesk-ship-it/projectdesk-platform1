// Existing-key offline drill only. No network bindings or secret command arguments.
import {DatabaseSync} from 'node:sqlite';import {readFileSync,writeFileSync,readdirSync,existsSync} from 'node:fs';import {resolve,join} from 'node:path';import {createHash} from 'node:crypto';import {fileURLToPath} from 'node:url';
import {restoreCompletePlatformBackup} from './complete-platform-recovery.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
export async function restoreQuenviraIsolated(root,file,manifest,keyInput){
 root=resolve(root);const marker=JSON.parse(readFileSync(join(root,'isolation.json'),'utf8'));
 if(marker.platform!=='quenvira'||marker.isolated!==true||marker.network!==false||marker.state!=='prepared')throw Error('Prepared isolation target required.');
 const bytes=readFileSync(file);if(bytes.length!==manifest.bytes||sha(bytes)!==manifest.sha256||!Number.isSafeInteger(manifest.rows)||!Number.isSafeInteger(manifest.objects))throw Error('Exact verified backup manifest required.');
 const directory=join(root,'objects');if(readdirSync(directory).length)throw Error('Empty isolated object store required.');
 const filename=key=>join(directory,sha(key));
 const bucket={async list(){return {objects:readdirSync(directory).filter(n=>n.endsWith('.json')).map(n=>JSON.parse(readFileSync(join(directory,n),'utf8'))),truncated:false}},async get(key){if(!existsSync(filename(key)))return null;return {body:readFileSync(filename(key))}},async put(key,data,meta={}){const value=Buffer.from(data);writeFileSync(filename(key),value,{flag:'wx',mode:0o600});writeFileSync(filename(key)+'.json',JSON.stringify({key,size:value.length,...meta}),{flag:'wx',mode:0o600});}};
 const sql=new DatabaseSync(join(root,'target.sqlite'));let key;
 try{
  key=keyInput.length===32?Buffer.from(keyInput):Buffer.from(keyInput.toString('utf8').trim(),'base64');if(key.length!==32)throw Error('Existing key required.');
  const result=await restoreCompletePlatformBackup(sql,bucket,bytes,key),rows=Object.values(result.tables).reduce((a,b)=>a+b,0);
  if(rows!==manifest.rows||result.objects!==manifest.objects)throw Error('Backup reconciliation mismatch.');
  const report={...result,rows,actualKeyRestorationVerified:true,hostedRestorationVerified:false};writeFileSync(join(root,'validation.json'),JSON.stringify(report,null,2),{mode:0o600});writeFileSync(join(root,'isolation.json'),JSON.stringify({...marker,state:'verified'}),{mode:0o600});return report;
 }catch{writeFileSync(join(root,'isolation.json'),JSON.stringify({...marker,state:'failed-review-required'}),{mode:0o600});throw Error('ISOLATED_RESTORE_NOT_VERIFIED');}
 finally{sql.close();key?.fill(0);keyInput.fill(0);}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 let key;try{const [root,file,manifest]=process.argv.slice(2);key=readFileSync(3);if(key.length>128)throw Error();console.log(JSON.stringify(await restoreQuenviraIsolated(root,file,JSON.parse(readFileSync(manifest,'utf8')),key)));}catch{console.error('ISOLATED_RESTORE_NOT_VERIFIED');process.exitCode=1;}finally{key?.fill(0);}
}
