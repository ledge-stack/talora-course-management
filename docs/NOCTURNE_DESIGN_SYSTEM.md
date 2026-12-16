# Talora Design System — Nocturne Plum-Slate & Tangerine

> **Authority & Scope:** This document is the mandatory visual, typographic, shape, color, and iconography specification for **every surface in Talora** (`apps/web` across auth, student, representative, admin, legal/policy, and transactional email views, plus `apps/native` for Expo React Native). Every human designer and AI coding agent must follow this specification alongside [`DESIGN.md`](../DESIGN.md), [`PRODUCT.md`](../PRODUCT.md), and [`AGENTS.md`](../AGENTS.md).

---

## 1. Visual Philosophy & Cross-Platform Contract

Talora is an operational university class- and course-coordination platform. Users switch rapidly between dense register tables, weekly timetables, group roll calls, and mobile quick-checks. Visual coherence across the entire platform rests on four non-negotiable rules:

1. **One palette everywhere:** Every web route, auth view, modal, email template, and native screen uses the **Nocturne Plum-Slate & Tangerine** tokens in [`apps/web/src/app/globals.css`](../apps/web/src/app/globals.css) and [`apps/native/theme.ts`](../apps/native/theme.ts). Never introduce per-route color overrides (e.g. slate-blue timetables or rose shells).
2. **Strict accent separation:** **Tangerine Orange** signals *action and the current moment*; **Blueprint Cerulean** signals *orientation and identity*. Never swap their jobs between desktop and mobile or between sections, and **never use Wisteria/purple as a UI highlight**.
3. **Strict radius & font discipline:** Every component draws from six named radii (`0px`, `6px`, `8px`, `12px`, `16px`, `9999px`) and three self-hosted typefaces (`Ubuntu Sans` for all UI and headings, `Ubuntu Sans Mono` for identifiers/codes/timestamps/micro-labels, and `Newsreader` italic strictly for the `T` / `Talora` brand mark).
4. **1:1 Iconography:** Every route in the desktop sidebar, command palette, and mobile navigation has its own unique icon. Repeating icons across adjacent routes are forbidden and enforced by automated tests.

Platform behavior remains `adaptive` per [`PRODUCT.md`](../PRODUCT.md): web follows web conventions, while Android follows Material 3 and iOS follows Apple HIG—using the same Nocturne color, semantic, and typographic hierarchy.

---

## 2. Color System & Situational Usage

### 2.1 Core Surfaces & Text Hierarchy

All CSS tokens below are defined in `:root` (Dark — **Nocturne Obsidian**) and `[data-theme='light']` (Light — **Archival Alabaster**) in [`apps/web/src/app/globals.css`](../apps/web/src/app/globals.css) and mirrored in [`apps/native/theme.ts`](../apps/native/theme.ts).

| Role | CSS Token(s) | Dark (Obsidian) | Light (Alabaster) | Situational Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Canvas** | `--canvas`, `--color-bg-base` | `#0D0B14` | `#F7F5FA` | App background behind floating cards and shell chrome |
| **Primary Surface** | `--surface-1`, `--color-bg-surface`, `--color-bg-sidebar`, `--color-glass-panel` | `#151221` | `#FFFFFF` | Cards, panels, sidebar rail, floating context top bar (`.workspace-topbar`), mobile bottom bar, modals |
| **Secondary / Tinted Surface** | `--surface-2`, `--color-bg-surface-hover`, `--color-input-bg`, `--color-table-th` | `#1F1B30` | `#EDE9F6` | Table column headers, segmented control tracks, hover backgrounds, active nav pill background, secondary buttons, timetable time rail |
| **Active Selection Wash** | `--color-bg-surface-active` | `rgba(56, 189, 248, 0.10)` | `rgba(3, 105, 161, 0.08)` | Selected table rows, active list items |
| **Border (Default)** | `--border`, `--border-subtle` | `#2E2847` | `#DDD7EC` | 1px card, input, panel, and floating shell outlines |
| **Border (Strong)** | `--border-strong` | `#413961` | `#C6BCDF` | Secondary buttons, active/focused input borders, table frames |
| **Hairline Rule** | `--border-rule`, `--grid-line` | `rgba(46, 40, 71, 0.78)` | `rgba(221, 215, 236, 0.78)` | `.rule` dividers, timetable hour grid lines, table row separators |
| **Primary Text** | `--color-text-primary` | `#F3F1FA` | `#191528` | Headings, table values, button labels (secondary), primary copy |
| **Secondary Text** | `--color-text-secondary` | `#C4BED9` | `#433D58` | Descriptions, subtitles, inactive nav labels, supporting copy |
| **Muted Text** | `--color-text-muted` | `#9B93B8` | `#5E5775` | Captions, mono metadata, table headers, placeholders, **zero counts** |

> **WCAG AA & Hex Literal Rule:** [`apps/web/src/test/navigation-and-ux.test.tsx`](../apps/web/src/test/navigation-and-ux.test.tsx) enforces `>= 4.5:1` contrast on `--color-text-*`, `--color-primary`, `--color-success`, `--color-danger`, `--color-warning`, `--color-info`, and `#ffffff` on `--color-primary-btn`. Core `--color-*` tokens in `globals.css` **must remain literal `#RRGGBB` hex values** (never `var(...)` aliases) so static token checks can parse them.

---

### 2.2 Accent Split: Tangerine Orange vs. Blueprint Cerulean

Never use Tangerine and Blueprint Cerulean interchangeably (and never use Wisteria/purple for UI highlights). Each accent has a distinct job across desktop, mobile, and native:

| Accent | Dark Hex | Light Hex | Use When | Do NOT Use When |
| :--- | :--- | :--- | :--- | :--- |
| **Tangerine Primary (Filled CTA)** | `--color-primary-btn`: `#C2410C` (fg `#FFFFFF`, `5.18:1`)<br>Native dark button: `#F97316` (fg `#0D0B14`) | `--color-primary-btn`: `#C2410C` (fg `#FFFFFF`, `5.18:1`) | **One primary CTA per view or form** (`Sign In`, `+ Create group`, `+ Add event`, `Save`, `Enroll`, `Submit`). | Secondary actions, multiple competing orange buttons in one card, or navigation active states. |
| **Tangerine Accent (Highlight & Now)** | `--color-primary`, `--accent-primary`, `--brand-mark`, `--time-line`: `#F97316` | `--color-primary`: `#C2410C` (text `4.78:1` on `#F7F5FA`)<br>`--accent-primary`, `--brand-mark`, `--time-line`: `#D9531E` | Italic `T` brand mark, inline action links (`.btn-inline`), active `Today` timetable day header/border, and the `2px` live current-time indicator line + dot. | Active sidebar nav item, active mobile bottom-bar tab, or error alerts. |
| **Blueprint Cerulean (Orientation & Identity)** | `--accent-secondary`, `--color-info`: `#38BDF8`<br>Bg (`--color-info-bg`): `rgba(56, 189, 248, 0.14)` | `--accent-secondary`, `--color-info`: `#0369A1`<br>Bg (`--color-info-bg`): `rgba(3, 105, 161, 0.10)` | **Active navigation state** (`aria-current="page"` on both desktop sidebar and mobile bottom bar), selected course/offering focus ring, queue/rep orientation icons, avatar ring, profile monogram, and role/info badges (`LEAD`, `REP`, `ADMIN`). | Primary submit CTAs, error/warning banners, or purple/Wisteria highlights. |

---

### 2.3 Semantic Status Colors & Zero-Count Rule

Always pair semantic colors with a visible text label or icon—never rely on color alone.

| State | Dark Color / Bg | Light Color / Bg | Situational Usage |
| :--- | :--- | :--- | :--- |
| **Success** | `#34D399` / `rgba(52, 211, 153, 0.14)` | `#0F766E` / `rgba(13, 148, 136, 0.10)` | `Enrolled` / `ACTIVE`, `Complete` group, `Open` group, `Verified` email/phone, `Approved`, confirmed save toasts |
| **Warning** | `#FBBF24` / `rgba(251, 191, 36, 0.14)` | `#8A5200` / `rgba(200, 130, 18, 0.11)` | `Pending approval`, `Incomplete` group, `Closed · Request only`, unverified/limited-access account banner, non-zero incomplete/attention counts (`> 0`) |
| **Danger** | `#FB7185` / `rgba(251, 113, 133, 0.14)` | `#BE123C` / `rgba(214, 51, 108, 0.10)` | `Denied`, `Removed`, `Overdue`, `Full` warning when blocking action, validation errors (`role="alert"`), destructive actions (`Delete`, `Archive`, `Strike from register`, `Reject`) |
| **Neutral / Zero** | `--color-text-muted`: `#9B93B8` on `--surface-2` (`#1F1B30`) | `--color-text-muted`: `#5E5775` on `--surface-2` (`#EDE9F6`) | **All `0` KPI counts** (`0 pending`, `0 unresolved issues`), `Archived`, `Withdrawn`, `Locked`, read-only metadata badges |

> **Zero-Count Rule:** Never color a `0` metric red (`--color-danger`) or amber (`--color-warning`). A `0` count means nothing needs action and must use `--color-text-muted` (or `--color-success` only if explicitly phrased as `"All caught up"`).

> **Disabled State Rule:** Disabled primary buttons keep `opacity: 0.5` with `cursor: not-allowed` over `--color-primary-btn` (`#C2410C` + `#FFFFFF`) so disabled controls remain readable in both themes. Never use low-contrast washed-out pastel backgrounds with white text.

---

### 2.4 Six-Course Deterministic Palette (`--course-0..5`)

Used on weekly timetable event blocks, mobile schedule cards, native schedule cards, and optional course-card color coding. Map `offeringId` (or course code) deterministically modulo `6`:

| Slot | Name | Dark (`bg` / `border` / `text`) | Light (`bg` / `border` / `text`) |
| :--- | :--- | :--- | :--- |
| `0` | **Tangerine Orange** | `rgba(249, 115, 22, 0.16)` / `rgba(251, 146, 60, 0.68)` / `#FFEDD5` | `rgba(217, 83, 30, 0.10)` / `rgba(217, 83, 30, 0.48)` / `#191528` |
| `1` | **Royal Iris** | `rgba(167, 139, 250, 0.16)` / `rgba(167, 139, 250, 0.65)` / `#EDE9FE` | `rgba(109, 74, 255, 0.10)` / `rgba(109, 74, 255, 0.45)` / `#191528` |
| `2` | **Sage Emerald** | `rgba(52, 211, 153, 0.14)` / `rgba(52, 211, 153, 0.65)` / `#D1FAE5` | `rgba(13, 148, 136, 0.10)` / `rgba(13, 148, 136, 0.45)` / `#191528` |
| `3` | **Saffron Gold** | `rgba(251, 191, 36, 0.14)` / `rgba(251, 191, 36, 0.65)` / `#FEF3C7` | `rgba(200, 130, 18, 0.11)` / `rgba(200, 130, 18, 0.48)` / `#191528` |
| `4` | **Magenta Rose** | `rgba(244, 114, 182, 0.15)` / `rgba(244, 114, 182, 0.65)` / `#FCE7F3` | `rgba(214, 51, 108, 0.10)` / `rgba(214, 51, 108, 0.45)` / `#191528` |
| `5` | **Cerulean Sky** | `rgba(56, 189, 248, 0.15)` / `rgba(56, 189, 248, 0.65)` / `#E0F2FE` | `rgba(2, 132, 199, 0.10)` / `rgba(2, 132, 199, 0.45)` / `#191528` |

---

## 3. Typography System & Strict Placement Rules

All web fonts are self-hosted via `next/font/google` in [`apps/web/src/app/layout.tsx`](../apps/web/src/app/layout.tsx) (never via external `@import url(...)` CSS).

### 3.1 Three Typefaces — Never Mix Jobs

| Face | CSS Variable | Strict Role | Allowed Contexts | Forbidden Contexts |
| :--- | :--- | :--- | :--- | :--- |
| **`Ubuntu Sans`** | `--font-sans` | **Unified UI, Copy & All Headings** | All headings (`h1`–`h6`), page mastheads, section headings, course/group/assignment card titles (`h3`), modal titles, policy headings, navigation labels, buttons, form labels/inputs, register tables, card body copy, KPI numbers (`tabular-nums`), and empty-state titles. | Student/registration numbers, course codes, raw timestamps. |
| **`Ubuntu Sans Mono`** | `--font-mono` | **Measured Data & Identifiers** | Student numbers (`2400712345`), registration numbers (`24/U/12345/PS`), course codes (`CSC 2118`), timetable hours (`09:00–11:00`), timestamps (`Aug 25, 03:48 PM`), breadcrumb prefixes, uppercase micro-labels (`.eyebrow`, `.badge`, `.stamp-text`), and table column headers (`<th>`). | Multi-sentence prose, buttons, or navigation item labels. |
| **`Newsreader`** | `--font-display` | **Brand Mark & Wordmark Only** | **Italic `700–800`:** Strictly the `T` square brand stamp, sidebar `Talora` wordmark, auth hero `Talora` poster wordmark, invite card `Talora` mark, and favicon (`icon.tsx`). | Page `<h1>`–`<h6>` mastheads, course cards, modal titles, table captions, KPI numbers, policy headings, or empty states. |

> **System-Wide Home Font Consistency Rule:** Every page and component across Talora uses **`Ubuntu Sans`** upright (`--font-sans`) for all headings (`h1`–`h6`), cards, modals, and UI copy, paired with **`Ubuntu Sans Mono`** (`--font-mono`) for course codes, identifiers, timestamps, and micro-labels—matching the Home page exactly. Never apply `var(--font-display)` or italic serif styling to non-brand UI headings or cards.

### 3.2 Type Scale & Layout Rules

| Token / Element | Font & Weight | Size / Line-Height | Tracking |
| :--- | :--- | :--- | :--- |
| **Brand Wordmark (`T` / `Talora`)** | `Newsreader` italic `700–800` | `1.25rem–1.75rem` / `1.0` (auth poster `clamp(4rem, 12vw, 10rem)`) | `-0.03em` (keep `T` and `alora` tightly kerned, no gap) |
| **Page Title (`h1`)** | `Ubuntu Sans` upright `750` | `clamp(1.375rem, 1rem + 1.5vw, 1.875rem)` / `1.15` (`text-wrap: balance`) | `-0.025em` |
| **Section Heading (`h2`)** | `Ubuntu Sans` upright `700` | `1.125rem–1.25rem` / `1.25` | `-0.015em` |
| **Card Title (`h3`)** | `Ubuntu Sans` upright `650–700` | `1rem` / `1.3` | `-0.01em` |
| **Modal Title (`Dialog.Title`)** | `Ubuntu Sans` upright `700` | `1.125rem–1.25rem` / `1.25` | `-0.02em` |
| **Body & Table Cells** | `Ubuntu Sans` `400` | `0.9375rem` (`15px`) / `1.55` | `0` |
| **Controls & Form Inputs** | `Ubuntu Sans` `500–600` | `0.875rem` buttons; **`1rem` (`16px`) min on mobile inputs** (prevents iOS Safari zoom) | `-0.01em` buttons |
| **Metadata / Identifiers** | `Ubuntu Sans Mono` `400–500` | `0.75rem–0.8125rem` / `1.4` (`font-variant-numeric: tabular-nums`) | `0.02em` |
| **Eyebrow / Badge / Table TH** | `Ubuntu Sans Mono` `500–600` | `0.6875rem` (`11px`) uppercase | `0.08em–0.1em` |
| **Prose Measure** | Max width `65ch–75ch` | Apply on legal pages, descriptions, and empty-state copy | — |

---

## 4. Uniform Border Radius & Shape System

Do **not** invent ad-hoc pixel radii (`4px`, `10px`, `24px`, or `rounded-full` on rectangular primary buttons). Every element uses one of these six values:

| Radius Token | Value | Exact Shapes & Components | Never Apply To |
| :--- | :--- | :--- | :--- |
| *Hairline* | `0px` | `.rule` horizontal dividers, table row `border-bottom` lines, grid cell borders | Cards, buttons, inputs |
| `--radius-xs` | `6px` | `.badge` status chips (`OPEN`, `FULL`, `LEAD`, `REP`, `VERIFIED`), `.stamp` overlays, keyboard shortcut `<kbd>` hints | Buttons, inputs, panels |
| `--radius-sm` | `8px` | Segmented control active inner tab (`My classes` / `Full cohort`), mobile 7-day timetable picker cells, `T` square brand icon (`32×32px`), compact inline tag chips | Primary CTA buttons, outer cards |
| `--radius-md` | `12px` | **All buttons** (`.btn-primary`, `.btn-secondary`, `.btn-ghost`), **all text inputs / textareas / `<select>` controls**, timetable event blocks, inline alerts (`role="alert"`), active mobile bottom-nav item highlight, command palette rows, Expo native inputs/buttons/event cards | Top-level panels, modals, circular avatars |
| `--radius-lg` | `16px` | **All top-level cards & panels** (`.ledger-panel`, `.glass-panel`, `.study-card`, `.study-panel`), floating shell chrome (`.ledger-sidebar`, floating `.workspace-topbar`, `.workspace-mobile-nav`), modals/dialogs, desktop timetable grid frame, profile monogram (`54×54px`), verification banner | Small badges, primary buttons, circular avatars |
| *Pill / Circle* | `9999px` (`50%`) | **Strictly:** circular user avatars (header, sidebar footer, profile avatar), roll-call status dots, unread/live-time indicator dots, and rounded category filter chips (`.materials-filters button`) | **Never** on primary CTA buttons (like `+ New assignment`), rectangular context bars, or cards |

### 4.1 Elevation, Borders & Layout Rules

- **In-page cards and panels:** `1px solid var(--border)` with **zero** drop shadow (`box-shadow: none`). Never stack cards inside cards with heavy borders.
- **Floating chrome & overlays only:** Sidebar rail, floating sticky context top bar (`.workspace-topbar`), floating mobile bottom bar, dropdown panels, and modals use `1px solid var(--border)` + `--workspace-shadow` (`0 10px 28px rgba(13, 11, 20, 0.35)` dark; `0 6px 20px rgba(25, 21, 40, 0.06)` light).
- **No thick side stripes:** Never add `border-left` or `border-right` thicker than `1px` on cards, callouts, or alerts.
- **Floating Context-Aware Top Bar (`.workspace-topbar`):** Uses a floating single-row (`52px`, `16px` `--radius-lg`, `inset-block-start: 0.75rem`, `backdrop-filter: blur(14px)`) sticky top bar aligned with the sidebar rail and content grid. It adapts strictly to the route's scope mode via [`getTopbarConfig()`](../apps/web/src/lib/navigation.ts):
  - `home` (`/`): Greeting `<h1>` + personal semester selector/caption (only when applicable) + Search trigger (`Ctrl K`) + circular [`AccountMenu`](../apps/web/src/components/AccountMenu.tsx).
  - `offering` (`/groups`, `/assignments`, `/materials`, `/announcements`, `/issues`, `/roster*`): Linked section breadcrumb + compact single-row Semester (`S1 YY/YY · Status`) and Course offering switchers + Search trigger + `AccountMenu`. Below `900px`, switchers drop cleanly into a dedicated sub-row.
  - `semester` (`/timetable`): Linked section breadcrumb + Semester switcher only + Search trigger + `AccountMenu`.
  - `global` (`/enroll`, `/courses*`, `/profile`, `/notifications`, `/class-rep`, `/offerings/new`, `/curriculum-suggestions`, `/admin*`): Linked breadcrumb + Search trigger + `AccountMenu` (zero irrelevant course/semester switchers).
- **Uniform Avatar Shape:** User-initials avatars are always `50%` circles (`44×44px` hit target wrapping a `34×34px` `--border-strong` circle in `AccountMenu`, highlighting Blueprint Cerulean on hover/open).
- **Click-Controlled Desktop Sidebar Rail (`.ledger-sidebar`):** `60px` icon-only rail / `240px` expanded drawer toggled explicitly by click or `Ctrl+B` / `Cmd+B` (never auto-expanding on hover). Shares a unified `52px` `.sidebar-header` (`Talora` brand link + `PanelLeftClose` / `PanelLeftOpen` button) horizontally aligned with `.workspace-topbar`, groups items purely via vertical rhythm (no horizontal section dividers), highlights routes with `36px` rounded `--radius-md` pills (Blueprint Cerulean active background), and ends cleanly with `Notifications` plus a clickable user profile link (ellipsis-truncated) and inline theme button.
- **Touch Targets & Mobile Spacing:**
  - Web interactive controls: minimum **`44×44px`** (`min-block-size: 44px`). Native controls: minimum **`48×48dp`** with `>= 8dp` spacing.
  - Mobile stacked table cards (`.data-table` at `<= 1024px`) must maintain `12px` (`0.75rem`) vertical gap between cards—never zero-gap touching borders.
  - Mobile scroll clearance: `calc(7rem + env(safe-area-inset-bottom))` bottom padding so the final card clears `.workspace-mobile-nav` completely.

---

## 5. Canonical 1:1 Iconography Registry (Zero Repeating Icons)

### 5.1 Stroke & Rendering Rules

- **Library:** Lucide (`lucide-react`) for UI & Command Palette, paired with matching 24×24 viewBox icons in [`SidebarNav.tsx`](../apps/web/src/app/(dashboard)/SidebarNav.tsx).
- **Geometry:** `strokeWidth={1.75}`, `strokeLinecap="round"`, `strokeLinejoin="round"`, `fill="none"`.
- **Sizes:** `17×17px` desktop sidebar rail, `16×16px` command palette & inline buttons, `19×19px` mobile bottom bar.
- **Accessibility:** Always `aria-hidden="true"` when next to visible text; always provide `aria-label` (or visually hidden text) on icon-only buttons.
- **No Emoji Chrome:** Never use Unicode emojis (`⚠️`, `🎉`, `📚`, `✅`) as interface icons.

### 5.2 Navigation Icon Registry (Strict 1:1 Mapping)

Every `NavIconKey` in [`apps/web/src/lib/navigation.ts`](../apps/web/src/lib/navigation.ts) maps to **one unique icon**. No two visible sidebar items in any role (`Student`, `Class Representative`, `Institution Administrator`) may share an `iconKey` or identical glyph:

| `iconKey` | Route(s) | Lucide Glyph | Situational Usage & Distinction |
| :--- | :--- | :--- | :--- |
| `dashboard` | `/` | `LayoutGrid` | Student Home / main workspace dashboard |
| `courses` | `/courses` | `BookOpen` | Student's enrolled/accessible courses list & overview (distinct from `enroll`) |
| `enroll` | `/enroll` | `BookPlus` | Discovering and enrolling in new course offerings |
| `assignments` | `/assignments` | `FileCheck2` | Coursework assignments & group submissions (distinct from `materials`) |
| `materials` | `/materials` | `FolderOpen` | Uploaded study notes, slides, past papers, and book links |
| `timetable` | `/timetable` | `Calendar` | Weekly class schedule grid and day agenda |
| `groups` | `/groups`, `/groups/mine` | `Users` | Forming, joining, and viewing student groups |
| `requests` | `/groups/requests` | `ArrowLeftRight` | Group join/change/transfer request queue |
| `announcements` | `/announcements` | `Megaphone` | Course announcements and broadcast updates |
| `issues` | `/issues` | `AlertCircle` | Student issue reporting and rep triage |
| `class-rep` | `/class-rep` | `UserCheck` | Class Representative scoped workspace (distinct from `groups`) |
| `roster` | `/roster` | `ClipboardList` | Class roster register & identifier maintenance (distinct from `users`) |
| `import` | `/roster/import` | `Upload` | 5-step CSV/Excel roster upload & dry-run import |
| `offering` | `/offerings/new` | `SquarePlus` | Creating a new course offering (distinct from `enroll`) |
| `suggestions` | `/curriculum-suggestions` | `Lightbulb` | Representative curriculum plan change proposals |
| `admin` | `/admin` | `Settings2` | Institution Administrator workspace landing (distinct from `dashboard` & `institution`) |
| `institution` | `/admin/institutions` | `Building2` | Institution profile and trusted school webmail domains |
| `planning` | `/admin/academic-planning` | `Compass` | Programs, cohorts, curriculum versions & academic year generation |
| `users` | `/admin/users` | `UserCog` | Institutional user management & role assignment |
| `claims` | `/admin/identifier-claims` | `IdCard` | Reviewing duplicate student/registration number claims |
| `policy` | `/admin/enrollment` | `ShieldCheck` | Institutional enrollment approval defaults |
| `notifications` | `/notifications` | `Bell` | Account notifications / Inbox (paired with unread badge) |
| `profile` | `/profile` | `User` | Account identity, phone/school-email verification, password, deletion |

### 5.3 Utility & Action Icons

| Purpose | Lucide Icon | Where Used |
| :--- | :--- | :--- |
| Theme toggle (Light / Dark) | `Sun` / `Moon` | Sidebar footer & account menu |
| Search / Command Palette | `Search` | Command palette trigger & input (`Ctrl+K` / `Cmd+K`) |
| Sidebar expand / collapse | `PanelLeft` | Desktop sidebar toggle button |
| Context bar collapse / expand | `ChevronUp` / `ChevronDown` | Floating context bar toggle |
| Mobile drawer open / close | `Menu` / `X` | Mobile bottom nav (`More`) and drawer header |
| Destructive delete / archive | `Trash2` / `Archive` | Confirmation dialogs & Danger Zone only |
| External resource link | `ExternalLink` | Safe outbound book/material links (`rel="noopener noreferrer"`) |

> **Collapsed Rail Clarity:** Non-interactive context blocks (such as `ACTIVE OFFERING` in the sidebar) must never render an icon that mimics a clickable nav button when the desktop rail is collapsed; hide non-interactive context icons at rest or style them clearly outside the interactive nav list.

---

## 5.4 Reusable Web Primitives (`shadcn/ui` + Nocturne Tokens)

On `apps/web`, reusable UI primitives (buttons, badges, cards, inputs, textareas, labels, native selects, dialogs/bottom sheets, dropdown menus, alerts, command palette, and toasts) live in [`apps/web/src/components/ui/`](../apps/web/src/components/ui/) using **shadcn/ui** themed strictly with Nocturne Plum-Slate & Tangerine tokens, Home typography, and `>= 44×44px` touch / mobile bottom-sheet ergonomics. See **[`docs/SHADCN_UI_GUIDE.md`](SHADCN_UI_GUIDE.md)** for component APIs, token mappings, and the checklist for adding new components.

- Never import `@radix-ui/react-dialog` or `@radix-ui/react-dropdown-menu` directly in page or feature components; compose `@/components/ui/dialog`, `@/components/ui/dropdown-menu`, `Modal`, or `ConfirmModal` instead.

---

## 6. Live Visual Audit Baseline (Synthetic Summary of Current Drift)

An authenticated inspection of the web app across desktop (`1280×800`) and mobile (`390×844`) in light and dark modes identified the following remaining gaps to fix in follow-up UI work (repeating sidebar icons are resolved alongside this guide):

1. **Heading & card typography drift (Resolved):** All pages (`/`, `/courses`, `/courses/[id]`, `/enroll`, `/timetable`, `/groups`, `/assignments`, `/materials`, `/announcements`, `/roster`, `/profile`, `/admin/*`, `/privacy`, `/terms`, and auth `<h1>` headings) are now standardized onto Home's **`Ubuntu Sans`** upright heading and UI hierarchy + **`Ubuntu Sans Mono`** codes/identifiers/micro-labels, with **`Newsreader` italic** reserved strictly for the `T` / `Talora` brand mark. Enforced by automated tests in `apps/web/src/test/navigation-and-ux.test.tsx`.
2. **Active nav accent split:** Desktop sidebar previously used Tangerine active indicators on most pages while `/timetable` and mobile bottom navigation used a secondary tint. Both desktop and mobile active navigation states are now unified onto **Blueprint Cerulean** (`--accent-secondary`: `#38BDF8` dark / `#0369A1` light).
3. **Mixed radii & chrome:** `+ New assignment` uses `rounded-full` instead of `--radius-md` (`12px`), `/profile`'s monogram uses `16px` square while header/sidebar avatars use `50%` circles, and the top context bar varies across routes.
4. **Disabled CTA & zero-count colors:** Disabled `+ Create group` uses low-contrast peach/rust in light mode, and `0` counts on Home rep cards render in amber/red instead of `--color-text-muted`.
5. **Select carets & text truncation:** `/timetable`, `/groups`, `/assignments`, and `/announcements` render a duplicate `▼` inside `<select>` labels, long course titles clip mid-word in the context bar, and `/class-rep` wraps the final `"s"` of `"Announcements"` in narrow 2-column buttons.

---

## 7. Mandatory Pre-PR Checklist for Designers & Agents

Before opening or approving any UI/UX change in Talora:

- [ ] **Tokens only:** All colors reference CSS variables from `apps/web/src/app/globals.css` or `getNocturneTheme()` from `apps/native/theme.ts` (no hardcoded `#4F46E5`, slate-blue, or rose hexes).
- [ ] **Strict accent split:** Tangerine is used only for the single primary CTA, brand mark `T`, `Today`, and live time line; Blueprint Cerulean (`--accent-secondary`) is used for active navigation, selected scope, and role/identity orientation (never Wisteria/purple).
- [ ] **Zero counts & disabled states:** `0` counts use `--color-text-muted`; disabled primary buttons stay legible (`>= 4.5:1` base contrast at `0.5` opacity).
- [ ] **Typography discipline:** `Ubuntu Sans` upright for all UI copy, tables, forms, cards, modals, and `h1`–`h6` headings; `Ubuntu Sans Mono` strictly for IDs, course codes, times, and micro-labels; `Newsreader` italic strictly for the `T` / `Talora` brand mark.
- [ ] **Uniform radii:** Only `0px`, `6px`, `8px`, `12px`, `16px`, or `9999px` (avatars/dots/filter chips only).
- [ ] **1:1 Icons:** Every sidebar and command palette item uses a unique `NavIconKey` from Section 5.2 (no duplicated icons, no raw emojis).
- [ ] **shadcn/ui reuse:** Reusable buttons, cards, badges, form controls, alerts, dialogs, and menus use Nocturne-themed primitives from `apps/web/src/components/ui/` per [`docs/SHADCN_UI_GUIDE.md`](SHADCN_UI_GUIDE.md) (no raw `@radix-ui/*` imports in feature code).
- [ ] **Both themes & viewports:** Checked in Dark and Light modes, Desktop (`1280px+`) and Mobile (`390px`), `44×44px` minimum touch targets, single `<select>` carets, and clean bottom-nav clearance.
- [ ] **Automated gates:** `npm run lint`, `npm test` (including WCAG AA contrast & unique-icon checks), `npm run build`, and `impeccable detect` pass with `0` UI errors.
