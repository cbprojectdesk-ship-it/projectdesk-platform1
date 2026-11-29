# Cross-platform separation review — 29 November 2026

Scope: determine whether Adverquay commercial language in the Quenvira repository is
documentation contamination, shared infrastructure terminology, incorrectly transferred
rules or an implementation defect.

## Finding

Three entries in the Quenvira release-candidate owner-decision list were Adverquay
commercial policy, not Quenvira policy:

- exact geographical areas, jurisdiction availability and a founding allocation;
- reservation timing, business uniqueness, Southport introductory-offer interaction and
  overflow allocations;
- referral reward application, reversal and accumulated rewards, plus badge licensing.

The same list was repeated in the 29 November handover. No server, client, schema,
migration or test code implements those rules for Quenvira. They were documentation
contamination in the decision register, not an application defect.

## Correction

The Quenvira decision list now records only Quenvira decisions: owner-inclusive seat
policy and legacy-policy transition, cancellation/grace/refunds and package changes,
invoice-email activation and retention, and legal/DPA/privacy/VAT approval. The
Adverquay rules are explicitly marked as not applicable and are not part of Quenvira’s
catalogue.

## Legitimate references retained

- Southport addresses and fictional customer records are CCS business details or demo
  fixtures, not advertising-area policy.
- “Staff allocation” and “seat allocation” refer to Quenvira named-user licensing.
- The five-band Solo/Team catalogue is Quenvira subscription pricing and is unrelated to
  Adverquay’s Featured/Founding 10 advertising offer.
- No Adverquay code, database, repository or deployment was modified by this review.

## Verification

Documentation-only change. Quenvira code and migrations are unchanged. The existing
platform, typecheck, lint, build, schema and browser checks remain the relevant
regression evidence for the code candidate.
