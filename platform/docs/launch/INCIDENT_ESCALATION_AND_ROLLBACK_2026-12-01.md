# Quenvira incident escalation and rollback procedure

Status: prepared only. No production schedule, pager or alert delivery is operational.

## Ownership

- Critical alert destination: `charles@ccscreativetech.co.uk`
- Initial incident responder: Charles Buckton, CCS Creative Technologies
- Additional expenditure: £0

## Prepared signals

`server/continuity-health.mjs` produces redacted boolean signals for:

- `backup_failed`
- `backup_missed`
- `automation_finalisation_unresolved`
- `automation_failed`
- `monitor_missed`
- `payment_webhook_failed`
- `security_incident`
- `application_error`
- `task_missed`
- `service_outage` from the monitor adapter

A signal is not proof of the underlying cause. Alerts contain a stable incident reference and redacted facts, never provider responses, customer content or credentials.

## Escalation

1. Record the incident reference, time, platform and signal. Do not paste secrets, card data or customer records into email.
2. Check the health endpoint and private operational evidence.
3. For a suspected payment or webhook failure, verify the Stripe event receipt and subscription state read-only. Do not retry charges, issue refunds or change entitlements from the monitor.
4. For a suspected security incident, preserve logs and evidence, restrict access only after human review, and follow the documented 72-hour awareness assessment where a personal-data breach may be reportable.
5. For a suspected backup failure, retain the encrypted artifact and record the last verified backup. Do not use a recovery key or restore production data without separate owner approval.
6. For an application error or outage, stop writes if integrity is uncertain. Keep read, export and recovery paths available where safe.
7. Escalate to the owner with: what is known, what is not known, affected records, containment, recovery options and the next decision.
8. Close only after a named human records the resolution and any follow-up action.

## Rollback and recovery

Preconditions: owner approval, a verified backup, an isolated empty target, and an approved secure executor. Actual recovery keys must not be read, copied or used in this development environment.

1. Stop new writes and preserve the current database and encrypted backup. Do not delete the failed state.
2. Record the current deployment version, migration state and evidence.
3. Run the isolated restore procedure against a new empty directory and empty database. Never restore over production.
4. Verify schema version, foreign-key check, row counts, authentication boundaries, financial records and a sample of customer records.
5. If the isolated restore is not clean, stop and escalate. Do not attempt a production migration as a workaround.
6. Obtain separate written owner approval before any production restore, migration, key use, secret change or deployment.
7. After an approved recovery, verify read, export, recovery and entitlement behaviour; record the outcome and notify the owner.

## Activation checklist

- [ ] Owner confirms the destination and responder.
- [ ] Test alert generated in a safe environment.
- [ ] Provider acceptance observed; delivery and bounce handling verified separately.
- [ ] Missed-run threshold agreed.
- [ ] Rollback drill completed with a verified backup and isolated target.
- [ ] Separate approval recorded before any schedule, customer email or rollback operation is activated.

Until every item is complete, this is preparation only.
