// Owner-approved Quenvira commercial policy. Pure functions only: no money moves,
// no provider calls and no production retention is activated here.
export const POLICY = Object.freeze({
  staffLicensing: 'legacy-staff-slots',
  cancellation: 'anytime',
  graceDays: 7,
  refundWindowDays: 14,
  dataRecoveryDays: 90,
  notificationRetentionDays: 30,
  planUpgrade: 'immediate',
  planDowngrade: 'next-renewal',
  alertDestination: 'charles@ccscreativetech.co.uk',
  incidentResponder: 'Charles Buckton, CCS Creative Technologies',
});

const DAY = 86400000;
const ms = value => {
  if (typeof value === 'number' && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};
const iso = value => new Date(value).toISOString();

export function failedRenewalGrace({ subscription, invoice, now = Date.now() }) {
  if (!subscription || !['past_due', 'unpaid'].includes(subscription.status)) return { active: false, reason: 'subscription-not-past-due' };
  if (!invoice || invoice.status !== 'open' || Number(invoice.amount_remaining) <= 0) return { active: false, reason: 'no-open-invoice' };
  if (!(invoice.attempted === true || (Number.isSafeInteger(invoice.attempt_count) && invoice.attempt_count > 0))) return { active: false, reason: 'no-failed-attempt' };
  const failedAt = ms(invoice.status_transitions?.finalized_at ?? invoice.created);
  if (failedAt === null) return { active: false, reason: 'failure-time-unavailable' };
  const endsAt = failedAt + POLICY.graceDays * DAY;
  return {
    active: now < endsAt,
    failedAt: iso(failedAt),
    endsAt: iso(endsAt),
    daysRemaining: Math.max(0, Math.ceil((endsAt - now) / DAY)),
  };
}

export function refundEligibility({ firstPaymentAt, requestedAt = Date.now(), firstPayment = true, customerType = 'business' }) {
  const paidAt = ms(firstPaymentAt), askedAt = ms(requestedAt);
  if (paidAt === null || askedAt === null) return { eligible: false, status: 'review', reason: 'Payment date unavailable', requiresHumanReview: true, statutoryRightsPreserved: true, consumerRightsApply: customerType === 'consumer' };
  if (!firstPayment) return { eligible: false, status: 'individual-review', reason: 'Subsequent payment refunds are reviewed individually', windowEndsAt: iso(paidAt + POLICY.refundWindowDays * DAY), requiresHumanReview: true, statutoryRightsPreserved: true, consumerRightsApply: customerType === 'consumer' };
  const windowEndsAt = paidAt + POLICY.refundWindowDays * DAY;
  const within = askedAt >= paidAt && askedAt < windowEndsAt;
  return {
    eligible: within,
    status: within ? 'eligible-for-review' : 'outside-window',
    reason: within ? 'Within the 14-day first-payment window; human review required' : 'Outside the 14-day first-payment window; individual review required',
    windowEndsAt: iso(windowEndsAt),
    requiresHumanReview: true,
    statutoryRightsPreserved: true,
    consumerRightsApply: customerType === 'consumer',
  };
}

export function customerDataRecovery({ paidThrough, now = Date.now(), legalHold = false }) {
  const paidUntil = ms(paidThrough);
  if (paidUntil === null) return { status: 'unknown', recoveryUntil: null, financialRecordsRetained: 'statutory', securityRecordsRetained: 'policy' };
  const recoveryUntil = paidUntil + POLICY.dataRecoveryDays * DAY;
  const base = { recoveryUntil: iso(recoveryUntil), financialRecordsRetained: 'statutory', securityRecordsRetained: 'policy' };
  if (legalHold) return { ...base, status: 'legal-hold' };
  if (now < paidUntil) return { ...base, status: 'paid-access' };
  if (now < recoveryUntil) return { ...base, status: 'recovery', daysRemaining: Math.max(0, Math.ceil((recoveryUntil - now) / DAY)) };
  return { ...base, status: 'expired' };
}

export function planChangeDirection({ currentPlan, targetPlan }) {
  if (!currentPlan || !targetPlan) return { allowed: false, reason: 'Both current and target plans are required' };
  if (currentPlan.id === targetPlan.id) return { allowed: false, reason: 'The target plan is already active' };
  if (!Number.isSafeInteger(currentPlan.amount) || !Number.isSafeInteger(targetPlan.amount)) return { allowed: false, reason: 'Plan prices are unavailable' };
  const upgrade = targetPlan.amount > currentPlan.amount;
  return {
    allowed: true,
    direction: upgrade ? 'upgrade' : 'downgrade',
    effective: upgrade ? POLICY.planUpgrade : POLICY.planDowngrade,
    requiresConfirmation: true,
    prorationDisclosureRequired: upgrade,
  };
}

export function notificationRetentionState({ resolvedAt, now = Date.now(), held = false }) {
  if (held) return { status: 'held', scrubAt: null };
  const resolved = ms(resolvedAt);
  if (resolved === null) return { status: 'unresolved', scrubAt: null };
  const scrubAt = resolved + POLICY.notificationRetentionDays * DAY;
  return now >= scrubAt ? { status: 'eligible', scrubAt: iso(scrubAt) } : { status: 'retained', scrubAt: iso(scrubAt) };
}
