# Academic Planning & Partial-Failure Recovery Runbook

Talora separates institution setup, recurring curriculum plan versioning, dry-run previewing, and academic-year publishing so historical academic records and current offerings are never silently rewritten.

## 1. Workflow Separation & Role Boundaries

- **Step 1 — Institution setup** (`/admin/academic-planning`, `PLATFORM_ADMIN` only):
  - Defines academic programs and institution-scoped course units.
  - Shortening or lengthening a program's intake duration applies to future intakes only; active cohorts retain the `durationYears` recorded at intake.
- **Step 2 — Recurring curriculum plans** (`/admin/academic-planning`, `PLATFORM_ADMIN` only):
  - Saving creates a new immutable `CurriculumPlanVersion` effective for future academic years (`effectiveFromYear = latestAcademicYear.startYear + 1`).
  - Existing cohorts, current offerings, and historical offerings keep the `sourcePlanVersionId` they were generated from.
  - Assigned `CLASS_REPRESENTATIVE` users cannot publish academic years or edit institution plans directly; `/admin/academic-planning` directs them to `/curriculum-suggestions` to submit cohort-scoped `ADD`, `REMOVE`, or `MOVE` proposals for administrator review.
- **Step 3 — Preview academic year** (`GET /api/v1/admin/academic-years?previewYear=...&semester=...`):
  - Computes active cohorts (plus new intake if enabled), cohort study year, selected plan version, semester mappings, proposed offerings (`CREATE`, `ALREADY_EXISTS`, or `CONFLICT`), missing-semester warnings, and duplicate/cross-tenant conflicts without mutating the database.
  - Any edit to year or term inputs invalidates the preview snapshot before publishing.
- **Step 4 — Publish & generation history** (`POST /api/v1/admin/academic-years` and `POST /api/v1/admin/academic-years/[id]/generate`):
  - Creates the academic year once, then executes `generateAcademicYear` under `Serializable` transaction isolation.

## 2. History Protection & Idempotency Rules

- Once an offering exists for `(unitId, termId, classId)`, `generateAcademicYear` **never overwrites** its group size bounds (`minGroupSize`, `maxGroupSize`), `enrollmentRequiresApproval`, `sourcePlanVersionId`, `sourcePlanEntryId`, or `studyYear`. It only backfills a missing `creationKey` if null and increments `alreadyExisting`.
- Re-running publication returns an exact summary:
  - `created`: newly inserted offerings
  - `alreadyExisting`: preserved offerings skipped without overwrite
  - `conflicts`: blocking conflicts (`0` on clean publish)

## 3. Recovering From Partial Failures & Conflicts

| Failure state | What was saved | Safe recovery action |
| :--- | :--- | :--- |
| `generation.status === 'FAILED'` (`CURRICULUM_SEMESTER_NOT_CONFIGURED`) | Academic year & terms saved; no partial offerings committed inside failed transaction. | Add the missing semester or adjust the effective curriculum version, then click **Retry generation** (`POST /api/v1/admin/academic-years/[id]/generate`). |
| `generation.status === 'FAILED'` (`CURRICULUM_UNIT_INSTITUTION_MISMATCH`) | Year saved; cross-institution placement rejected before commit. | Replace the unit in Step 2 with an institution-owned course unit, then retry generation. |
| `generation.status === 'RUNNING'` / HTTP `409` (`P2034`) | Year exists; concurrent publish transaction already holds serialization lock or aborted. | Wait a few seconds and refresh **Generation history**, or select **Verify publish / Retry generation** to idempotently confirm all offerings exist. |
| `DUPLICATE_COURSE_OFFERINGS_REQUIRE_REVIEW` | Multiple legacy offerings match `(unitId, termId, classId)`. | Merge or clean duplicate legacy rows via database maintenance so only one offering remains per `(unitId, termId, classId)`, then click **Retry generation**. |
