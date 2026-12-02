import test from 'node:test';
import assert from 'node:assert/strict';
import {database} from './support/database.mjs';
import {handle} from '../server/api.mjs';

const ORIGIN='https://quenvira.test';
const A={id:'sefton-plumbing-owner',email:'owner@sefton-plumbing.test'};
const B={id:'mersey-cleaning-owner',email:'owner@mersey-cleaning.test'};
const PILOT=A.email+','+B.email;

function call(db,path,{user=null,email,body,headers={},method}={}){
 const h={};
 if(user)Object.assign(h,{'oai-authenticated-user-id':user,'oai-authenticated-user-email':email??user+'@example.com'});
 for(const [name,value] of Object.entries(headers))h[name]=value;
 if(body!==undefined){h.origin=ORIGIN;h['content-type']='application/json'}
 const request=new Request(ORIGIN+'/api/quenvira/'+path,{method:method??(body===undefined?'GET':'POST'),headers:h,body:body===undefined?undefined:JSON.stringify(body)});
 return handle(request,db,{now:()=>new Date('2026-12-02T10:00:00Z'),bucket:db.bucket,pilotEmails:PILOT}).then(async response=>({status:response.status,body:await response.json()}));
}
const as=(db,who,path,options={})=>call(db,path,{user:who.id,email:who.email,...options});
async function revision(db,who,workspace){return (await as(db,who,'workspaces/'+workspace)).body.revision}
async function command(db,who,workspace,action,data){
 return as(db,who,`workspaces/${workspace}/commands`,{body:{action,data,revision:await revision(db,who,workspace),requestId:crypto.randomUUID()}});
}
function assertNoLeak(response,secret,label){
 const text=JSON.stringify(response.body);
 assert.ok(!text.includes(secret),`${label} leaked "${secret}"`);
}
async function seed(db,who,name,prefix,amount){
 const created=await as(db,who,'workspaces',{body:{name}});
 assert.equal(created.status,201,`create ${name}`);
 const workspace=created.body.workspaceId;
 const customerResponse=await command(db,who,workspace,'customer.save',{name:`${prefix} Customer`,type:'Commercial',address:`${prefix} Street, Bootle`,email:`${prefix.toLowerCase()}@example.test`,notes:`${prefix} notes`});
 assert.equal(customerResponse.status,200,`customer: ${JSON.stringify(customerResponse.body)}`);
 const customer=customerResponse.body.result;
 const staffResponse=await command(db,who,workspace,'staff.add',{name:`${prefix} Operative`,role:'Engineer',capacity:480});
 assert.equal(staffResponse.status,200,`staff: ${JSON.stringify(staffResponse.body)}`);
 const staff=staffResponse.body.result;
 const jobResponse=await command(db,who,workspace,'job.save',{customerId:customer.id,staffId:staff.id,date:'2026-12-02',time:'09:00',duration:120,price:amount,repeat:'One-off',count:1,round:'Local'});
 assert.equal(jobResponse.status,200,`job: ${JSON.stringify(jobResponse.body)}`);
 const job=jobResponse.body.result[0];
 const quote=(await command(db,who,workspace,'quote.save',{customerId:customer.id,validUntil:'2027-01-31',description:`${prefix} quote`,vat:0,lines:[{description:`${prefix} labour`,quantity:1,unitPrice:amount}]})).body.result;
 const started=await command(db,who,workspace,'job.update',{id:job.id,action:'start'});
 assert.equal(started.status,200,`start: ${JSON.stringify(started.body)}`);
 for(let index=0;index<job.checklist.length;index++)await command(db,who,workspace,'job.update',{id:job.id,action:'check',value:index});
 const completed=await command(db,who,workspace,'job.update',{id:job.id,action:'complete'});
 assert.equal(completed.status,200,`complete: ${JSON.stringify(completed.body)}`);
 const invoiceResponse=await command(db,who,workspace,'invoice.create',{jobId:job.id,vat:0});
 assert.equal(invoiceResponse.status,200,`invoice: ${JSON.stringify(invoiceResponse.body)}`);
 const invoice=invoiceResponse.body.result;
 const supplier=await command(db,who,workspace,'supplier.save',{legalName:`${prefix} Ltd`,address:`${prefix} Street, Bootle`,contact:`${prefix.toLowerCase()}@example.test`,entity:'sole-trader',vatRegistered:false});
 assert.equal(supplier.status,200,`supplier: ${JSON.stringify(supplier.body)}`);
 const issued=await command(db,who,workspace,'invoice.issue',{id:invoice.id});
 assert.equal(issued.status,200,`issue: ${JSON.stringify(issued.body)}`);
 return {workspace,customer,staff,job,quote,invoice};
}

test('two fictional businesses remain isolated in both directions',async t=>{
 const db=database();
 try{
  const a=await seed(db,A,'Sefton Plumbing Services','Sefton',12000);
  const b=await seed(db,B,'Mersey Cleaning Solutions','Mersey',9500);

  await t.test('each identity sees only its own workspace',async()=>{
   const sa=await as(db,A,'session'),sb=await as(db,B,'session');
   assert.equal(sa.body.workspaces.length,1);assert.equal(sb.body.workspaces.length,1);
   assert.equal(sa.body.workspaces[0].id,a.workspace);assert.equal(sb.body.workspaces[0].id,b.workspace);
   assert.ok(!JSON.stringify(sa.body).includes('Mersey Cleaning Solutions'));
   assert.ok(!JSON.stringify(sb.body).includes('Sefton Plumbing Services'));
  });

  await t.test('A cannot read B state, and B cannot read A state',async()=>{
   const ab=await as(db,A,'workspaces/'+b.workspace),ba=await as(db,B,'workspaces/'+a.workspace);
   assert.equal(ab.status,404);assert.equal(ba.status,404);
   assert.match(ab.body.error,/Workspace not found/);assert.match(ba.body.error,/Workspace not found/);
   assertNoLeak(ab,'Mersey Customer','A->B read');assertNoLeak(ba,'Sefton Customer','B->A read');
  });

  await t.test('A cannot fetch B job photos, staff photos or backup file',async()=>{
   const probes=[
    await as(db,A,`workspaces/${b.workspace}/jobs/${b.job.id}/photos/${b.job.id}`),
    await as(db,A,`workspaces/${b.workspace}/staff/${b.staff.id}/photo`),
    await as(db,A,`workspaces/${b.workspace}/backup-file`),
   ];
   for(const probe of probes){assert.equal(probe.status,404);assertNoLeak(probe,'Mersey Customer','A->B file')}
   const reverse=await as(db,B,`workspaces/${a.workspace}/backup-file`);
   assert.equal(reverse.status,404);assertNoLeak(reverse,'Sefton Customer','B->A file');
  });

  await t.test('A cannot modify or delete B records',async()=>{
   const attempts=[
    await command(db,A,b.workspace,'customer.save',{name:'Injected by Sefton',type:'Commercial',address:'x',email:'x@example.test',notes:''}),
    await command(db,A,b.workspace,'customer.save',{id:b.customer.id,name:'Overwritten',type:'Commercial',address:'x',email:'x@example.test',notes:''}),
    await command(db,A,b.workspace,'job.update',{id:b.job.id,action:'check',value:0}),
    await command(db,A,b.workspace,'invoice.paid',{id:b.invoice.id}),
    await command(db,A,b.workspace,'quote.action',{id:b.quote.id,action:'accept'}),
    await as(db,A,`workspaces/${b.workspace}/delete`,{body:{confirm:true}}),
   ];
   for(const attempt of attempts)assert.notEqual(attempt.status,200,'cross-workspace mutation succeeded');

   const after=await as(db,B,'workspaces/'+b.workspace);
   assert.equal(after.status,200);
   assert.equal(after.body.state.customers.length,1);
   assert.equal(after.body.state.customers[0].name,'Mersey Customer');
   assert.equal(after.body.state.jobs.length,1);
   assert.equal(after.body.state.jobs[0].id,b.job.id);
   assert.equal(after.body.state.invoices.length,1);
   assert.equal(after.body.state.invoices[0].status,'Issued');
  });

  await t.test('B record identifiers cannot be used inside A',async()=>{
   const attempts=[
    await command(db,A,a.workspace,'customer.save',{id:b.customer.id,name:'Hijacked',type:'Commercial',address:'x',email:'x@example.test',notes:''}),
    await command(db,A,a.workspace,'job.update',{id:b.job.id,action:'cancel'}),
    await command(db,A,a.workspace,'invoice.paid',{id:b.invoice.id}),
    await command(db,A,a.workspace,'quote.action',{id:b.quote.id,action:'accept'}),
   ];
   for(const attempt of attempts)assert.notEqual(attempt.status,200,'foreign identifier accepted inside own workspace');
   const photo=await as(db,A,`workspaces/${a.workspace}/jobs/${b.job.id}/photos/${b.job.id}`);
   assert.equal(photo.status,404);assertNoLeak(photo,'Mersey Customer','foreign job photo in own workspace');
   const after=await as(db,B,'workspaces/'+b.workspace);
   assert.equal(after.body.state.customers[0].name,'Mersey Customer');
   assert.equal(after.body.state.jobs[0].status,'Completed');
   assert.equal(after.body.state.invoices[0].status,'Issued');
   assert.equal(after.body.state.quotes[0].status,'Draft');
  });

  await t.test('tampered workspace identifiers do not bypass isolation',async()=>{
   const variants=[
    `workspaces/${b.workspace.toUpperCase()}`,
    `workspaces/${encodeURIComponent(b.workspace)}%2F..%2F${a.workspace}`,
    `workspaces/${a.workspace}/..%2F${b.workspace}`,
    `workspaces//${b.workspace}`,
    `workspaces/${b.workspace}/`,
    `workspaces/${b.workspace}?workspace=${b.workspace}`,
   ];
   for(const path of variants){
    const response=await as(db,A,path);
    assert.notEqual(response.status,200,`tampered path returned data: ${path}`);
    assertNoLeak(response,'Mersey Customer',path);
   }
  });

  await t.test('workspace-selecting headers are ignored',async()=>{
   const headers={'x-quenvira-workspace':b.workspace,'x-workspace-id':b.workspace,'x-org-id':b.workspace};
   const own=await as(db,A,'workspaces/'+a.workspace,{headers});
   assert.equal(own.status,200);assert.equal(own.body.workspaceId,a.workspace);
   assert.ok(!JSON.stringify(own.body).includes('Mersey Customer'));
   const foreign=await as(db,A,'workspaces/'+b.workspace,{headers});
   assert.equal(foreign.status,404);assertNoLeak(foreign,'Mersey Customer','header-selected read');
  });

  await t.test('identity headers cannot be spoofed or omitted',async()=>{
   const anonymous=await call(db,'workspaces/'+a.workspace);
   const idOnly=await call(db,'workspaces/'+a.workspace,{user:A.id,email:''});
   const badEmail=await as(db,A,'workspaces/'+a.workspace,{headers:{'oai-authenticated-user-email':'not-an-email'}});
   const forged=await as(db,A,'workspaces/'+b.workspace,{headers:{'x-forwarded-user':B.id,'oai-authenticated-user-email':B.email}});
   assert.equal(anonymous.status,401);
   assert.equal(idOnly.status,401);
   assert.equal(badEmail.status,401);
   assert.equal(forged.status,404);
   assertNoLeak(forged,'Mersey Customer','forged headers');
   const duplicated=await call(db,'workspaces/'+b.workspace,{user:A.id,headers:{'oai-authenticated-user-id':`${A.id}, ${B.id}`}});
   assert.equal(duplicated.status,404);
   assertNoLeak(duplicated,'Mersey Customer','duplicated identity header');
  });

  await t.test('identity id governs scope when the email header disagrees',async()=>{
   const mixed=await as(db,A,'workspaces/'+a.workspace,{headers:{'oai-authenticated-user-email':B.email}});
   assert.equal(mixed.status,200);
   assert.equal(mixed.body.workspaceId,a.workspace);
   assert.ok(!JSON.stringify(mixed.body).includes('Mersey Customer'));
  });

  await t.test('A cannot list or create invitations inside B',async()=>{
   const list=await as(db,A,`workspaces/${b.workspace}/invitations`);
   const create=await as(db,A,`workspaces/${b.workspace}/invitations`,{body:{email:'intruder@example.test',staffId:b.staff.id}});
   assert.equal(list.status,404);assert.equal(create.status,404);
   assertNoLeak(list,'Mersey Customer','invitation list');assertNoLeak(create,'Mersey Customer','invitation create');
  });

  await t.test('both owners can still use their own workspace',async()=>{
   const sa=await as(db,A,'workspaces/'+a.workspace),sb=await as(db,B,'workspaces/'+b.workspace);
   assert.equal(sa.body.state.customers[0].name,'Sefton Customer');
   assert.equal(sb.body.state.customers[0].name,'Mersey Customer');
   assert.equal(sa.body.state.quotes.length,1);assert.equal(sb.body.state.quotes.length,1);
   assert.equal(sa.body.state.invoices[0].total>0,true);assert.equal(sb.body.state.invoices[0].total>0,true);
  });
 }finally{db.sqlite.close()}
});
