# Talora page mockups and workflow atlas

**Status:** design proposal for review; no product UI has been changed.

**Scope:** 24 page concepts based on the current web routes. Each screen below is a structural mockup: it describes the hierarchy, key controls, and states to design before implementation. Any example names or counts used in a visual prototype must be labeled synthetic. The implementation must use live, scoped data and must never present placeholders as real institutional records.

**Visual prototype:** [Open the clickable 24-screen page atlas](mockups/index.html). Use its page selector to move between route mockups and its role control to preview role-specific dashboard priorities. It is a static concept with synthetic examples; its controls do not change production data.

## Design direction

Keep Talora's existing **Roll-Call Identity** from [DESIGN.md](../DESIGN.md): ink and warm-paper surfaces, ruled separators, orange for primary actions, teal for completion, violet for role/context, Inter for controls and body, Fraunces for headings, and JetBrains Mono for identifiers. Keep the UI calm and operational. A class representative should be able to scan a queue or roster quickly; a student should understand what they can do next without learning the whole system.

The shared dashboard shell should make its scope obvious on every page:

```text
┌ Talora ───────────────┬ Institution / class / term ─ Course offering ▾ ─ Search ─ Alerts ─ Account ┐
│ Home                  │                                                                          │
│ COURSES               │ Page title + one sentence about this task          Primary action         │
│  Find courses         │                                                                          │
│  Timetable            │ Scope / status strip (when relevant)                                        │
│  Announcements        │ Main work area (table, queue, calendar, or form)                             │
│  Materials            │                                                                          │
│  Assignments          │ Context rail only when it helps complete this task                          │
│  Groups               │                                                                          │
│ CLASS TOOLS           │                                                                          │
│  Roster [rep/admin]   │                                                                          │
│  Requests [rep/lead]  │                                                                          │
│ ACCOUNT / ADMIN       │                                                                          │
└ Profile · theme · log out                                                                        ┘
```

On desktop, keep the sidebar expanded with labels by default so destinations are discoverable. On small screens, use a labeled menu and a compact bottom navigation for the five most common student destinations; never make icon-only navigation the only way to identify a page. Keep the selected course offering visible in the header and preserve it while moving between pages. Show the class, unit, and term together anywhere a user makes an offering-specific change.

### Role-aware workflow

```mermaid
flowchart LR
  A[Institution admin: academic year + curriculum plan] --> B[Generate cohort offerings]
  B --> C[Assign class reps]
  C --> D[Rep: maintain class roster and IDs]
  D --> E[Student: find and choose each offering]
  E --> F{Offering approval rule}
  F -->|Default: automatic| G[Enrollment confirmed]
  F -->|Rep override: approval| H[Rep reviews enrollment request]
  H --> G
  G --> I[Student: form or request to join a group]
  I --> J[Group leader reviews request]
  J --> K[Student follows announcements, schedule, and assignments]
```

The home page is a role-specific action list, not a generic analytics dashboard. Students get enrollment and group next steps, due work, and notices. Representatives get unhandled requests, roster gaps, group membership work, and course updates. Institution admins get academic-year setup, curriculum generation status, duplicate-ID review, and representative assignments. Show counts only when returned by the server; otherwise show a loading, error, or no-data state.

### Rules that apply to every mockup

- Require the student's name, student number, registration number, and phone number during registration/profile completion. Clearly state that the IDs are student-provided roster data; webmail verification confirms mailbox access only. Phone verification and school-webmail verification are separate steps.
- A student using personal email may enroll, but cannot open private class, group, or assignment data until school webmail is verified. Explain the gate at the point of use and give the verification action there.
- Enrollment is automatic by default. If approval is enabled, show that before the student confirms and show the resulting pending/accepted status afterward. Students may withdraw; reps/admins may remove incorrect enrollment.
- Students see only their own group's members. Only assigned representatives and institution admins see the full roster. Other students' phone numbers are never shown. A verified group leader phone may appear only inside the join/request flow for an enrolled student in that offering.
- Group numbers are assigned atomically in sequence within each course offering when a group is saved; do not derive the next number from the number of active groups. Numbers are permanent and never reused after removal; gaps are fine. Removing a group archives it and preserves membership, request, and assignment history. Representatives may add an optional descriptive name without changing the generated group number.
- Keep all actions scoped to the current institution, class, term, offering, and role. Reconfirm the target before destructive changes and preserve entered data on recoverable errors.
- Every data view needs loading, empty, filtered-empty, permission-limited, error/retry, and success states. Use labels and icons as well as color, visible keyboard focus, semantic headings, and responsive layouts.

## Page mockups

### Account access

| Route | Mockup layout and workflow |
|---|---|
| `/login` | **Centered sign-in panel** with Talora wordmark, “Sign in to your class workspace,” school/personal email, password with reveal control, primary **Sign in**, and links to reset password and create account. Keep an explicit “Use your school email when available” hint. Show inline invalid-credentials and rate-limit feedback without revealing whether an account exists. |
| `/register` | **Progressive 2-step form**: step 1 collects name, school/personal email, phone, and password; step 2 collects the required student and registration numbers with a short explanation that they support roster display/export only. Then continue to `/verify` for separate phone and email verification. Keep values on back/forward, show the current step and total, and never suggest email confirms either ID. |
| `/verify` | **Verification checkpoint** with email and phone as separate rows, each with destination masked, status, resend timer, and one-time-code input. Let users complete either sequence without implying one verifies the other. If personal email was used, explain what remains unavailable until school webmail is verified. Provide edit-address and retry paths. |
| `/forgot-password` | **Single-purpose recovery form** with the same email used to sign in, a privacy-neutral “If an account matches, we'll send instructions” result, and a clear return to sign-in. Avoid asking for student numbers as account lookup secrets. |
| `/reset-password` | **Focused reset form** reached from a valid, single-use link/code: new password, confirmation, visibility controls, password requirements, expiry/retry state, and success state with **Sign in**. Never expose whether unrelated accounts exist. |
| `/terms` | **Readable document page** with a narrow text column, contents links, last-updated date, clear sections for privacy, student IDs, phone/email verification, group contact visibility, retention, and support. Keep a persistent “Back to registration” link. Do not invent legal claims; this content needs institutional/legal approval. |

### Student and course coordination

| Route | Mockup layout and workflow |
|---|---|
| `/` | **Today / next actions**. Top: greeting, selected course context, and one status summary. Main column: “Continue setup” or “Choose courses,” next deadlines, pending group request, and recent announcements. Secondary rail: **My group** and notifications. Rep view replaces student tasks with enrollment/group request queues, roster maintenance shortcuts, and incomplete group warnings. Admin view prioritizes academic setup and duplicate-identifier review. No empty metric cards. |
| `/enroll` | **Course finder** with search and three visible filters: course unit, class/cohort, semester/term. Results show code + title, class, term, schedule summary if available, and enrollment state. Each row has one action: **Enroll** or **Request enrollment**. Explain the offering's approval rule before commit. Confirmation state shows course/class/term and accepted/pending status; allow withdrawal with an undo window or confirmation. Personal-email restriction appears as a contextual banner before entering private course data. |
| `/timetable` | **Weekly schedule** scoped to the selected offering, with week navigation and a list alternative for narrow screens. Events show day, time, location, and course; reps/admins can add or edit scoped schedule entries. Empty state says no schedule has been added and offers the authorized add action. Avoid lecturer-dependent copy; this is course coordination, not lesson delivery. |
| `/announcements` | **Course notice feed** in reverse chronological order, with pinned/current indicators and a compact date rail. Rep/admin create or edit controls sit beside the heading. Each item shows title, author role, date, and full message; unread state is visible. Students can mark read. Empty state explains where course updates will appear. |
| `/materials` | **Course resource library** grouped by recent, pinned, and older resources; show title, resource type, uploader, upload date, and safe open/download action. Manage controls appear only for authorized reps/admins. No selected course state links to course finder. For missing or expired files, explain the failure and offer retry without implying a successful download. |
| `/assignments` | **Deadline list** with tabs for upcoming, submitted, and past; each item shows course context, due date/time, submission state, and a direct next action. Rep/admin gets **Create assignment**. Students get **Open assignment** or **Continue submission**. Use text labels for late/pending states; explain timezone and group-vs-individual submission rule. |
| `/assignments/[id]` | **Assignment detail**: title, course/class/term, due date, instructions, attachments, submission requirements, and a dominant action reflecting the user's state. Students see their group's submission state only after school-webmail verification. Reps/admins see a separate class progress view with aggregate counts, not another student's private contact data. Not-found and access-denied states use the same neutral wording. |
| `/notifications` | **Actionable inbox** with unread filter, categories, date, and source course. Each row has a concise event and deep link to the relevant request, group, assignment, or announcement. Provide **Mark all read** with clear feedback; keep preference controls separate from the inbox. Empty and load-failed states offer useful next actions. |
| `/profile` | **Account settings** divided into personal details, student identifiers, contact verification, email addresses, password/security, and appearance. Show separate verified/unverified badges for phone, personal email, and school webmail. Let users correct their own identifiers; duplicate claims become “Needs institution review” without disclosing another account. Explain who can see each field and provide session sign-out. |
| `/issues` | **Course issue tracker** with open/resolved filters, category, status, creation date, and clear assignee/next step. **Report an issue** opens an inline form with category, title, details, and optional attachment. Restrict the feed to authorized offering participants; avoid exposing reporter contact details. Confirmation returns the created issue ID/status and a safe follow-up path. |

### Group workflows

| Route | Mockup layout and workflow |
|---|---|
| `/groups` | **Group finder and management board**. Header confirms offering and group size rules. Students see group cards with name, leader, open seats, and request/join state; their own group is marked **Your group**. Show the leader's verified phone only in a selected group's join/request panel, after confirming the student is enrolled in that offering. Reps/admins see an offering-scoped **Create group** form with the next name prefilled (for example, **Group 4**) and an optional descriptive display name; show that the number is assigned on save and never reused. Their board also includes unassigned students and edit/assign/archive controls. Archiving removes a group from active views while retaining membership, request, and assignment history. Never show the complete member roster or classmates' phones to students. |
| `/groups/mine` | **My group workspace** with group name, leader badge, member names, membership status, assignments/to-dos, and group request status. Hide other members' phone numbers. The leader sees approve/decline and member management actions; the student sees **Leave group** where product rules permit. If no group, show a direct **Find a group** action and explain any pending request. |
| `/groups/requests` | **Request queue** for group leaders and assigned reps: pending first, then recent decisions. Each row shows requester name, group, request date, and a short, user-provided note. Leader actions are **Approve** / **Decline** with a reason option; reps can intervene within their scope. Before acceptance, show capacity and conflict status. Student view of their own request shows pending/accepted/declined, the next step, and cancel where allowed. |

### Roster and imports

| Route | Mockup layout and workflow |
|---|---|
| `/roster` | **Class register** with a persistent class/offering scope strip; search by name/student number/registration number; filters for group, unassigned, retaker, and ID conflict; compact result count; export and import actions. Desktop table separates student number and registration number; mobile turns each row into a labeled record card. Rep/admin-only. Phone/email are not columns in the default roster; show them only from an authorized, task-specific detail panel. Highlight conflicting identifiers as a review task, never show another account's details. |
| `/roster/import` | **Safe, staged import wizard**: (1) choose class roster vs course enrollment and target scope; (2) select file and map required columns; (3) review row-level validation and duplicate-ID conflicts; (4) preview exact adds/updates/skips/errors; (5) explicitly apply and show result. Keep raw spreadsheet contents private, do not put them in logs, and offer a downloadable error report with sensitive fields masked. Never claim an import is complete when rows failed. |
| `/imports` | **Import activity list** with status, target class/offering, started time, creator, processed/failed counts, and a scoped details/retry action. Distinguish queued, processing, completed-with-errors, failed, and complete. A retry explains whether it is safe/idempotent. Students cannot browse these jobs. No uploaded file contents are displayed in the activity row. |

### Institution administration

| Route | Mockup layout and workflow |
|---|---|
| `/admin/institutions` | **Institution setup overview** with the current institution's profile, academic years, programs/classes, curriculum plans, and enrollment approval default as clear setup sections. Since Talora starts with one institution, avoid fabricated multi-school dashboards. Admin can add/edit academic years and trigger automatic generation status; show generated offerings by cohort/year/semester and a reviewable error report. Plan edits are marked **Applies to future academic years**; editing a current offering is a separate action. |
| `/admin/academic-planning` | **Academic setup sequence**: define program duration and new-intake status; add institution-owned course units; save an immutable curriculum version with course, study year, semester, and group-size defaults; create an academic year with term dates; inspect the affected continuing cohorts and intake preview; then commit generation. Keep the commit beside the preview, reject a year with missing curriculum placements, and show retryable generation history. |
| `/curriculum-suggestions` | **Representative proposal and administrator review**. Reps can suggest add/remove/move changes for their assigned class and see the current placement before proposing. Admins get a pending-first review queue with class/program context, rationale, decision note, and an explicit future-effective result. Accepted suggestions create a new version; prior offerings stay unchanged. |
| `/admin/users` | **People and roles directory** with search, role/class filters, active state, and a dedicated **Identifier review** queue for duplicate student/registration numbers. A role editor shows exact institution/class scope and who assigned it. Confirm privilege changes and account deactivation; preserve a clear audit history. Do not reveal the other person's account/email/phone when resolving a duplicate claim. |

## High-value workflows to prototype first

1. **Student setup → enroll:** registration, separate phone/webmail verification, course search, automatic or approval-based enrollment, and the resulting access boundary.
2. **Student → group:** find a group, view leader contact only in the authorized request context, submit request, receive decision, and reach “My group.”
3. **Representative roster maintenance:** search/filter, correct IDs, resolve duplicate claim through institution admin, import with preview, and export the scoped roster.
4. **Representative course setup:** create an offering only within assigned class/term, set the enrollment override, create groups, and handle requests.
5. **Institution academic-year setup:** edit future curriculum plan, create a new academic year, review generated cohorts/offerings, and assign multiple class representatives.

## Impeccable review notes for this proposal

This review is against a rendered static prototype and its written page concepts, not a live application. The proposal is product-specific because it treats the roster, enrollment status, cohort progression, and group approval as the main work. It reduces recall by keeping course/class/term in context and reduces representative workload through explicit queues and imports with a preview. Prototype controls are for review only; apart from page/role/theme/verification preview and registration-step navigation, they do not save or submit records. Impeccable Assessment A scored the initial screens at 21/40 and identified missing workflow outcomes and a mobile navigation overlap. Those issues drove a second pass: the mobile shell now gives the page its own scroll area, the verification preview is available on mobile, and the required ID step is visibly reviewable. The score is an assessment of the static concept's completeness, not a product quality rating.

The prior Impeccable review of Talora's existing web routes identified hidden group-leader phone numbers outside the request flow, unclear enrollment outcomes, a roster that conflated identifiers, hard-coded institution rows, dashboard failures that could look like zero counts, and a registration form that asks for too much at once. These mockups address those findings with contextual leader contact, explicit accepted/pending states, separate identifier columns, institution setup states without sample records, loading/error distinction, and a progressive registration flow.

| Heuristic | Initial score / 4 | Design response |
|---|---:|---|
| Visibility of system status | 2 | States are named in the proposal, but visible submit feedback, progress, and recovery outcomes still need more screen concepts. |
| Match with real-world language | 3 | Uses course unit, class/cohort, term, roster, and representative; identifier purpose and visibility need to appear at collection time. |
| User control and freedom | 2 | The page concepts include withdraw, cancel, retry, and confirmation, but the static prototype actions have no real outcome. |
| Consistency and standards | 3 | The visual system is cohesive, though the preview shell shows all 24 concepts and every role's controls together. |
| Error prevention | 2 | Import preview and approval rules are described; validation and the complete identifier step need visual states. |
| Recognition over recall | 3 | Search/filter, offering context, and next actions help; the all-pages preview is not a proposed role-specific shell. |
| Flexibility and efficiency | 1 | The atlas specifies useful shortcuts, but the current screens do not demonstrate efficient completed workflows. |
| Aesthetic and minimalist design | 2 | Roll-Call identity is consistent, while preview controls and repeated notices compete with page tasks. |
| Error recovery | 1 | Recovery paths are described but not visually demonstrated in the captured screens. |
| Help and documentation | 2 | Inline definitions and status explanations are included; the first prototype should validate whether these are enough. |
| **Total** | **21 / 40** | **Acceptable as a structural proposal; key workflow states need further mockups.** |

### Priority refinements before implementation

- **P1 — Keep mobile actions clear of page content.** The initial fixed mobile navigation overlapped group rows. The revised mobile shell reserves a bottom navigation area and scrolls page content above it; verify this at multiple scroll positions during implementation.
- **P1 — Explain identifiers before collection.** The registration concept now previews a second step with required student and registration numbers, their roster/export purpose, and who can see them.
- **P1 — Make role and scope boundaries visible.** A rep who manages several classes needs the current class/term and assigned scope visible before creating or changing records.
- **P1 — Make verification a progressive, understandable gate.** Keep course discovery/enrollment accessible where allowed; explain exactly which private data requires school email verification and why.
- **P1 — Treat imports as a transaction.** Review invalid and duplicate rows before commit, distinguish partial success, and make retries safe.
- **P2 — Separate preview controls from the proposed product shell.** The prototype has review-only page/role/theme controls. Product navigation should show only destinations and actions available to the signed-in role.
- **P2 — Protect contact details in group discovery.** Reveal only the enrolled student's target group leader contact in the request context; keep all other member phone numbers out of the UI and API response.
- **P2 — Keep group numbers stable.** Allocate each number once within its offering; archive removed groups and never fill a gap with a new group. This prevents old requests and assignment records from appearing to refer to a different group.
- **P2 — Remove empty dashboard metrics.** A zero caused by missing data, failed fetch, and a real zero must have distinct interface states.

### Impeccable detector and visual verification

Assessment B ran `.agents/skills/impeccable/scripts/impeccable detect --json docs/mockups/index.html`. It reported one genuine issue: the prototype-only marker used 10px text, so it has been raised to 11px. Two font-family warnings are intentional and follow [DESIGN.md](../DESIGN.md): Inter is the body/control face and Fraunces is the display face.

The static prototype was opened in Chromium at 390×844. The updated mobile shell measures 390px wide with no horizontal overflow; the mobile page scroll area ends above the navigation area. The registration step control opens the required ID fields, and the browser reported no JavaScript errors in this pass. Screenshots live in [`.impeccable/review`](../.impeccable/review/). The prototype still does not submit forms or model server outcomes, so accepted/pending results, error/retry, access-denied, and import failure states need dedicated mockup states in a later prototype pass. No backend or live product behavior was exercised.

### Questions to validate in the prototype

- Can a first-time student tell whether enrollment is immediate or waiting for approval before they commit?
- Can a representative finish a common roster correction without opening several unrelated pages?
- Can an admin understand exactly which future cohorts will be generated before creating the academic year?
- Can each role complete its primary task at 390px width without horizontal scrolling or hidden critical actions?

## Implementation handoff

Use this atlas as a workflow and layout baseline, then build the five high-value flows above before filling secondary page content. Keep route names and API contracts as implementation evidence; this proposal does not claim every described behavior is already implemented. During implementation, use Impeccable's `shape` / `critique` / `polish` guidance for the specific surface, and use the `frontend-design` skill's accessible layout and responsive patterns without importing its unrelated starter theme.
