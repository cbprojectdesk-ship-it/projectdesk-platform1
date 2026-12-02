// Reuse the existing durable, leased email outbox; no transport or entitlement changes.
import {failedRenewalGrace} from './billing-policy.mjs';
const validEmail=email=>typeof email==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
export function subscriptionReminderStatement(db,{account,subscription,invoice,config,now=Date.now()}){
 if(!subscription||subscription.status!=='trialing'||subscription.cancel_at_period_end||subscription.livemode!==(config.mode==='live'))return null;
 const plan=config.plans?.find(p=>p.price===(typeof subscription.items?.data?.[0]?.price==='string'?subscription.items.data[0].price:subscription.items?.data?.[0]?.price?.id));
 if(!plan||subscription.items.data.length!==1||subscription.items.data[0].quantity!==1)return null;
 const due=invoice.next_payment_attempt??invoice.due_date,expiry=subscription.trial_end;
 if(!Number.isSafeInteger(due)||due*1000<=now||!Number.isSafeInteger(expiry)||expiry*1000<=now||expiry>due||!Number.isSafeInteger(invoice.amount_due)||invoice.amount_due<0||invoice.currency!=='gbp')throw Error('Verified future payment and promotional expiry facts are required.');
 if(!validEmail(invoice.customer_email)||!validEmail(config.reminderFrom))throw Error('Verified billing email and configured service sender are required.');
 const date=seconds=>new Date(seconds*1000).toISOString().slice(0,10)+' (UTC)',money=new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'});
 const payload=JSON.stringify({from:config.reminderFrom,to:[invoice.customer_email],subject:'Quenvira — your first subscription payment is approaching',text:`Package: ${plan.name}.\n\nYour promotional trial expires on ${date(expiry)}. Your upcoming payment is ${money.format(invoice.amount_due/100)} on ${date(due)}. The normal monthly package price is ${money.format(plan.amount/100)}; the invoice amount includes applicable credits or discounts.\n\nA paid subscription was explicitly selected during your trial. To prevent the next renewal, open Quenvira Settings, choose Subscription & billing, then Manage subscription / cancel before the payment date. There is no cancellation exit fee. Contact CCS if you need help.`,reply_to:'charles@ccscreativetech.co.uk'});
 const id='subscription-reminder:'+config.mode+':'+subscription.id,reference='subscription-reminder:'+account.customer_id+':'+subscription.id+':'+due,timestamp=new Date(now).toISOString();
 return db.prepare(`INSERT OR IGNORE INTO invoice_outbox(id,workspace_id,invoice_id,mode,payload,status,next_attempt_at,created_at,updated_at) SELECT ?,workspace_id,?,?,?,'queued',?,?,? FROM subscription_accounts WHERE workspace_id=? AND customer_id=?`).bind(id,reference,config.mode,payload,timestamp,timestamp,timestamp,account.workspace_id,account.customer_id);
}
export function subscriptionPaymentFailedStatement(db,{account,subscription,invoice,config,now=Date.now()}){
 if(!subscription||!['past_due','unpaid'].includes(subscription.status)||subscription.livemode!==(config.mode==='live'))return null;
 if(!invoice||invoice.status!=='open'||invoice.currency!=='gbp'||!Number.isSafeInteger(invoice.amount_due)||invoice.amount_due<=0)return null;
 const grace=failedRenewalGrace({subscription,invoice,now});if(!grace.active)return null;
 if(!validEmail(invoice.customer_email)||!validEmail(config.reminderFrom))throw Error('Verified billing email and configured service sender are required.');
 const money=new Intl.NumberFormat('en-GB',{style:'currency',currency:'GBP'}),date=value=>value.slice(0,10)+' (UTC)';
 const payload=JSON.stringify({from:config.reminderFrom,to:[invoice.customer_email],subject:'Quenvira — a renewal payment needs attention',text:`A renewal payment of ${money.format(invoice.amount_due/100)} could not be completed.\n\nYour seven-day grace period ends on ${date(grace.endsAt)}. Paid functionality remains available during this period. Viewing, recovery and export remain available. To update your payment details, open Quenvira Settings, choose Subscription & billing, then Manage subscription. The payment provider controls retries; Quenvira does not make a duplicate charge. There is no cancellation exit fee. Contact CCS if you need help.`,reply_to:'charles@ccscreativetech.co.uk'});
 const id='subscription-payment-reminder:'+config.mode+':'+invoice.id,reference='subscription-payment-reminder:'+account.customer_id+':'+subscription.id+':'+invoice.id,timestamp=new Date(now).toISOString();
 return db.prepare(`INSERT OR IGNORE INTO invoice_outbox(id,workspace_id,invoice_id,mode,payload,status,next_attempt_at,created_at,updated_at) SELECT ?,workspace_id,?,?,?,'queued',?,?,? FROM subscription_accounts WHERE workspace_id=? AND customer_id=?`).bind(id,reference,config.mode,payload,timestamp,timestamp,timestamp,account.workspace_id,account.customer_id);
}
