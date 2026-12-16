# Repository guidance for agents and contributors

This file applies to the entire repository. More specific `AGENTS.md` files may add rules for a subtree, but may not weaken the security and privacy requirements below.

## Product source of truth

- Read [`PRODUCT.md`](PRODUCT.md) before changing user-facing behavior. It records product-owner decisions and distinguishes intended behavior from features the code has not implemented yet.
- Read [`DESIGN.md`](DESIGN.md), [`docs/NOCTURNE_DESIGN_SYSTEM.md`](docs/NOCTURNE_DESIGN_SYSTEM.md), and [`docs/SHADCN_UI_GUIDE.md`](docs/SHADCN_UI_GUIDE.md) before changing any web or mobile interface. All designers and agents must enforce the Nocturne Plum-Slate & Tangerine color roles, uniform border radii, unified typography (`Ubuntu Sans` upright for all UI and `h1`–`h6` headings, `Ubuntu Sans Mono` for identifiers/codes/timestamps/micro-labels, and `Newsreader` italic strictly for the `T` / `Talora` brand mark), Nocturne-themed `shadcn/ui` primitives in `apps/web/src/components/ui/` (never raw `@radix-ui/*` imports in feature code), and 1:1 non-repeating iconography registry.
- Treat executable code, schemas, migrations, and tests as evidence of current behavior. A requirement written in PRODUCT.md is a target, not proof that it is implemented.
- Where product behavior is unspecified, make the smallest reversible choice consistent with the product record and document the assumption. Ask the product owner only when the missing decision changes access, privacy, institutional policy, or academic records.
- Avoid representing sample, placeholder, or inferred data as real institutional data.

## Modern web guidance

For web UI, HTML, CSS, and client-side JavaScript tasks, also use the Google Chrome [Modern Web Guidance skill](.agents/skills/modern-web-guidance/SKILL.md). Search for applicable platform guidance before implementation, retrieve relevant guides, and verify compatibility and fallbacks as the skill directs. Use it alongside Impeccable and frontend-design; product, privacy, security, accessibility, and established design requirements in this file still apply. The guidance CLI requires Node.js 22 or newer (the application's Node.js 20 CI target is unchanged). Set `DISABLE_TELEMETRY=1` when invoking the CLI. Source, attribution, and update instructions are recorded in [UPSTREAM.md](.agents/skills/modern-web-guidance/UPSTREAM.md).

## Impeccable is required for UI and UX work

The Impeccable skill is the project's primary UI/UX design and quality authority. Its project copy is at [`.agents/skills/impeccable/SKILL.md`](.agents/skills/impeccable/SKILL.md), with command references beside it. Follow it for every user-facing web or mobile design change, including copy, forms, empty/error/success states, responsive behavior, accessibility, and visual refinements.

The [`frontend-design` skill](.agents/skills/frontend-design/SKILL.md) is also available for implementation patterns, visual exploration, and frontend accessibility guidance. Use it alongside Impeccable when building or refining an interface. Impeccable remains the determinant for Talora's UI/UX review workflow and design quality bar; frontend-design does not override Impeccable, PRODUCT.md, DESIGN.md, or the security and accessibility requirements in this file. Adapt its examples to Talora's established design system instead of copying a starter aesthetic into production.

For each UI/UX task:

1. Read the Impeccable skill, [`DESIGN.md`](DESIGN.md), [`docs/NOCTURNE_DESIGN_SYSTEM.md`](docs/NOCTURNE_DESIGN_SYSTEM.md), and the applicable Impeccable command reference. Use its context workflow and inspect existing UI, neighboring flows, product requirements, and design tokens before proposing or editing.
2. Keep product truth and privacy rules from PRODUCT.md intact. Enforce the Nocturne Plum-Slate & Tangerine palette, uniform radius scale, typography role split, and 1:1 sidebar icon uniqueness from `docs/NOCTURNE_DESIGN_SYSTEM.md`; propose a separate redesign only when the request calls for one.
3. Read `reference/craft-floor.md` immediately before UI edits. Apply the quality floor and prohibitions there; do not weaken them to silence a detector.
4. Keep the Impeccable hook enabled. Resolve actionable findings and document justified false positives in the project's ignore configuration, never by weakening checks globally.
5. Review the whole interaction, including loading, empty, error, disabled, permission, and success states. When a runnable app is available, inspect desktop and mobile layouts, keyboard focus, both themes, and representative long content. If visual validation is unavailable, say so and do not claim it passed.
6. Finish with the Impeccable polish guidance and a concise account of what was reviewed and what could not be verified.

Impeccable determines design craft and review practice; it does not override user intent, accurate product behavior, security, accessibility, or privacy.

## Correctness and implementation

- Keep the existing modular monolith and package boundaries. Put reusable business rules in domain/services packages rather than duplicating them in route handlers or clients.
- Validate all untrusted input at the server boundary. Parse and validate environment configuration at startup. Return stable, documented API error shapes.
- Make state-changing operations safe under retries and concurrency. Use database constraints and transactions for academic records, enrollments, group membership/capacity, imports, and role changes.
- Preserve historical academic records. Curriculum-plan edits apply to future academic years; current offerings are edited explicitly and prior offerings are not rewritten.
- Update OpenAPI/contracts and both clients when changing public API behavior. Keep migrations forward-only and include a safe path for existing data.
- Do not silently swallow failed reads as successful zero counts, failed writes as success, or partial imports as complete. Preserve user input on recoverable errors and expose a useful next action.
- Avoid `any` at trust boundaries. Prefer inferred Prisma types, shared contracts, and narrow DTOs. Do not pass whole database records to client components.

## Security and privacy requirements

- Deny by default. Resolve the authenticated user and current active roles on the server for every protected request. Never authorize from a client-provided role, institution ID, class ID, offering ID, or group ID alone.
- Enforce institution, class, term, offering, and group scope at the data access boundary. Recheck scope for nested resources and batch/import operations; protect against cross-tenant identifier matches.
- Treat student number and registration number as required, student-provided roster identifiers. School-webmail verification proves mailbox access only; it does not validate either identifier. Do not use these identifiers as passwords, recovery secrets, or public account lookup keys.
- Keep phone, personal-email, and school-webmail verification as separate facts. Personal-email students may enroll as described in PRODUCT.md, but must not receive private class, group, or assignment data before school-webmail verification.
- Return the minimum personal data needed for the task. Students may see their own group's members; full rosters are limited to institution admins and representatives assigned to the relevant class. Other members' phone numbers are private. Reveal a group leader's verified phone only in the authorized join/request context for a student enrolled in that offering.
- Do not log passwords, session tokens, OTPs, secret values, full student identifiers, personal contact data, or uploaded spreadsheet contents. Redact sensitive fields before error reporting and telemetry.
- Use secure, expiring, single-use verification and recovery tokens; normalize public responses to prevent account enumeration; rate-limit by trusted proxy identity and resource cost.
- Escape untrusted content, validate outbound URLs and file types, set safe external-link behavior, and protect uploads/downloads with scoped authorization and short-lived access.
- Never place production credentials, live student data, or real email/phone numbers in fixtures, screenshots, issue text, logs, or documentation. Use synthetic data.
- Add or update authorization, tenant-isolation, privacy, and abuse-case tests whenever access rules or sensitive data flows change.

## Development and review workflow

- The monorepo uses npm workspaces. Use Node.js 20 or newer and npm 10 or newer; follow the nearest package README when it adds setup details.
- Install reproducibly with `npm ci`. Generate Prisma Client with `npm run prisma:generate -w packages/database` before app checks that depend on it.
- Run the narrowest relevant checks, plus affected workspace type checks, lint, tests, and migration validation. For broad changes, run the repository CI-equivalent checks. Report commands and results accurately; distinguish failures from checks not run.
- Do not modify generated migration history, lockfiles, or unrelated package code to hide a failing check. Add a migration for schema changes and validate both fresh install and upgrade paths.
- Update docs, examples, contracts, and issue acceptance criteria with behavior changes. Keep branch and pull-request instructions aligned with the repository's configured CI targets.
- Before handing work back, inspect `git diff --check`, the full diff, changed/untracked files, and any generated artifacts. Preserve unrelated user changes.

## Completion standard

A change is complete when its acceptance criteria are met, security boundaries are tested, required checks pass, user-visible states are reviewed, and documentation/contracts are current. If any part is blocked, state the exact blocker and what remains to be done.
