// Billing request and human-review records only. This module never moves money,
// retries a provider payment or restricts a customer account.
import {refundEligibility} from './billing-policy.mjs';
const KINDS = new Set(['refund', 'plan-change']);
const ACTIONS = new Set(['approve', 'decline', 'complete']);
const text = (value, max) => typeof value === 'string' && value.trim() && value.length <= max ? value.trim() : null;
async function manager(db, workspace, user) {
  const row = await db.prepare("SELECT role FROM memberships WHERE workspace_id=? AND user_id=?").bind(workspace, user).first();
  if (row?.role !== 'manager') throw Error('Workspace manager access required.');
}
export function refundRequestEligibility({firstPaymentAt, requestedAt, firstPayment = true, customerType = 'business'}) {
  return refundEligibility({firstPaymentAt, requestedAt, firstPayment, customerType});
}

export async function createBillingRequest(db, {workspace, user, kind, details, now = new Date().toISOString(), eligibility = null, providerReference = null}) {
  await manager(db, workspace, user);
  if (!KINDS.has(kind)) throw Error('Choose refund or plan-change.');
  const clean = text(details, 1000);
  if (!clean) throw Error('Describe the request in up to 1,000 characters.');
  const id = 'billing-request-' + crypto.randomUUID();
  await db.batch([
    db.prepare("INSERT INTO billing_requests(id,workspace_id,kind,status,requested_by,requested_at,details,eligibility,provider_reference,created_at,updated_at) VALUES(?,?,?,'open',?,?,?,?,?,?,?)").bind(id, workspace, kind, user, now, clean, eligibility ? JSON.stringify(eligibility) : null, providerReference, now, now),
    db.prepare("INSERT INTO events(workspace_id,id,user_id,action,created_at) VALUES(?,?,?,?,?)").bind(workspace, id, user, 'billing.request.' + kind, now),
  ]);
  return {id, kind, status: 'open', requestedAt: now};
}

export async function listBillingRequests(db, workspace, user) {
  await manager(db, workspace, user);
  const result = await db.prepare("SELECT id,kind,status,requested_at,details,eligibility,decision,decided_at,outcome FROM billing_requests WHERE workspace_id=? ORDER BY requested_at DESC LIMIT 100").bind(workspace).all();
  return result.results;
}

export async function recordProviderDispute(db, {workspace, providerReference, now = new Date().toISOString()}) {
  if (typeof providerReference !== 'string' || !/^[\w:.-]{1,200}$/.test(providerReference)) throw Error('A provider dispute reference is required.');
  const existing = await db.prepare("SELECT id FROM billing_requests WHERE kind='dispute' AND provider_reference=? LIMIT 1").bind(providerReference).first();
  if (existing) return existing;
  const id = 'billing-request-' + crypto.randomUUID();
  await db.prepare("INSERT INTO billing_requests(id,workspace_id,kind,status,requested_by,requested_at,details,provider_reference,created_at,updated_at) VALUES(?,?,'dispute','open','provider:stripe',?,?,?,?,?)").bind(id, workspace, now, 'Payment provider dispute received. Preserve evidence and review manually; no automatic suspension has been applied.', providerReference, now, now).run();
  return {id};
}

export function providerDisputeStatement(db, {workspace, providerReference, now}) {
  const id = 'billing-request-' + crypto.randomUUID();
  return db.prepare("INSERT INTO billing_requests(id,workspace_id,kind,status,requested_by,requested_at,details,provider_reference,created_at,updated_at) SELECT ?,?,'dispute','open','provider:stripe',?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM billing_requests WHERE kind='dispute' AND provider_reference=?)").bind(id, workspace, now, 'Payment provider dispute received. Preserve evidence and review manually; no automatic suspension has been applied.', providerReference, now, now, providerReference);
}

export async function adminBillingRequests(db, {status, limit = 200} = {}) {
  const states = Array.isArray(status) ? status : ['open', 'approved', 'declined', 'completed'];
  const placeholders = states.map(() => '?').join(',');
  const result = await db.prepare(`SELECT id,workspace_id,kind,status,requested_by,requested_at,details,eligibility,provider_reference,decision,decided_by,decided_at,outcome FROM billing_requests WHERE status IN (${placeholders}) ORDER BY requested_at DESC LIMIT ?`).bind(...states, Math.min(Math.max(Number(limit) || 200, 1), 500)).all();
  return {requests: result.results};
}

export async function adminReviewBillingRequest(db, {id, action, note, actor, now = new Date().toISOString()}) {
  if (actor?.ccsAdmin !== true) throw Error('CCS administrator review required.');
  if (typeof id !== 'string' || !/^billing-request-[\w-]{1,100}$/.test(id)) throw Error('Invalid billing request.');
  if (!ACTIONS.has(action)) throw Error('Choose approve, decline or complete.');
  const clean = text(note, 1000);
  if (!clean || clean.length < 10) throw Error('Record a review note of at least 10 characters.');
  const existing = await db.prepare("SELECT * FROM billing_requests WHERE id=?").bind(id).first();
  if (!existing) throw Error('Billing request not found.');
  if (existing.status === 'completed') throw Error('This billing request is already complete.');
  const status = action === 'approve' ? 'approved' : action === 'decline' ? 'declined' : 'completed';
  await db.batch([
    db.prepare("UPDATE billing_requests SET status=?,decision=?,decided_by=?,decided_at=?,outcome=?,updated_at=? WHERE id=?").bind(status, action, actor.userId, now, clean, now, id),
    db.prepare("INSERT INTO events(workspace_id,id,user_id,action,created_at) VALUES(?,?,?,?,?)").bind(existing.workspace_id, 'billing-review-' + crypto.randomUUID(), actor.userId, 'billing.review.' + action, now),
  ]);
  return {id, status, action, reviewedBy: actor.userId};
}
