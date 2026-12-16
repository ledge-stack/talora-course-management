# Talora interface design standard

This document records the current web and mobile design language and the rules for evolving it. The complete, enforceable specification for colors, typography placement, uniform radii/shapes, and 1:1 iconography lives in **[`docs/NOCTURNE_DESIGN_SYSTEM.md`](docs/NOCTURNE_DESIGN_SYSTEM.md)**—read both files before making any UI change. The Impeccable skill in [`.agents/skills/impeccable/SKILL.md`](.agents/skills/impeccable/SKILL.md) is the primary authority for interface design and UX review. This file preserves Talora-specific visual evidence and product constraints for that work.

## Product and task mode

Talora is a class and course coordination tool, led day to day by class representatives. Students self-serve course enrollment and group participation. Institution administrators set the academic structure and delegated access. The web interface is an operational product: people need to scan records, understand scope, and finish administrative tasks confidently. It is not a lesson-delivery or lecturer-centered product.

## Visual language: Nocturne Plum-Slate & Tangerine

Talora uses a unified **Nocturne Plum-Slate & Tangerine** visual system across web, auth, timetable, and native mobile surfaces while preserving Talora's register-table clarity, ruled separators, and group roll-call marks.

Current tokens live in `apps/web/src/app/globals.css` (and `apps/native/theme.ts` for Expo React Native):

- **Surfaces (Dark — Nocturne Obsidian):** Canvas `#0D0B14`, primary surface `#151221`, secondary tinted surface `#1F1B30`, plum-slate border `#2E2847`, primary text `#F3F1FA`, muted text `#9B93B8`.
- **Surfaces (Light — Archival Alabaster):** Canvas `#F7F5FA`, primary surface `#FFFFFF`, secondary lavender-tinted surface `#EDE9F6`, border `#DDD7EC`, primary text `#191528`, muted text `#5E5775`.
- **Semantic Accent Split:**
  - **Tangerine Orange (Action & Current Moment):** Luminous Tangerine `#F97316` in dark mode and Burnt Tangerine `#D9531E` / `#C2410C` in light mode, with `#C2410C` filled web buttons and `#FFFFFF` ink for >= 4.5:1 AA contrast in both themes (native mobile dark filled buttons use `#F97316` with `#0D0B14` ink). Used for primary CTAs, the brand mark `T`, active `Today` highlights, and the live timetable current-time line.
  - **Blueprint Cerulean (Orientation & Identity):** `#38BDF8` in dark mode; `#0369A1` in light mode (`>= 5.5:1` AA on `#F7F5FA` and `#FFFFFF`). Used for active navigation states (both desktop sidebar and mobile bottom bar), selected offering borders/icons, avatar rings, profile monogram, and role/info badges. Do **not** use Wisteria/purple as a UI highlight.
  - **Status Semantics:** Harmonized emerald/teal (`#34D399` dark / `#0F766E` light) for success/complete, saffron amber (`#FBBF24` dark / `#8A5200` light) for warnings/pending, and crimson rose (`#FB7185` dark / `#BE123C` light) for danger/errors.
  - **Timetable Course Tints:** Six deterministic course slot palettes (`Tangerine`, `Royal Iris`, `Sage Emerald`, `Saffron Gold`, `Magenta Rose`, `Cerulean Sky`) defined via `--course-0..5-{bg,border,text}` in both themes.
- **Typography (Self-hosted via `next/font/google`):** `Ubuntu Sans` (`--font-sans`) upright for all UI controls, navigation, forms, body text, register tables, cards, modals, and `h1`–`h6` headings across the entire system (matching Home); `Ubuntu Sans Mono` (`--font-mono`) strictly for student numbers, registration numbers, course codes, timetable hours, timestamps, and uppercase micro-labels; `Newsreader` (`--font-display`) italic reserved strictly for the `T` / `Talora` brand mark and wordmark.
- **Uniform Radii & Shapes:** Strict 6-step scale defined in `docs/NOCTURNE_DESIGN_SYSTEM.md` (`0px` rules, `6px` `--radius-xs` badges/stamps, `8px` `--radius-sm` segmented tabs/day tiles/`T` icon, `12px` `--radius-md` all buttons/inputs/selects/event cards/alerts, `16px` `--radius-lg` top-level cards/panels/floating shell chrome/modals, `9999px` strictly for circular avatars/dots/filter pills).
- **1:1 Iconography:** Every route in `apps/web/src/lib/navigation.ts` maps 1:1 to a unique Lucide/SVG glyph in `SidebarNav.tsx` and `CommandPalette.tsx` (`17×17px` sidebar, `16×16px` palette, `19×19px` mobile nav, `strokeWidth={1.75}`). No repeating icons in any role's sidebar and no raw Unicode emojis as UI chrome.
- **Layout:** Floating rounded click-controlled desktop sidebar (`60px` icon rail / `240px` expanded via click or `Ctrl+B`, `52px` brand+toggle header, `36px` rounded active pills, compact profile+theme footer), floating single-row context-aware sticky top bar (`.workspace-topbar`, `16px` `--radius-lg`, adapting between `home`, `offering`, `semester`, and `global` routes with shadcn/ui `AccountMenu` and quick `Ctrl K` search), and 5-destination mobile bottom bar (`16px` panels, `12px` controls), responsive register tables/lists, restrained plum-slate borders, and unified semantic tokens across every route.
- **Reusable Web Primitives (`shadcn/ui`):** Interactive primitives (`Button`, `Badge`, `Card`, `Input`, `Textarea`, `Label`, `NativeSelect`, `Dialog`, `DropdownMenu`, `Alert`, `Separator`, `Command`, `Toaster`) live in [`apps/web/src/components/ui/`](apps/web/src/components/ui/) and are configured via [`apps/web/components.json`](apps/web/components.json). Follow **[`docs/SHADCN_UI_GUIDE.md`](docs/SHADCN_UI_GUIDE.md)** so all shadcn/ui additions match Nocturne colors, uniform radii, Home typography, and mobile/PC ergonomics.

Use those tokens and existing component patterns. Keep mono text for identifiers/data, not decorative prose. Keep status colors consistent (and keep `0` counts in `--color-text-muted`, never red or amber), and pair color with labels or icons that convey meaning without color.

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

## Known work

Address low-contrast legacy controls, inconsistent terminology and feedback, incomplete native mobile flows, and unclear enrollment/verification states through the roadmap while maintaining the Nocturne Plum-Slate & Tangerine visual system and the product rules in `PRODUCT.md`.
