// Secure-executor utility, never an HTTP endpoint. Existing key only.
import {createHash} from 'node:crypto';
import {snapshotDatabase,encryptBackup,decryptBackup,restoreIntoEmptyDatabase} from './workspace-recovery.mjs';
const sha=b=>createHash('sha256').update(b).digest('hex');
const canonical=value=>JSON.stringify(value);
const allowed=key=>typeof key==='string'&&key.length>0&&key.length<=512&&!key.startsWith('/')&&!key.split('/').some(p=>p==='..'||p==='.')&&!key.startsWith('full-backups/');
async function objects(bucket){let cursor;const out=[];do{const page=await bucket.list({limit:100,cursor});out.push(...page.objects.filter(o=>!o.key.startsWith('full-backups/')));if(out.length>500)throw Error('Backup object limit exceeded.');cursor=page.truncated?page.cursor:undefined;}while(cursor);return out.sort((a,b)=>a.key.localeCompare(b.key));}
export async function createCompletePlatformBackup(sqlite,bucket,key){
 const snapshot=snapshotDatabase(sqlite),files=[];let size=0;
 for(const object of await objects(bucket)){
  if(!allowed(object.key))throw Error('Unsupported object key.');const source=await bucket.get(object.key);if(!source)throw Error('Source object changed.');
  const bytes=Buffer.from(await new Response(source.body??await source.arrayBuffer()).arrayBuffer());size+=bytes.length;if(bytes.length>2*1024*1024||size>8*1024*1024)throw Error('Backup object limit exceeded.');
  files.push({key:object.key,data:bytes.toString('base64'),sha256:sha(bytes),httpMetadata:source.httpMetadata||{},customMetadata:source.customMetadata||{}});
 }
 if((await objects(bucket)).map(o=>o.key).join('\n')!==files.map(o=>o.key).join('\n'))throw Error('Source object membership changed.');
 for(const file of files){const source=await bucket.get(file.key);if(!source||sha(Buffer.from(await new Response(source.body??await source.arrayBuffer()).arrayBuffer()))!==file.sha256||canonical(source.httpMetadata||{})!==canonical(file.httpMetadata)||canonical(source.customMetadata||{})!==canonical(file.customMetadata))throw Error('Source object changed.');}
 if(canonical(snapshotDatabase(sqlite).tables)!==canonical(snapshot.tables))throw Error('Source database changed.');
 return encryptBackup({...snapshot,completePlatformBackup:true,objects:files},key);
}
export async function restoreCompletePlatformBackup(sqlite,bucket,bytes,key){
 const snapshot=decryptBackup(bytes,key);
 if(snapshot.completePlatformBackup!==true||!Array.isArray(snapshot.objects)||snapshot.objects.length>500)throw Error('A complete database-and-storage backup is required.');
 const files=[],seen=new Set();let size=0;
 for(const file of snapshot.objects){
  if(!allowed(file.key)||seen.has(file.key)||typeof file.data!=='string'||file.data.length>3*1024*1024)throw Error('Invalid backup object.');seen.add(file.key);
  const data=Buffer.from(file.data,'base64');size+=data.length;
  if(data.toString('base64')!==file.data||data.length>2*1024*1024||size>8*1024*1024||sha(data)!==file.sha256)throw Error('Backup object integrity failed.');files.push({...file,bytes:data});
 }
 if((await bucket.list({limit:1})).objects.length)throw Error('An empty isolated object store is required.');
 const counts=restoreIntoEmptyDatabase(sqlite,snapshot);
 try{
  for(const file of files)await bucket.put(file.key,file.bytes,{httpMetadata:file.httpMetadata,customMetadata:file.customMetadata});
  for(const file of files){const saved=await bucket.get(file.key);if(!saved||sha(Buffer.from(await new Response(saved.body??await saved.arrayBuffer()).arrayBuffer()))!==file.sha256)throw Error('Object readback failed.');}
 }catch{throw Error('PARTIAL_ISOLATED_RESTORE: database committed; storage incomplete. Preserve evidence and use a new empty target.');}
 return {databaseVerified:true,objectsVerified:true,tables:counts,objects:files.length,sha256:sha(bytes),productionRestorePerformed:false};
}
