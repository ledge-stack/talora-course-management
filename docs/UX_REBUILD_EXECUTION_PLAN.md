# Talora workflow and interface rebuild plan

**Status:** Core web slices delivered (`#77`–`#83` and `#61`); final cross-role integration validation and release gates tracked in `#84` and `#55`. Product rules in `PRODUCT.md`, the Roll-Call identity in `DESIGN.md`, navigation standards in `docs/NAVIGATION_AND_UX_GUIDE.md`, and the broader recovery plan in `docs/TALORA_RECOVERY_PLAN.md` remain authoritative.

## Outcome and sequence

Students should be able to verify an account, choose an offering, understand its enrollment decision, and join or request a group without restarting after a recoverable failure. Representatives should see and resolve the work for their assigned class and term. Administrators should manage institutional structure without sample data masquerading as records. Every protected view must enforce institution, offering, group, and role scope on the server.

Ship this in focused PRs, in order. Do not merge a dependent slice while its prerequisite fails. Keep the modular monolith, Postgres records, and the existing academic-history rules. Rebuild interaction contracts and navigation around tasks; a wholesale backend replacement would add migration risk without addressing the observed failures.

| Slice | Work | Acceptance and evidence | Tracking |
| --- | --- | --- | --- |
| 1. Trust and privacy | Scope both group-request screens to the authorized offering and actual decision maker; scope roster offering resolution; remove fabricated institution records and dead controls; distinguish failed dashboard reads from real zero counts. | Synthetic student, group leader, assigned representative, wrong-class representative, and institution admin cases cannot receive unrelated request details. A failed dashboard read has retry and no KPI values. Institution records come from storage or an honest unavailable state. | #71 and PR #72 merged; broader #61 |
| 2. Verification and activation | Model pending phone, personal email, and school email independently. Make registration resumable after SMS/email delivery failure, with clear retry timing and support guidance. Keep student-provided identifiers separate from mailbox proof. Align Flutter and web messages. | E2E exercises success, expired code, delivery failure, resume, restricted personal-email account, and existing unverified-phone account. No private information unlocks prematurely. | #75/PR #76 and #85/PR #86 merged; #87 restored phone proof; remaining #77; parent #58 |
| 3. Student participation | Make offering discovery show unit, class/cohort, term, and effective approval rule; present durable active/pending/denied/withdrawn states. Make open join, closed request, and own-group membership clear, with contact only in the authorized join context. | API, web, and mobile agree on saved state and retry behavior; no duplicate action on repeated submission; privacy tests cover cross-offering and cross-group reads. | #89 discovery/state contract; remaining #78, #79; parent #61 |
| 4. Representative operations | Replace scattered roster and group actions with one scoped course workspace and prioritized queue. Add search by both identifiers, import preview/reconciliation, contextual request decisions, and accessible forms in place of browser prompts. | A representative can resolve a realistic synthetic queue without spreadsheet work; partial imports are reported and resumable; actions retain input on recoverable errors. | #99 enrollment review recovery; remaining #80, #81; parent #61 |
| 5. Institution planning | Separate academic setup, plan review, generation preview, and publish. Show the effect on future years and preserve existing offerings and history. | Generation is idempotent, preview matches commit, rollback/recovery is documented, and cohort history tests pass. | #82; parent #61 |
| 6. Shared navigation and visual system | Use role-based task groups, a persistent offering context, consistent web/mobile terms, AA contrast, keyboard focus, semantic current state, reduced motion, and complete loading/empty/error/success states. Retain Roll-Call typography, ruled surfaces, and restrained orange actions. | Student, representative, and admin journeys are checked at desktop/mobile sizes, both themes, keyboard-only, 200% zoom, long content, and slow/failing responses. | #83, #84; parent #61 |

### Detailed delivery order

1. **Close trust defects before expanding access.** Inventory every server-rendered prop and API response that contains another student's name, identifier, request reason, email, or phone. Document the caller, offering, institution, group, and decision-maker checks for each read. Query only the records that caller may receive. Add wrong-institution and wrong-class regressions. Then replace sample/admin rows and error-as-zero states. This is the scope of the first PR, not a claim that the whole privacy audit in #57 is complete.
2. **Define account states before changing forms.** Write one server-owned status contract for phone, personal email, school webmail, and student-provided identifiers. Decide how a pending registration resumes after app restart, how long a challenge lasts, when resend is offered, and how attempts are limited. Add migrations and recovery tests before replacing web and Flutter onboarding screens. Keep credentials and raw OTPs out of logs, URLs, and client persistence.
3. **Make the offering state durable.** Compute effective enrollment policy on the server from the institution default and offering override. Return the saved `ACTIVE`, `PENDING`, `DENIED`, or `WITHDRAWN` state after each operation. Make repeated submissions safe. Use one shared contract for web and Flutter and update OpenAPI with the actual response and error shapes.
4. **Build the representative queue on reliable primitives.** Aggregate authorized enrollment, group, and issue work for the selected offering. Let a representative open each item in context, decide it, and return to the queue with a confirmed result. Add roster search and export parity for both identifiers, then preview and reconcile imports before committing changes. Replace browser prompts one action at a time while preserving typed input on errors.
5. **Split academic planning by consequence.** Separate routine edits from creating a new year. Show a read-only generation preview with cohort, study year, term, and source-plan version; compare it with existing offerings; require an explicit publish action. Verify retry and concurrency behavior and preserve prior offerings and enrollment history.
6. **Reorganize navigation after the tasks work.** Prototype role menus with synthetic scenarios first. Keep the active offering and its term visible. Move secondary destinations under their task area, align mobile labels with the same task model, and keep a direct route to every currently supported operation. Instrument task completion and review the new organization before removing legacy links.

Each step is a separate PR or a small pair of backend/client PRs when a contract migration requires it. Backend authorization and state changes land before a dependent UI; no client-only hiding counts as a privacy fix. The accessibility token, focus, and motion work is independent of those dependencies and can land early.

**Current delivery:** All web workflow slices (`#77` activation/verification, `#78` enrollment policy/states, `#79` group discovery/privacy, `#80` prioritized representative queue/decisions, `#82` 4-step academic-year preview/publish, and `#83` role navigation/WCAG AA shell polish alongside `#61`) have landed on `master`, plus `#109`/`#111`/`#113` and multi-format course materials (`#61`). Detailed role navigation and verification boundaries are documented in `docs/NAVIGATION_AND_UX_GUIDE.md`; remaining rollout rehearsal and cross-role verification live in `#84` and `#63`.

## Interaction contracts

### Account activation

The interface should always show which proof is pending and which action advances it: phone verification, then email ownership, then offering selection. School webmail ownership and personal-email ownership remain distinct; neither verifies a student or registration number. A personal-email student can enroll under the existing policy but sees an explicit limited-access state for private class, group, and assignment data. A failed SMS or email delivery retains the valid work already submitted and offers a retry or support path. A resumed screen derives the next step from server state, not from a remembered client step number.

### Offering participation

At every action, show course unit, class/cohort, and term. Before enrolling, show whether acceptance is automatic or requires approval. After submission, show the server-confirmed state and next action. Groups distinguish open join, closed request, pending decision, current membership, and full/archived groups. Leader phone appears only when an enrolled student opens the relevant join/request context; broad group listings have no phone data.

### Operational screens

Every data view has five distinct outcomes: loading, successful empty, successful populated, permission denied, and failed read with retry. Zero counts require a successful read. Mutations have disabled/pending, confirmed success, conflict, and recoverable error states; forms preserve input on the latter. A scope banner displays the current institution and, where applicable, offering/class/term before any consequential action. Confirmation describes the consequence, especially withdrawal, removal, imports, and academic-year generation.

### Privacy matrix to validate

| Caller | Offering and group view | Request details | Full roster and identifiers | Institution setup |
| --- | --- | --- | --- | --- |
| Student with verified school webmail and active enrollment | Eligible offering and permitted group summary; own group's member details | Own requests only, plus decisions for a group they lead | No | No |
| Student without verified school webmail | Enrollment status and limited access explanation | No other student's details | No | No |
| Group leader | Same as enrolled student | Requests they may decide for their own active group | No full roster | No |
| Assigned class representative | Assigned class/offering in their institution | All requests in that authorized offering | Scoped roster with both identifiers | No |
| Institution administrator | Offerings in their institution | Requests in their institution's authorized offering | Scoped institutional roster | Their institution only |
| Wrong-class or wrong-institution caller | No foreign private data | No | No | No |

Use this matrix for rendered server props, API responses, exports, imports, and nested IDs. A current role name or an offering cookie alone never grants access.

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
