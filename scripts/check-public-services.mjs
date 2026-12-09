// Read-only external acceptance for the public surfaces. No credentials.
import assert from 'node:assert/strict';
const app='https://quenvira-business-demo.sprogg1973.chatgpt.site';
const ccs='https://ccscreativetech.co.uk';
const demoPath='/quenvira-demo/';
const quenviraPath='/quenvira/';
async function fetchChecked(url,options={}){
 let last;
 for(let n=0;n<3;n++){
  try{const r=await fetch(url,{...options,signal:AbortSignal.timeout(20000),redirect:'error'});return r}catch(e){last=e}
 }
 throw last;
}
function links(html,base){
 return [...html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi)]
  .map(match=>{try{return new URL(match[1].replaceAll('&amp;','&'),base)}catch{return null}})
  .filter(Boolean);
}
function linkTo(html,base,path,message){
 const expected=new URL(path,base);
 const found=links(html,base).find(url=>url.origin===expected.origin&&url.pathname.replace(/\/+$/,'')===expected.pathname.replace(/\/+$/,''));
 assert.ok(found,message);
 return found;
}
const checks=[
 ['CCS homepage',async()=>{
  const r=await fetchChecked(ccs+'/');assert.equal(r.status,200);
  const quenvira=linkTo(await r.text(),ccs+'/',quenviraPath,'Quenvira destination link missing');
  const product=await fetchChecked(quenvira.href);assert.equal(product.status,200);
  const demo=linkTo(await product.text(),quenvira.href,demoPath,'Demo destination link missing');
  const demoPage=await fetchChecked(demo.href);assert.equal(demoPage.status,200);
  assert.match(await demoPage.text(),/Quenvira/i);
 }],
 ['Gold demo styling',async()=>{const r=await fetchChecked(ccs+'/styles.css');assert.equal(r.status,200);const css=await r.text();for(const token of [/--gold:\s*#d5a84a/i,/--gold-deep:\s*#b4862f/i,/--gold-soft:\s*#f7eedc/i])assert.match(css,token)}],
 ['Public demo',async()=>{const r=await fetchChecked(ccs+demoPath);assert.equal(r.status,200);assert.match(await r.text(),/Quenvira/i)}],
 ['Quenvira homepage',async()=>{const r=await fetchChecked(app+'/');assert.equal(r.status,200);assert.match(await r.text(),/Quenvira/)}],
 ['Storage and configuration readiness',async()=>{const r=await fetchChecked(app+'/api/quenvira/health');assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:'ok'})}],
 ['Anonymous workspace access denied',async()=>{const r=await fetchChecked(app+'/api/quenvira/session');assert.equal(r.status,401);assert.match((await r.json()).error,/Sign in/)}],
 ['Unsigned payment webhook rejected',async()=>{const r=await fetchChecked(app+'/api/quenvira/subscription-webhook',{method:'POST',headers:{'content-type':'application/json'},body:'{}'});assert.equal(r.status,400);assert.match((await r.json()).error,/signature/i)}],
 ['Subscription terms available',async()=>{const r=await fetchChecked(app+'/subscription-terms');assert.equal(r.status,200);assert.match(await r.text(),/19/)}]
];
let failed=0;
for(const [name,check] of checks){try{await check();console.log('PASS '+name)}catch(error){failed++;console.error('FAIL '+name+': '+error.message)}}
if(failed)process.exitCode=1;
