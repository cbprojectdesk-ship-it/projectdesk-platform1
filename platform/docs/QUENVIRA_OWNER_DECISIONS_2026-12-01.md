# Quenvira owner decisions — implementation record

Date: 1 December 2026
Owner: Charles Buckton, CCS Creative Technologies
Repository: `cbprojectdesk-ship-it/projectdesk-platform1`
PR: #64 (open, draft)
Branch: `feature/quenvira-launch-preparation-2026-11-22`

This record distinguishes code implementation from testing, deployment and operational activation. Nothing in this record authorises a merge, production deployment, live billing, customer email, production migration, refund, money movement, production schedule or production data deletion.

## Decision status

| Decision | Status | Evidence / remaining action |
|---|---|---|
| 1. Legacy staff-slot licensing | Already implemented and verified | `seatPolicy({})` returns `legacy-staff-slots`; the owner/manager does not consume a paid staff slot. Existing named-user seat and invitation checks remain. Owner-inclusive mode is not the default and is not activated. |
| 2. Cancel anytime, period-end access | Already implemented and verified | Stripe portal cancellation; `cancel_at_period_end` keeps paid access through the paid period and prevents renewal. UI shows the cancellation date. Regression `8702a2a` prevents a stale trial reminder after cancellation. |
| 3. Seven-day failed-renewal grace | Implemented and tested | `server/billing-policy.mjs` and `server/subscriptions.mjs` derive grace only from an authoritative open invoice with a failed attempt. `canWrite` is true during grace and false after it. Viewing, recovery and export remain. A payment-failure reminder statement is prepared but dispatch is gated by `QUENVIRA_PAYMENT_REMINDERS_ENABLED`; no customer email is sent. |
| 4. First-payment 14-day refund window | Partially implemented | Refund eligibility and human-review records are implemented in `server/billing-policy.mjs` and `server/billing-requests.mjs`. Managers can record a request; CCS administrators can record a decision. No refund is issued automatically. Provider refund execution is deliberately blocked pending separate authorisation. |
| 5. Human-reviewed payment disputes | Implemented and tested | Provider dispute events create a `billing_requests` dispute row for human review. No automatic account restriction or suspension is applied. Notification templates are prepared. Provider evidence preservation and customer notification remain operational/owner-controlled. |
| 6. Immediate upgrades, next-renewal downgrades | Partially implemented | `planChangeDirection` enforces direction, effective timing, confirmation and upgrade proration-disclosure requirements. The API records a plan-change request. Actual Stripe subscription/schedule changes and the precise prorated amount remain blocked pending an approved hosted provider test. |
| 7. Ninety-day customer-data recovery | Implemented as policy and display; deletion not activated | `customerDataRecovery` computes the 90-day recovery date from paid-through date, preserves legal holds, and distinguishes financial/statutory and security records. Entitlement and UI expose the recovery date. No production customer data is deleted. |
| 8. Thirty-day notification cleanup | Already implemented; activation gated | Existing `runEmailRetention` scrubs resolved notification payloads after 30 days, preserves unresolved delivery failures for review and respects legal holds. Routine application requires `QUENVIRA_RETENTION_ENABLED=true`; dry-run and holds remain available. |
| 9. CCS-managed monitoring and incident response | Prepared, not operational | `continuityHealth` now covers backup failure, missed backup, payment/webhook failure, security incident, application error, availability outage, monitor heartbeat and scheduled-task miss. Alert destination is `charles@ccscreativetech.co.uk`; responder is Charles Buckton. No schedule is installed and no alert is claimed operational. See the incident and rollback procedure. |
| 10. Controlled development authority | Recorded | Changes are confined to PR #64's existing branch. No merge, deployment, production migration, live billing, refund, customer email, schedule activation or Adverquay change was made. |

## Files changed in this implementation

- `server/billing-policy.mjs` — approved policy constants and pure grace, refund, recovery, plan-change and notification-retention rules.
- `server/billing-requests.mjs` — refund/dispute/plan-change records and CCS-admin human review; no money movement.
- `server/subscriptions.mjs` — authoritative grace entitlement, first-paid-invoice lookup, dispute recording.
- `server/subscription-reminders.mjs` — prepared payment-failure reminder.
- `server/invoice-delivery.mjs` — payment-reminder activation gate and validation.
- `server/security-notifications.mjs` — payment, dispute, refund and package-change templates.
- `server/api.mjs` — manager billing-request route and CCS-admin review route.
- `server/continuity-health.mjs` — additional redacted monitoring signals.
- `db/schema.ts`, `drizzle/0007_ambiguous_masque.sql` — additive `billing_requests` table and indexes.
- `scripts/verify-migrations.mjs` — requires the new table.
- `public/workspace.js` — grace, 90-day recovery and approved legacy-seat wording.
- `public/subscription-terms.html`, `public/subscription-terms-solo-team.html` — customer-facing policy wording.
- `tests/billing-policy.test.mjs`, `tests/billing-requests.test.mjs`, `tests/subscription-reminders.test.mjs`, `tests/subscriptions.test.mjs`, `tests/workspace.test.mjs`, `tests/continuity-watch.test.mjs` — policy and regression coverage.

## Still required before launch

- Hosted identity boundary and real-principal tenant isolation.
- Hosted D1/R2 migration and actual-key isolated restore evidence.
- Stripe sandbox lifecycle, proration and package-change acceptance.
- Resend approved-recipient delivery, bounce and retry acceptance.
- Monitoring destination, responder, test alert and rollback drill activation.
- Legal/commercial approval of terms, business address, ICO position, DPA/transfers and complaint records.
- Human/device/accessibility acceptance.
- Separate owner approval to merge, deploy, activate live billing, send customer email, run production migrations, issue refunds, activate schedules or launch.
