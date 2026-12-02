# CCS Creative Technologies — Mandatory Design, Development and User Experience Protocol

Version: 1.0  
Effective: 30 November 2026  
Status: Owner approved

## Guiding principle

**AI-assisted. Human-directed. Independently tested.**

Technology should be built around people, not the other way around.

## 1. Scope

This protocol applies to all current and future CCS development, including:

- Adverquay.
- Quenvira.
- The financial research and portfolio platform.
- CCS Creative Technologies websites.
- CCS Publishing digital products.
- Future client websites and software.
- Future applications and SaaS products.

All development agents must incorporate these requirements into their working practices.

## 2. Functional integrity

Every interactive element must have a legitimate purpose and function correctly.

Verify:

- Buttons and calls to action.
- Internal and external links.
- Navigation and back buttons.
- Forms and submissions.
- Search and filtering.
- Language selection and translation.
- Maps and zoom controls.
- Account functionality.
- Error and confirmation messages.

Do not present non-functional controls as working features.

Clearly identify unavailable functionality.

## 3. Human-centred design

Design from the perspective of the intended user.

Consider:

- First-time visitors.
- Users with limited technical knowledge.
- Older users.
- Users with disabilities.
- International audiences.
- Mobile and tablet users.
- Users operating with slower internet connections.

Important navigation and controls must be immediately recognisable.

Users should not need instructions to locate ordinary website functionality.

## 4. Visual identity and professionalism

Avoid generic, repetitive AI-generated layouts.

Every product must establish its own appropriate visual identity through:

- Consistent branding.
- Appropriate typography.
- Purposeful imagery.
- Clear visual hierarchy.
- Balanced spacing.
- Accessible colour contrast.
- Professional presentation.
- Consistent interactive elements.

Do not add imagery purely for decoration where it compromises clarity, performance or accessibility.

Use appropriately licensed imagery and assets.

## 5. Customer psychology and conversion

Understand the intended purpose of every page.

Ensure users can easily understand:

- What the product does.
- Who it is designed for.
- What benefits it provides.
- What it costs, where applicable.
- What action they should take next.
- What happens after taking that action.

Avoid misleading claims, hidden charges, manipulative interfaces and unnecessary complexity.

Commercial conversion must never take priority over customer trust, transparency or accessibility.

## 6. Human and automated testing

Automated engineering tests are necessary but insufficient.

Every release candidate must undergo appropriate:

- Automated functional testing.
- Independent browser testing.
- Visual inspection.
- Desktop testing.
- Mobile testing.
- Tablet testing where relevant.
- Accessibility testing.
- Practical user journey testing.
- Human usability review.

Automated tests establish technical behaviour. Human testing establishes whether that behaviour is understandable and intuitive.

Never describe simulated browser testing as physical-device or human acceptance.

## 7. Independent verification

Where practical, development and final verification should be performed independently.

Work Chat and OpenHands should challenge assumptions and identify weaknesses rather than merely confirm each other's work.

Successful test counts must not conceal unresolved usability, security or operational problems.

Do not introduce repetitive review cycles that produce no meaningful improvements.

## 8. Industry intelligence and continuous learning

Use relevant public industry discussions, customer feedback, competitor reviews and professional observations to identify improvement opportunities.

Where a credible weakness is identified:

1. Assess its relevance to CCS products.
2. Determine whether the same weakness exists within our platforms.
3. Record supporting evidence.
4. Propose an appropriate improvement.
5. Implement within existing authorisation.
6. Independently verify the outcome.
7. Update development standards where appropriate.

Do not blindly implement every external suggestion.

Do not copy proprietary competitor designs, content or intellectual property.

## 9. Release accountability

Every release assessment must distinguish between:

- Functionality verified.
- Usability verified.
- Security verified.
- Accessibility verified.
- Human acceptance completed.
- Operational readiness verified.
- Outstanding issues.
- Owner approval requirements.

Classify outstanding findings as critical, high, medium or low priority.

Critical and high-priority release-blocking issues must be resolved before production approval.

Lower-priority improvements may be scheduled where they do not compromise safety, functionality or customer trust.

## 10. Repository integration

Create the permanent protocol document:

`docs/CCS_DESIGN_DEVELOPMENT_UX_PROTOCOL.md`

Incorporate references into relevant repository development instructions, contributor guidance and release acceptance checklists.

Apply this protocol to the existing authorised development branches.

Preserve existing repository protections and development history.

Do not merge, deploy or modify production environments without existing owner authorisation.

## 11. Immediate implementation

Review current development against this protocol.

Prioritise previously identified issues and existing acceptance findings.

Do not restart completed engineering reviews unnecessarily.

Do not undertake wholesale redesigns without evidence of a genuine requirement.

Record any additional findings within the existing development register.

Continue all currently authorised development and launch preparation.

This protocol supplements existing security, privacy, legal, financial and operational requirements. It does not override them.

## 12. Implementation confirmation

Provide a concise report confirming:

- Repositories where the protocol has been incorporated.
- Exact commit hashes.
- Development instructions updated.
- Release checklists updated.
- Newly identified deficiencies.
- Corrections completed.
- Remaining blockers.

Where repository access is unavailable, report the limitation and preserve the protocol for subsequent integration.

This is a permanent CCS development standard, not a one-off project instruction.

**EXECUTE AND INCORPORATE INTO ALL FUTURE DEVELOPMENT.**
