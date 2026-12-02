# Mandatory CCS development guidance

Read and apply [CCS Design, Development and UX Protocol v1.0](docs/CCS_DESIGN_DEVELOPMENT_UX_PROTOCOL.md) for every development task and future release.

- Use [the CCS release acceptance supplement](docs/CCS_RELEASE_ACCEPTANCE_CHECKLIST.md) alongside existing product-specific checklists.
- Prioritise existing acceptance findings and registers; avoid repeated full reviews or wholesale redesign without evidence.
- Preserve product-specific security, privacy, legal, financial and operational requirements, approved commercial decisions, repository protections and history.
- Development and independent verification must report evidence and limitations separately. Automated browser tests are not physical-device or human acceptance.
- Do not present unavailable controls as working; preserve reviewed translation requirements and clearly explain fallback.
- No merge, deployment, production secret/DNS/schedule changes, migrations, live billing, charges or outbound email without existing specific authorisation.
- For new CCS repositories or client projects, carry forward the protocol, this guidance and the release checklist at project creation. Shared standards do not authorise sharing credentials, customer data or commercial policy between products.

- Reconcile launch changes against [the 30 November owner approval register](docs/OWNER_APPROVALS_2026-11-30.md). Explicit supersessions replace earlier ID/biometric collection, launch-category and notification-retention proposals; approvals are not implementation or legal certification. Preserve product-specific applicability and every production restriction.
