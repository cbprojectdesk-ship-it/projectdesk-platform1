import test from 'node:test';import assert from 'node:assert/strict';
import {database,setup} from './support/database.mjs';
import {webhook} from '../server/subscriptions.mjs';
import {dispatchEmails} from '../server/invoice-delivery.mjs';
test('signed-fixture upcoming invoice queues one trial reminder, honours send activation and includes all payment facts',async()=>{
 const db=database(),w=await setup(db),now=Math.floor(Date.now()/1000),due=now+3*86400;
 try{
  db.sqlite.prepare("INSERT OR IGNORE INTO subscription_accounts(workspace_id,trial_end,customer_id,checkout_generation) VALUES(?,?,?,0)").run(w,new Date(due*1000).toISOString(),'cus_fixture');db.sqlite.prepare('UPDATE subscription_accounts SET customer_id=? WHERE workspace_id=?').run('cus_fixture',w);
  const subscription={id:'sub_fixture',customer:'cus_fixture',livemode:false,status:'trialing',trial_end:due,items:{data:[{price:{id:'price_solo'},quantity:1}]}};
  const event={id:'evt_reminder_fixture',type:'invoice.upcoming',livemode:false,data:{object:{customer:'cus_fixture',subscription:'sub_fixture',customer_email:'fixture@example.invalid',currency:'gbp',amount_due:799,next_payment_attempt:due}}};
  const config={mode:'test',secret:'fixture',reminderFrom:'sender@example.invalid',plans:[{name:'Solo',price:'price_solo',amount:799}]};
  const client={webhooks:{constructEventAsync:async()=>event},subscriptions:{list:async()=>({data:[subscription],has_more:false})}};
  const request=()=>new Request('https://quenvira.test/webhook',{method:'POST',body:'{}',headers:{'stripe-signature':'fixture'}});
  assert.equal((await webhook(request(),db,config,client)).received,true);assert.equal((await webhook(request(),db,config,client)).replayed,true);
  const rows=db.sqlite.prepare("SELECT * FROM invoice_outbox WHERE id LIKE 'subscription-reminder:%'").all();assert.equal(rows.length,1);const payload=JSON.parse(rows[0].payload);
  for(const phrase of ['Solo','£7.99',new Date(due*1000).toISOString().slice(0,10),'trial expires','Manage subscription / cancel','no cancellation exit fee'])assert.ok(payload.text.includes(phrase),phrase);
  const sendConfig={mode:'test',key:'fixture',from:'sender@example.invalid',allowlist:['fixture@example.invalid']};let calls=0;const fetcher=async()=>{calls++;return new Response('{"id":"fictional_provider"}')};
  await dispatchEmails(db,sendConfig,{workspace:w,fetcher});assert.equal(calls,0);
  await dispatchEmails(db,{...sendConfig,promotionRemindersEnabled:true},{workspace:w,fetcher});assert.equal(calls,1);
  await dispatchEmails(db,{...sendConfig,promotionRemindersEnabled:true},{workspace:w,fetcher});assert.equal(calls,1);
 }finally{db.sqlite.close();}
});
test('a scheduled cancellation prevents a queued trial reminder from being dispatched',async()=>{
 const db=database(),w=await setup(db),now=Math.floor(Date.now()/1000),due=now+3*86400;
 try{
  db.sqlite.prepare("INSERT OR IGNORE INTO subscription_accounts(workspace_id,trial_end,customer_id,checkout_generation) VALUES(?,?,?,0)").run(w,new Date(due*1000).toISOString(),'cus_fixture');
  const subscription={id:'sub_fixture',customer:'cus_fixture',livemode:false,status:'trialing',trial_end:due,cancel_at_period_end:false,items:{data:[{price:{id:'price_solo'},quantity:1}]}};
  let event={id:'evt_reminder_fixture',type:'invoice.upcoming',livemode:false,data:{object:{customer:'cus_fixture',subscription:'sub_fixture',customer_email:'fixture@example.invalid',currency:'gbp',amount_due:799,next_payment_attempt:due}}};
  const config={mode:'test',secret:'fixture',reminderFrom:'sender@example.invalid',plans:[{name:'Solo',price:'price_solo',amount:799}]};
  const client={webhooks:{constructEventAsync:async()=>event},subscriptions:{list:async()=>({data:[subscription],has_more:false})}};
  const request=()=>new Request('https://quenvira.test/webhook',{method:'POST',body:'{}',headers:{'stripe-signature':'fixture'}});
  await webhook(request(),db,config,client);
  assert.equal(db.sqlite.prepare("SELECT status FROM invoice_outbox WHERE id LIKE 'subscription-reminder:%'").get().status,'queued');
  subscription.cancel_at_period_end=true;event={id:'evt_cancel_fixture',type:'customer.subscription.updated',livemode:false,data:{object:subscription}};
  assert.equal((await webhook(request(),db,config,client)).received,true);
  assert.equal(db.sqlite.prepare("SELECT status FROM invoice_outbox WHERE id LIKE 'subscription-reminder:%'").get().status,'cancelled');
  let calls=0;const fetcher=async()=>{calls++;return new Response('{"id":"fictional_provider"}')};
  await dispatchEmails(db,{mode:'test',key:'fixture',from:'sender@example.invalid',allowlist:['fixture@example.invalid'],promotionRemindersEnabled:true},{workspace:w,fetcher});
  assert.equal(calls,0);
 }finally{db.sqlite.close();}
});
