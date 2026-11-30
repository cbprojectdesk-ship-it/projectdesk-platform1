# CCS release acceptance — mandatory supplement

Apply [the owner-approved CCS protocol](CCS_DESIGN_DEVELOPMENT_UX_PROTOCOL.md) alongside existing product release checklists, security/privacy/legal/financial gates and approval requirements. This checklist is not evidence of completion.

Record exact repository commit, artifact, deployed version (if applicable), environment, date, tester and evidence references. Distinguish candidate, hosted, simulated and physical-device results.

| Assessment | Status (verified / outstanding / not applicable with reason) | Evidence and limitations |
| --- | --- | --- |
| Functionality | Outstanding | Buttons, links, back navigation, forms, submissions, durable outcomes, search/filter, maps, languages, accounts and messages |
| Usability | Outstanding | First-time and nontechnical journeys; visible navigation; understandable next action and outcome; no misleading availability |
| Security | Outstanding | Existing product security requirements and independent verification |
| Accessibility | Outstanding | Keyboard/focus, labels, errors, contrast, enlargement, assistive technology and applicable product checks |
| Human acceptance | Outstanding | Named human review and actual desktop/mobile/tablet evidence as relevant; simulations labelled separately |
| Operational readiness | Outstanding | Provider evidence, monitoring, backup/recovery, retries, rollback and responders as applicable |
| Outstanding issues | Outstanding | Existing development register; severity, reproducible evidence, owner, remediation and retest |
| Owner approval | Outstanding | Exact scope and approval evidence; no implied deployment or activation approval |

- [ ] Identify intended audiences, page purpose, costs where applicable, next actions and outcomes.
- [ ] Check distinct product branding, hierarchy, typography, spacing, assets/licences and performance on slower connections.
- [ ] Check every exposed control has a legitimate, functioning purpose; unavailable features are clearly identified.
- [ ] Complete appropriate automated, independent browser, visual, desktop, mobile, tablet, accessibility and practical journey checks.
- [ ] Record human usability review separately from automated browser coverage; do not substitute test counts for acceptance.
- [ ] Assess external suggestions for relevance and evidence; preserve proprietary rights.
- [ ] Reuse existing findings and completed evidence; rerun only for changes, failures or a specific unresolved concern.
- [ ] Classify findings critical/high/medium/low. Resolve critical/high release blockers before production approval. Explain any scheduled lower-priority work.
- [ ] Preserve product-specific policies and credential/data separation. The shared protocol does not import one product's commercial rules into another.
- [ ] Obtain existing required approvals before merge, deployment, production configuration, migrations, schedules, outbound email or billing changes.

When a product has no graphical interface, test its real interface (for example CLI inputs, errors and output); record why browser/device checks are not applicable rather than inventing a UI.
