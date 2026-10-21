# Talora recovery and product delivery plan

**Status:** Proposed implementation order based on the October 2026 repository audit and product-owner decisions in [`PRODUCT.md`](../PRODUCT.md).

This plan is the product-level sequence for turning Talora's existing monorepo into a safe, coherent coordination tool. It does not treat old roadmap checkmarks as proof of current behavior. Link each phase to the GitHub issues below as those issues are created; existing broad issues remain linked for tracking.

## Product goal

Make Talora the dependable place where a class representative maintains the roster and identifiers, organizes course groups, and communicates class work, while students can select course offerings and manage group participation themselves. Institution administrators establish the academic structure and delegated access. The normal product does not depend on lecturers or lesson content.

## Delivery principles

1. Protect student data and make authorization correct before expanding access or importing real rosters.
2. Correct identity and tenant rules before adding more institution-facing workflows.
3. Make the academic model and enrollment lifecycle truthful in both APIs and UI.
4. Finish the representative and student paths around real tasks instead of isolated screens.
5. Require Impeccable review for every web/mobile UI change and use the skill's saved project context as a release-quality gate.
6. Ship in small phases with migrations, compatibility plans, useful fixtures, automated checks, and documented operational behavior.

## Phase 0 — Establish trustworthy engineering and security baselines

**Goal:** Remove known immediate risks and make changes reproducible before relying on Talora with student data.

- Resolve the critical/high production dependency advisories with supported versions; plan major upgrades explicitly and add an expiring exception process.
- Fix unsafe group-member removal and concurrency/count handling in a transaction.
- Enforce institution/class/offering scope consistently, including roster, group-member, export, import, and bulk operations.
- Close account-enumeration and unverified-email-change paths; separate phone, personal-email, and school-webmail verification state.
- Add privacy-safe audit events for role changes, roster import/export, group overrides, enrollment decisions, and account-identifier corrections.
- Replace unsafe destructive scripts with dry-run, explicit non-production targeting, and confirmation.

**Exit criteria:** high/critical dependency findings are resolved or time-bounded with an owner; sensitive routes have authorization regression coverage; migration upgrade tests pass; no credential or personal data is logged by the affected flows.

**Existing tracking:** GitHub issues [#17](https://github.com/ledge-stack/talora-course-management/issues/17), [#27](https://github.com/ledge-stack/talora-course-management/issues/27), and [#28](https://github.com/ledge-stack/talora-course-management/issues/28).

**Implementation issues:** [#56 dependency advisories](https://github.com/ledge-stack/talora-course-management/issues/56), [#57 scope/privacy and membership correctness](https://github.com/ledge-stack/talora-course-management/issues/57).

## Phase 1 — Make identity and institutional access match the real workflow

**Goal:** Let a student prove mailbox control without pretending that this verifies their student-provided identifiers.

- Keep student and registration numbers required; uniqueness is scoped to institution.
- Verify school webmail directly. Students without access can register and enroll using a personal email but remain unable to view private class, group, and assignment information until school email is verified.
- Keep phone verification separate and required for active student accounts. Provide a safe migration and completion path for existing records with no verified phone.
- Add a private institution-admin review queue for duplicate identifier claims and corrections, with actor/reason audit history and no disclosure between claimants.
- Ensure imports and lookups cannot reuse a matching identifier across institutions.
- Update both web and mobile registration/recovery paths, contracts, privacy copy, and user-facing recovery guidance.

**Exit criteria:** end-to-end registration covers verified school webmail and restricted personal-email access; duplicates resolve without account enumeration; both clients use the same field and verification semantics.

**Existing tracking:** GitHub issue [#5](https://github.com/ledge-stack/talora-course-management/issues/5).

**Implementation issue:** [#58 identity verification and duplicate resolution](https://github.com/ledge-stack/talora-course-management/issues/58).

## Phase 2 — Complete academic structure and enrollment policy

**Goal:** Give students valid offerings to choose and apply the product-owner's default acceptance rule consistently.

- Admins maintain a curriculum plan by course unit, program/class, study year, and semester. Representatives can suggest changes.
- Creating an academic year generates dated offerings for each continuing cohort's next study year and for the new intake. Generation is idempotent and records the curriculum-plan version.
- Plan edits affect future years only. Admins can change one current offering explicitly; reps can manage offerings only within their assigned class/term.
- Students search/filter offerings by course, class, and term and see the full context before choosing.
- Institution admins set the default enrollment mode (automatic acceptance); class representatives may override the policy per offering. The API persists `PENDING` or `ACTIVE` outcomes, blocks private data until approval where required, and exposes approve/deny state clearly.
- Students can withdraw; representatives/admins can remove incorrect enrollment with reason, confirmation, and audit trail. Preserve history and prevent duplicate/replayed requests.

**Exit criteria:** the offer catalog contains only eligible institution offerings; automatic default and override behavior agree across API, notifications, roster, web, and mobile; academic-year generation is safe to retry and tested on a copy of existing data.

**Existing tracking:** GitHub issues [#6](https://github.com/ledge-stack/talora-course-management/issues/6) and [#21](https://github.com/ledge-stack/talora-course-management/issues/21).

**Implementation issues:** [#59 enrollment lifecycle](https://github.com/ledge-stack/talora-course-management/issues/59) and [#60 curriculum plan and yearly generation](https://github.com/ledge-stack/talora-course-management/issues/60).

## Phase 3 — Make representative and student coordination workflows complete

**Goal:** Reduce manual roster, group, and communication work without exposing unnecessary student data.

- Give representatives a scoped roster workspace to search, correct, and export both student identifiers, review duplicates, import with row-level preview, and see reliable empty/loading/error states.
- Make group discovery and formation understandable: open group join is immediate; closed group join sends an in-app request to its leader; show leader contact only to an enrolled student considering that group; expose own-group members only to its members.
- Give group leaders and representatives clear request queues and reversible, audited membership actions. Keep capacity rules correct under concurrent changes.
- Ensure every visible action works, or explain why it is unavailable. Replace browser prompts and dead controls in core tasks with accessible in-product flows.
- Center the dashboard/navigation on representative tasks: roster, enrollment/request state, groups, announcements, assignments, timetable, and issue triage.
- Keep announcements, assignments, timetable, and issue workflows linked to the correct offering and class scope.

**Exit criteria:** representative and student journeys can complete without spreadsheets/chat for supported tasks; privacy tests prove cross-group and cross-offering isolation; no mock data is represented as live.

**Existing tracking:** GitHub issues [#7](https://github.com/ledge-stack/talora-course-management/issues/7), [#8](https://github.com/ledge-stack/talora-course-management/issues/8), [#9](https://github.com/ledge-stack/talora-course-management/issues/9), [#10](https://github.com/ledge-stack/talora-course-management/issues/10), [#12](https://github.com/ledge-stack/talora-course-management/issues/12), [#13](https://github.com/ledge-stack/talora-course-management/issues/13), [#14](https://github.com/ledge-stack/talora-course-management/issues/14), [#15](https://github.com/ledge-stack/talora-course-management/issues/15), and [#17](https://github.com/ledge-stack/talora-course-management/issues/17).

## Phase 4 — Make web and mobile coherent, accessible, and testable

**Goal:** Deliver the same secure product rules on each supported client and catch regressions before release.

- Use Impeccable as the required design/review method and `DESIGN.md` as the repository's Talora visual record. Keep the hook enabled.
- Resolve the critique's P1/P2 findings, including enrollment result clarity, group-contact privacy, identifier visibility, misleading institution-admin mock data, and dashboard load failures.
- Meet WCAG AA contrast and keyboard/assistive-technology expectations; review both themes and responsive breakpoints with representative data.
- Align mobile authentication with the server contract, use environment-specific HTTPS API URLs and secure token storage, fix registration fields/platform setup, and replace placeholder/no-op screens with functioning flows.
- Complete OpenAPI coverage and generated/client contract checks.
- Extend CI for web/mobile checks, migration upgrade, API authorization/privacy regressions, production dependency scanning, secret scanning, and E2E journeys. Keep all test data synthetic.

**Exit criteria:** desktop and mobile journeys work for student, assigned representative, institution admin, and restricted personal-email roles; accessibility and security checks run in CI; release build and migration upgrade pass.

**Existing tracking:** GitHub issues [#15–#17](https://github.com/ledge-stack/talora-course-management/issues/15), [#27](https://github.com/ledge-stack/talora-course-management/issues/27), and [#28](https://github.com/ledge-stack/talora-course-management/issues/28).

**Implementation issues:** [#61 Impeccable-led UX and accessibility](https://github.com/ledge-stack/talora-course-management/issues/61), [#62 Flutter parity and security](https://github.com/ledge-stack/talora-course-management/issues/62).

## Phase 5 — Operational readiness and first-institution rollout

**Goal:** Support a small, controlled rollout and learn from actual class-representative work.

- Define data retention/deletion, consent versions, subprocessors, privacy request handling, incident response, backup/restore, and rollback owners.
- Run migration rehearsals against sanitized snapshots; verify backups can be restored and seeded institutions can be reset safely.
- Use one institution first. Validate role delegation, contact visibility, term boundaries, imports, exports, delivery failures, and support workflows with synthetic accounts, then obtain institution authorization before live records are loaded.
- Capture task completion and reliability metrics without logging student identifiers or personal content.
- Review friction with representatives and students, then prioritize changes from observed task evidence.

**Exit criteria:** named operational owner, rehearsed restore/rollback, published privacy/support information, institution-scoped permissions verified, and no unresolved release-blocking security defects.

**Implementation issue:** [#63 privacy operations and first-institution readiness](https://github.com/ledge-stack/talora-course-management/issues/63).

## Working agreements

- Treat `PRODUCT.md` as current intended product behavior; update it only after the product owner changes a decision.
- Treat `docs/AUDIT_2026-10-19.md` and the critique snapshot as dated findings. Verify findings against current code before implementation and record closure evidence.
- Use GitHub issues as implementation records. Every issue should state evidence, user impact, scope, dependencies, security/privacy implications, acceptance criteria, and validation expected.
- No release phase is complete because its screens exist; it is complete when role-scoped tasks work through the API and UI with regression checks.
