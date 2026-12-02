# Quenvira final release-readiness handover — 29 November 2026

Status: **BLOCKED — OWNER ACTION REQUIRED.** Isolated engineering verification is
complete and the confirmed local defects found in this pass are fixed. No production
deployment, migration, billing activation, customer email, DNS or secret change was made.

## A. Repository state

- Repository: `cbprojectdesk-ship-it/projectdesk-platform1`
- Development branch: `feature/quenvira-launch-preparation-2026-11-22`
- PR #64: open, draft, clean; https://github.com/cbprojectdesk-ship-it/projectdesk-platform1/pull/64
- Final code verification before this evidence commit: `52abea068d60053c0085120c400018f58d037978`
- Preserved PRs: #52 `a1e189f9ff1b93050155e932d4e846ead882f7d3`, #60
  `67e53e59dd8629eba13f1818e6d432f46eb52868`, #61
  `5571cebab52e3b0915ca1314ebbdd16f1cbec890`. All are open, clean and have successful
  checks. They are not ancestors of PR #64; the branch contains the separately reviewed
  integration tree `526f0cf` and must not be treated as a substitute for those records.
- No conflicting merge was attempted and no preserved PR was modified.

## B. Verification

| Check | Actual result |
|---|---|
| Platform suite `npm test` | **335 passed, 0 failed** |
| Root demonstration suite | **59 passed, 0 failed** |
| Browser acceptance (CI, Chromium/Firefox/WebKit, four viewports) | **144 passed** |
| Syntax `npm run check` | passed |
| ESLint | passed, zero warnings |
| TypeScript `npx tsc --noEmit` | passed |
| Production build `npm run build` | passed |
| Migration verification `npm run db:verify` | 6 migrations, 17 required tables, foreign-key/quick checks OK |
| Production dependency audit `corepack pnpm audit --prod --audit-level high` | no known vulnerabilities |
| Full dependency audit | one moderate development-only `minimatch` advisory; no high or critical |

The prior reported 523 total was consistent with 320 platform + 59 root + 144 browser
cases. The current total is 538 (335 + 59 + 144).

### Confirmed defects fixed in this pass

1. **MCP identity-proof bypass.** `emailMcp` accepted forged identity headers when
   `QUENVIRA_IDENTITY_PROOF_SECRET` was configured, and its internal dispatch request
   omitted the proof. Both paths now require/propagate the HMAC proof. Regression tests
   cover unsigned rejection, signed calls and signed internal dispatch.
2. **Structurally invalid commands bypassed the failed-command counter.** Invalid
   `requestId`, invalid command shape and wrong command endpoint returned `400` before
   `consumeCommandAttempt`. These paths now consume the same bounded counter. Regression
   test sends 120 invalid commands and confirms the next is `429`.
3. **Owner staff profile was double-counted in owner-inclusive invitations.** The seat
   display, invitation reservation SQL and retry path now exclude the manager’s own staff
   profile before adding the owner seat. Regression test covers display and reservation.
4. Documentation counts and the current final head were corrected.

### Security findings

- Tenant isolation, staff projections, manager-only operations, cross-tenant denial,
  invitation expiry/revocation, stale revisions, idempotent request hashes, same-origin
  POST checks, bounded request bodies, failed-command throttling and provider-outage
  fail-closed behaviour have regression coverage.
- The optional identity proof is a **static HMAC of id and email**. It is defence in
  depth, not a replay-resistant session token; a captured proof can be replayed until the
  host contract changes. It is not enabled by default. The managed host must strip caller
  identity headers and keep the Worker origin private.
- `QUENVIRA_IDENTITY_PROOF_SECRET` remains optional; without it, the application relies
  on the managed Sites identity boundary. Hosted header stripping is not proven locally.

### Database and recovery

- Migration verification is in-memory/disposable only. `0005_named_user_protection.sql`
  has not been applied to D1 or production.
- Recovery tests cover consistent snapshots, encrypted backup/restore, wrong key and
  tampering, nonempty targets, foreign-key rollback, v1/v2/pre-upgrade v3 compatibility,
  ambiguous email quarantine, financial restore guards and tenant scoping.
- No production database or recovery key was accessed, replaced or rotated.

### Stripe and Resend

- Stripe tests cover disabled/incomplete configuration, signed webhooks, duplicate and
  stale events, checkout idempotency, trial anchoring, paid-state settlement, portal,
  cancellation and risk-event ownership.
- Resend tests cover signed webhooks, duplicate event IDs, bounded retry, stable provider
  idempotency key, lease claiming, 23-hour boundary, bounce/complaint suppression and
  ambiguous outcomes held for review.
- All provider calls are mocks/fixtures. No live payment, invoice or external email was
  sent. Resend customer sending remains disabled.

## C. Remaining blockers

Critical / owner action:

1. Hosted identity boundary: prove the managed host strips caller headers, injects a
   verified principal and keeps the Worker origin private, or verify the standalone
   Cloudflare Access path.
2. Independent human review and branch-protection approval for PR #64.
3. Hosted D1/R2 provisioning, reviewed migration history, complete consistent export and
   isolated restore rehearsal with the actual recovery key.
4. Authorised Stripe test-mode lifecycle and Resend approved-recipient delivery/bounce/
   complaint evidence.
5. Monitoring/paging destination, named on-call owner and a tested production rollback
   drill.
6. Owner decisions: owner-inclusive seat policy and legacy-policy transition,
   cancellation/grace/refunds and package changes, invoice-email activation and
   retention, legal/DPA/privacy/VAT and final commercial approval. Cross-platform
   promotional, geographic-area and referral rules do not apply to Quenvira.

Non-critical:

- Static identity-proof replay limitation described above.
- Full dependency audit retains one moderate development-only `minimatch` advisory; the
  production audit is clean.
- No local Playwright browser binaries; browser evidence is the real CI run.

## D. Reproduce

```bash
cd platform
npm test
npm run check
npm run lint
npx tsc --noEmit
npm run build
npm run db:verify
corepack pnpm audit --prod --audit-level high
cd ..
npm test
```

Browser CI runs the six configured projects and 144 cases; see the `browsers` job on the
PR #64 head.

## E. Recommendation

**BLOCKED — OWNER ACTION REQUIRED.** The isolated engineering candidate is ready for
independent review and private staging preparation. It is not approved for production,
live billing, real customer data or customer email until the hosted identity, recovery,
provider, monitoring and owner-decision gates are closed. Automated tests passing does
not establish production readiness.

## Mandatory CCS acceptance supplement — 30 November 2026

Apply [CCS protocol v1.0](../../../docs/CCS_DESIGN_DEVELOPMENT_UX_PROTOCOL.md) and the [release acceptance checklist](../../../docs/CCS_RELEASE_ACCEPTANCE_CHECKLIST.md) before release approval. Existing verification above remains historical evidence; this documentation update does not rerun or certify it. Report functionality, usability, security, accessibility, human acceptance, operational readiness, outstanding issues and owner approvals separately. Resolve critical/high release blockers before production approval.
