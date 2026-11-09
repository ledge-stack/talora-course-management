# Talora workflow and interface rebuild plan

**Status:** In progress. This is the delivery plan for the November 2026 source and public-screen audit. Product rules in `PRODUCT.md`, the Roll-Call identity in `DESIGN.md`, and the broader recovery plan in `docs/TALORA_RECOVERY_PLAN.md` remain authoritative.

## Outcome and sequence

Students should be able to verify an account, choose an offering, understand its enrollment decision, and join or request a group without restarting after a recoverable failure. Representatives should see and resolve the work for their assigned class and term. Administrators should manage institutional structure without sample data masquerading as records. Every protected view must enforce institution, offering, group, and role scope on the server.

Ship this in focused PRs, in order. Do not merge a dependent slice while its prerequisite fails. Keep the modular monolith, Postgres records, and the existing academic-history rules. Rebuild interaction contracts and navigation around tasks; a wholesale backend replacement would add migration risk without addressing the observed failures.

| Slice | Work | Acceptance and evidence | Tracking |
| --- | --- | --- | --- |
| 1. Trust and privacy | Scope both group-request screens to the authorized offering and actual decision maker; scope roster offering resolution; remove fabricated institution records and dead controls; distinguish failed dashboard reads from real zero counts. | Synthetic student, group leader, assigned representative, wrong-class representative, and institution admin cases cannot receive unrelated request details. A failed dashboard read has retry and no KPI values. Institution records come from storage or an honest unavailable state. | #57, #61 |
| 2. Verification and activation | Model pending phone, personal email, and school email independently. Make registration resumable after SMS/email delivery failure, with clear retry timing and support guidance. Keep student-provided identifiers separate from mailbox proof. Align Flutter and web messages. | E2E exercises success, expired code, delivery failure, resume, restricted personal-email account, and existing unverified-phone account. No private information unlocks prematurely. | #58, #62 |
| 3. Student participation | Make offering discovery show unit, class/cohort, term, and effective approval rule; present durable active/pending/denied/withdrawn states. Make open join, closed request, and own-group membership clear, with contact only in the authorized join context. | API, web, and mobile agree on saved state and retry behavior; no duplicate action on repeated submission; privacy tests cover cross-offering and cross-group reads. | #59, #61 |
| 4. Representative operations | Replace scattered roster and group actions with one scoped course workspace and prioritized queue. Add search by both identifiers, import preview/reconciliation, contextual request decisions, and accessible forms in place of browser prompts. | A representative can resolve a realistic synthetic queue without spreadsheet work; partial imports are reported and resumable; actions retain input on recoverable errors. | #57, #61 |
| 5. Institution planning | Separate academic setup, plan review, generation preview, and publish. Show the effect on future years and preserve existing offerings and history. | Generation is idempotent, preview matches commit, rollback/recovery is documented, and cohort history tests pass. | #60, #61 |
| 6. Shared navigation and visual system | Use role-based task groups, a persistent offering context, consistent web/mobile terms, AA contrast, keyboard focus, semantic current state, reduced motion, and complete loading/empty/error/success states. Retain Roll-Call typography, ruled surfaces, and restrained orange actions. | Student, representative, and admin journeys are checked at desktop/mobile sizes, both themes, keyboard-only, 200% zoom, long content, and slow/failing responses. | #61, #28 |

## Proposed information architecture

- **Student:** Home (next action and enrollment state), Coursework (assignments and materials), Groups, Timetable, Updates. Offering selection stays in a persistent header; account and verification status lives in Profile.
- **Representative:** Overview (decision queue), People (roster, enrollment and imports), Groups, Coursework, Communications (announcements and issues), Timetable. Every action displays its offering, class/cohort, and term.
- **Institution administrator:** Institution setup, Academic planning, People and roles, Identifier review, Policies. Admin views use institution-scoped data and confirm consequential changes with a preview.

Do not move links merely to reduce their number. First validate the grouping with realistic student, representative, and admin tasks, then implement shared labels and active-state semantics across web and Flutter.

## PR and release gates

For each slice: document affected roles and data; add or update the permission matrix; implement server scope before client display; update API contracts when responses change; add focused authorization and recovery tests; run affected type checks, lint, tests, build, and migration checks. Review the full diff, `git diff --check`, and generated files. Use the repository Impeccable workflow for every UI change; inspect representative widths, both themes, keyboard focus, and complete states when the app can run. Use only synthetic records in tests and captures.

Open a reviewable PR with the exact checks run and remaining limitations. Wait for every required GitHub check on its head commit to pass before treating that PR as complete. A failing or unavailable check is a blocker to that PR, not a success. Before first-institution rollout, run the cross-role E2E suite, migration/restore rehearsal, privacy review, and a small usability session on the full journey.

## Measures of improvement

Track verified registration completion and recovery after OTP failure; time from sign-in to an active offering and group; representative queue completion time; import correction rate; failed requests with successful retry; accessibility defects; and privacy/authorization regressions. Establish a baseline with synthetic or consented test sessions before claiming improvement.
