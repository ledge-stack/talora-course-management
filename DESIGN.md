# Talora interface design standard

This document records the current web design language and the rules for evolving it. The Impeccable skill in [`.agents/skills/impeccable/SKILL.md`](.agents/skills/impeccable/SKILL.md) is the primary authority for interface design and UX review. This file preserves Talora-specific visual evidence and product constraints for that work.

## Product and task mode

Talora is a class and course coordination tool, led day to day by class representatives. Students self-serve course enrollment and group participation. Institution administrators set the academic structure and delegated access. The web interface is an operational product: people need to scan records, understand scope, and finish administrative tasks confidently. It is not a lesson-delivery or lecturer-centered product.

## Existing visual language

The web app calls its identity “The Roll-Call Identity.” It uses a dark ink base with warm paper-like text, ruled separators, register tables, compact data labels, and group roll-call marks. The visual motif is recognizable and should be refined rather than replaced without a product-owner request.

Current tokens live in `apps/web/src/app/globals.css`:

- Surfaces: near-black ink, dark charcoal panels, and a warm off-white light theme.
- Primary action: signal orange. Success/complete: teal. Role/identity information: violet. Warning and danger use semantic amber and red.
- Type: Inter for body and controls, Fraunces for headings/display voice, JetBrains Mono for identifiers and measured data.
- Layout: a collapsible dashboard sidebar, responsive register tables/lists, restrained borders, and semantic color tokens.

Use those tokens and existing component patterns. Keep mono text for identifiers/data, not decorative prose. Keep status colors consistent and pair color with labels or icons that convey meaning without color.

## Product interaction rules

- Show the selected course unit, class/cohort, and term wherever a user acts on an offering.
- Explain whether enrollment is automatic or requires approval for that offering; make the saved result clear and durable.
- Keep student number and registration number distinct wherever both are displayed or exported.
- Make roster ownership and representative scope visible. Students do not get the full class roster.
- Present group leader contact in the context of considering a join/request. Keep other students' phone numbers private.
- Use plain academic language: course unit, offering, class/cohort, semester/term, group, roster, representative, and administrator. Lecturers are optional metadata and are not needed to complete the normal student/representative workflow.
- Never show example counts, sample institutions, or placeholder records as live data.

## Accessibility and finish

- Use semantic headings, labeled controls, accessible names for icon-only actions, visible keyboard focus, correct selected/current state, and announcements for asynchronous result changes.
- Meet WCAG AA text contrast for normal text and inspect both themes. The muted-text tokens were raised in November 2026: the tested combinations now range from 4.90:1 on the light sidebar to 8.45:1 on the dark sidebar. Continue checking component-specific color combinations separately.
- Support narrow screens, 200% zoom, long names/course titles, missing identifiers, empty results, loading, permission denial, server failure, and retry.
- Prefer clear inline success/error feedback and preserve user input after recoverable errors. Avoid browser prompts/alerts for core workflows where an in-product control can provide context and recovery.
- Use restrained motion, respect reduced-motion preferences, and keep the default state useful without animation.

## Change process

For every UI change, follow the applicable Impeccable command reference and project instructions in `AGENTS.md`. Treat a critique as a backlog of product problems, not as a directive to apply surface-level styling. Review the complete task path and role-specific states, then inspect desktop and mobile at real viewport sizes when a browser is available. Record unavailable checks instead of implying they passed.

## Known work, not approved redesign

The current audit calls out low muted-text contrast, inconsistent terminology and feedback, dead/sample institution administration controls, incomplete mobile flows, and unclear enrollment/verification states. Address these through the roadmap while retaining the Roll-Call visual identity and the product rules in `PRODUCT.md`.
