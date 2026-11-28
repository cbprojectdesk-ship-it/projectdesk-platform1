# Quenvira subscription protection — 28 November 2026

Status: **isolated engineering verification only. NO-GO for commercial launch or real
customer data.** This record is AI-assisted engineering evidence, not independent human
review, legal advice or production acceptance.

## Scope delivered

- Named-user licence and fair-use notice, recorded with version, accepting identity and
  timestamp at registration, business-terms acceptance, and checkout.
- One authentication identity may hold one staff seat. A database unique index plus a
  server precheck prevents a second account linking to an existing named seat. Historical
  duplicates make the migration fail without deleting or reassigning access.
- Owner/staff seat usage is exposed in the manager subscription and security views.
  Pending invitations reserve capacity; invitation creation checks the seat in the same
  SQL transaction as the invitation row, closing the concurrent-invitation race.
- Manager security review for advisory client/device, region, command-rate and staff-seat
  signals. Signals are pseudonymous: no raw IP address, user-agent or GPS is stored in the
  application. Retention defaults to 30 days and is configurable within bounds.
- Human review actions: acknowledge/request verification, warn, resolve, dismiss, refer.
  No automatic suspension, deletion, revocation or charge is performed.
- A separately authorised CCS administrator API can list cases and apply a recorded staff
  restriction or reinstatement. Manager/owner accounts are deliberately excluded from
  automatic restriction and require a separate ownership/recovery review.
- Recovery, export and manager access remain available when a subscription lapses or the
  provider is unavailable. The security dashboard itself remains readable during a
  provider outage.
- Security headers are applied at the actual Worker API and MCP boundaries as well as
  the existing static/HTML policy. The built Worker was probed locally for normal pages,
  redirects, API errors and assets.

## Commercial-policy conflict (owner decision required)

The repository's existing enforcement is the **legacy staff-slot policy**:
`maxStaff` active staff records and `maxStaffAccounts` linked staff identities, with Solo
restricted to the owner. The new proposed rule is **owner-inclusive**: one owner plus
active staff must fit `maxPeople`.

The implementation exposes `QUENVIRA_SEAT_POLICY=legacy-staff-slots|owner-inclusive`.
The default remains `legacy-staff-slots`, so no existing entitlement is silently changed.
The owner-inclusive policy is tested but is **not enabled by default** pending the
owner's recorded approval. At Team 5 with four active staff records, the two policies
differ: legacy reports 4 allocated of 5 and owner-inclusive reports 5 allocated of 5.
The application will not delete, downgrade, revoke or retrospectively charge any existing
records when the policy is changed; it blocks new allocation and records an over-limit
state instead.

## Migration and recovery

- New migration: `drizzle/0005_named_user_protection.sql`.
- It adds nullable acceptance columns and six bounded security/seat tables, and creates a
  partial unique index on `(workspace_id, staff_id)` for staff memberships.
- If historical duplicate seats exist, the index creation fails. That is intentional:
  a human must identify the owners of those records. No automatic deletion, reassignment
  or revocation is performed by this migration.
- `npm run db:verify` passes six migrations and seventeen required tables with foreign-key
  and quick checks.
- Recovery format v3 includes the new tables. Existing v1/v2 snapshots remain restorable
  into a new database with the security tables empty; v2 `subscription_accounts` rows use
  null defaults for the new nullable acceptance columns. Restoring a v1/v2 snapshot does
  not invent acceptance evidence or security history.
- No migration was applied to any hosted or production database.

## Verification

Run from `platform/`:

| Check | Result |
|---|---|
| Platform suite | **330 passed, 0 failed** |
| Browser acceptance (CI, Chromium/Firefox/WebKit, four viewports) | **144 passed** |
| Root demonstration suite | **59 passed, 0 failed** |
| ESLint | passed, zero warnings |
| TypeScript | passed |
| Migration verification | 6 migrations, 17 required tables, foreign-key/quick checks OK |
| Production build | passed |
| New licensing/security tests | 8 cases, including concurrent invitation reservation, second-identity rejection, seam policy comparison, risk-signal minimisation, human review, admin restriction/reinstatement and isolated notification templates |

The local built Worker probe returned baseline headers on `/`, static HTML, a `307`
redirect, API `401`/`503` responses, MCP `405` and a static asset. The `/` response used a
nonce CSP; static HTML used the strict `public/_headers` CSP. No hosted or production
header, identity or D1/R2 acceptance is claimed. Final pushed head:
`e225b609fc6abdf1de706079e72f1800bb788fb8`.

## Remaining owner decisions and access blockers

1. Approve or reject owner-inclusive enforcement and the exact migration/rollout date.
2. Approve the named-user notice and privacy wording with legal review, including the
   retention period, administrator access and fair-use evidence.
3. Configure a real CCS administrator identity allowlist; without it every administrator
   endpoint fails closed.
4. Decide whether additional verification should block sensitive actions, rather than
   only recording a review request.
5. Decide the appeal, warning, restriction and reinstatement policy; the implementation
   records decisions but does not define a legal appeals timetable.
6. Confirm the production migration history before applying `0005`, and use an isolated
   restore/preflight rehearsal with the owner's recovery key. No recovery key was accessed
   or changed in this work.
7. Hosted identity, D1/R2, Stripe test-mode lifecycle, browser/device and independent human
   review remain outstanding. Billing, registrations, production data, DNS, schedules and
   customer email remain unchanged.

No customer or promotional email was sent. Notification templates are preparation only.
