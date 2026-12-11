# Talora Web Role Navigation & UX Standards

This guide documents the shared role-based task navigation, active offering context, shared status vocabulary, and accessibility standards for the Talora web application (`apps/web`). Visual tokens, radii, typography, and the canonical 1:1 sidebar icon registry live in [`docs/NOCTURNE_DESIGN_SYSTEM.md`](NOCTURNE_DESIGN_SYSTEM.md).

## 1. Role-Based Task Groups (`apps/web/src/lib/navigation.ts`)

`SidebarNav` and `CommandPalette` (`Ctrl+K` / `Cmd+K`) use `getWorkspaceNavigation(pathname, { isAdmin, isRep })` to keep student and management workspaces cleanly separated, while `getNavigationSections({ isAdmin, isRep })` defines the full role menu structure:

| Role | Sections & Destinations |
| :--- | :--- |
| **Student** | **Home** (`Home`, `Your courses`, `Course enrollment`), **Coursework** (`Assignments`, `Materials`, `Timetable`), **Groups** (`Groups`), **Updates** (`Announcements`, `Issues`) |
| **Assigned Representative** | **Overview** (`Class rep tools`, `Back to Home`), **People** (`Class roster`, `Roster import`, `Your courses`, `Course enrollment`), **Groups** (`Groups`, `Group requests`), **Coursework** (`Assignments`, `Materials`, `Timetable`), **Communications** (`Announcements`, `Class issues`), **Course setup** (`Create offering`, `Curriculum suggestions`) |
| **Institution Administrator** | **Overview** (`Admin tools`, `Back to Home`), **Institution** (`Institution setup`, `Academic planning`, `People & roles`, `Identifier review`, `Enrollment policy`, `Curriculum suggestions`), **Course operations** (`Class roster`, `Roster import`, `Groups`, `Group requests`, `Create offering`, `Your courses`, `Course enrollment`), **Coursework & updates** (`Assignments`, `Materials`, `Timetable`, `Announcements`, `Class issues`) |

Every navigation item maps 1:1 to a unique `NavIconKey` in `apps/web/src/lib/navigation.ts` (enforced by `apps/web/src/test/navigation-and-ux.test.tsx`). Account destinations (`Notifications`, `Profile`) and theme switching live in the persistent navigation footer across all roles. Every navigation check uses server-resolved `UserScope` roles (`PLATFORM_ADMIN`, `CLASS_REPRESENTATIVE`, `STUDENT`); hiding links in the UI never substitutes for API/server-component authorization.

## 2. Active Offering & Term Context

- **Header (`CourseSwitcher` + topbar pill)**: Displays `[unitCode, unitTitle, className, termName]` inside `CourseSwitcher` (`aria-label="Current course offering"`, `aria-busy`, `role="status"` live updates) plus a topbar offering/term pill so actions remain contextual across pages.
- **Sidebar Footer Context**: Displays `Active offering` with `unitCode — unitTitle`, `className · termName`, wrapping long course/cohort names safely (`overflowWrap: anywhere`).
- **Breadcrumbs & Current Location**: `getRouteBreadcrumb(pathname)` converts routes to human-readable titles inside `<nav aria-label="Breadcrumb">`. `isNavItemActive` highlights the deepest matching route prefix (`aria-current="page"`) so child views such as `/groups/requests` and `/roster/import` mark their own nav item rather than a parent prefix.

## 3. Consistent Product & Verification Vocabulary

- **Account verification (`GET /api/v1/me`)**: Phone proof, sign-in email proof, and school webmail proof are tracked independently (`verified`, `pending`, `not_provided`). Student and registration numbers carry `source: "student_provided"` and are not verified by mailbox access alone.
- **Enrollment participation (`/enroll`)**: `ACTIVE` (`Enrolled`), `PENDING` (`Pending approval`), `DENIED` (`Denied`), `WITHDRAWN` (`Withdrawn`), and `REMOVED` (`Removed`), showing saved `decisionReason` on denial or removal and reapplication rules.
- **Group discovery & creation (`/groups`)**: Badges distinguish `Your group`, `Request pending`, `Open`, `Closed · Request only`, `Full`, `Locked`, and `Archived`. Group creation previews the next non-reused sequential `Group N`, optional `displayName`, and join visibility. Group leader phone numbers appear only via `GET /api/v1/groups/[id]/contact` inside join/pending-request context for enrolled ungrouped students.

## 4. Accessibility, Contrast & Verification Scope

- **WCAG AA Contrast**: Dark (`:root`) and light (`[data-theme='light']`) palette tokens in `apps/web/src/app/globals.css` maintain `>= 4.5:1` contrast ratios across body text, muted metadata, semantic status colors, active links, and primary buttons (`#ffffff` on `--color-primary-btn`), verified automatically in `apps/web/src/test/navigation-and-ux.test.tsx`.
- **Keyboard & Mobile Accessibility**: Includes a keyboard-focusable `Skip to main content` link targeting `<main id="main-content">`, `Escape` handling and explicit mobile `Close navigation` drawer dismissal with focus restoration, `44px` minimum touch targets on controls, `1rem` form fields to prevent mobile Safari zoom, and `@media (prefers-reduced-motion: reduce)` animation suppression.
- **Verification Boundary**: Automated Vitest SSR rendering, WCAG contrast assertions, API privacy/authorization tests, and Next.js production builds pass locally under Docker Postgres/Redis. Multi-viewport live browser screenshots require a running browser session against deployed/local preview URLs.
