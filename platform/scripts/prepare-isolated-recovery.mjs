// Preparation only: no key access, network, provider calls or production writes.
import {DatabaseSync} from 'node:sqlite';import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';import {resolve,join} from 'node:path';import {fileURLToPath} from 'node:url';import {createHash} from 'node:crypto';
export function prepareQuenviraRecovery(root){
 root=resolve(root);if(existsSync(root))throw Error('Choose a new empty recovery directory.');mkdirSync(root,{recursive:true,mode:0o700});mkdirSync(join(root,'objects'),{mode:0o700});
 const sql=new DatabaseSync(join(root,'target.sqlite'));
 try{const migrations=fileURLToPath(new URL('../drizzle/',import.meta.url));for(const file of readdirSync(migrations).filter(n=>n.endsWith('.sql')).sort())sql.exec(readFileSync(join(migrations,file),'utf8'));
  const tables=sql.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
  const schema=Object.fromEntries(tables.map(({name})=>[name,sql.prepare('PRAGMA table_info("'+name+'")').all()]));
  const result={platform:'quenvira',isolated:true,state:'prepared',network:false,billing:false,outboundEmail:false,tables:tables.length,columnFingerprint:createHash('sha256').update(JSON.stringify(schema)).digest('hex'),artifactSelected:false,actualKeyRestorationVerified:false};
  writeFileSync(join(root,'isolation.json'),JSON.stringify(result,null,2),{mode:0o600});return result;
 }finally{sql.close();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{console.log(JSON.stringify(prepareQuenviraRecovery(process.argv[2])));}catch{console.error('ISOLATED_PREPARATION_FAILED');process.exitCode=1;}}
