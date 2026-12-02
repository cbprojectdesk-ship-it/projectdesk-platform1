import test from 'node:test';import assert from 'node:assert/strict';
import {database,setup} from './support/database.mjs';import {createCompletePlatformBackup,restoreCompletePlatformBackup} from '../scripts/complete-platform-recovery.mjs';
import {decryptBackup,encryptBackup} from '../scripts/workspace-recovery.mjs';
function bucket(){const map=new Map();return {map,async list(){return {objects:[...map].map(([key,v])=>({key,size:v.bytes.length})),truncated:false}},async get(key){const v=map.get(key);return v?{body:v.bytes,httpMetadata:v.httpMetadata,customMetadata:v.customMetadata}:null},async put(key,bytes,meta={}){map.set(key,{bytes:Buffer.from(bytes),...meta})}};}
test('complete platform backup authenticates database, holds and opaque private objects with the supplied fixture key',async()=>{
 const source=database(),target=database(),from=bucket(),to=bucket(),key=Buffer.alloc(32,23);try{
  await setup(source);await from.put('private/fictional/photo',Buffer.from([1,2,3]),{httpMetadata:{contentType:'image/jpeg'},customMetadata:{purpose:'fictional'}});
  const bytes=await createCompletePlatformBackup(source.sqlite,from,key);assert.equal(bytes.includes(Buffer.from('fictional')),false);
  const result=await restoreCompletePlatformBackup(target.sqlite,to,bytes,key);assert.equal(result.databaseVerified,true);assert.equal(result.objectsVerified,true);assert.equal(result.objects,1);assert.deepEqual(to.map.get('private/fictional/photo').bytes,Buffer.from([1,2,3]));assert.equal(result.productionRestorePerformed,false);
 }finally{source.sqlite.close();target.sqlite.close();key.fill(0);}
});
test('tampered objects and wrong keys fail before writes, while interrupted storage is reported as partial',async()=>{
 const source=database(),target=database(),from=bucket(),to=bucket(),key=Buffer.alloc(32,24);try{
  await setup(source);await from.put('private/fixture',Buffer.from([4,5,6]));const bytes=await createCompletePlatformBackup(source.sqlite,from,key);
  await assert.rejects(restoreCompletePlatformBackup(target.sqlite,to,bytes,Buffer.alloc(32,25)));assert.equal(target.sqlite.prepare('SELECT count(*) n FROM workspaces').get().n,0);
  const bad=decryptBackup(bytes,key);bad.objects[0].sha256='0'.repeat(64);await assert.rejects(restoreCompletePlatformBackup(target.sqlite,to,encryptBackup(bad,key),key),/integrity/);assert.equal(target.sqlite.prepare('SELECT count(*) n FROM workspaces').get().n,0);
  await assert.rejects(restoreCompletePlatformBackup(target.sqlite,{...to,put:async()=>{throw Error('fixture interruption')}},bytes,key),/PARTIAL_ISOLATED_RESTORE/);
  assert.equal(target.sqlite.prepare('SELECT count(*) n FROM workspaces').get().n,1);
 }finally{source.sqlite.close();target.sqlite.close();key.fill(0);}
});
