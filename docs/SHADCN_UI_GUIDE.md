# Talora shadcn/ui Component Guide

> **Authority & Scope:** This guide defines how **shadcn/ui** components are themed, composed, extended, and verified across `apps/web`. Every UI component in `apps/web/src/components/ui/` must obey Talora's **Nocturne Plum-Slate & Tangerine** visual system ([`docs/NOCTURNE_DESIGN_SYSTEM.md`](NOCTURNE_DESIGN_SYSTEM.md)), unified Home typography (`Ubuntu Sans` + `Ubuntu Sans Mono`, with `Newsreader` italic strictly for the `T` / `Talora` brand mark), and [`DESIGN.md`](../DESIGN.md).

---

## 1. Setup & Token Architecture

Talora uses **shadcn/ui (`new-york` style, Tailwind CSS v4, RSC-enabled)** wired directly to Nocturne CSS variables rather than default shadcn zinc/slate hexes.

- **Configuration:** [`apps/web/components.json`](../apps/web/components.json) (`style: "new-york"`, `tsx: true`, `css: "src/app/globals.css"`, `iconLibrary: "lucide"`, aliases `@/components/ui` and `@/lib/utils`).
- **Class Merging Utility:** `cn(...inputs)` in [`apps/web/src/lib/utils.ts`](../apps/web/src/lib/utils.ts) (`clsx` + `tailwind-merge`).
- **Nocturne Semantic Bridge:** [`apps/web/src/app/globals.css`](../apps/web/src/app/globals.css) maps shadcn semantic tokens (`--background`, `--foreground`, `--card`, `--popover`, `--primary`, `--secondary`, `--muted`, `--accent`, `--destructive`, `--border`, `--input`, `--ring`, `--radius`) to Nocturne Obsidian (`:root`) and Archival Alabaster (`[data-theme='light']`), and exposes them inside Tailwind v4's `@theme` block.
- **Filled CTA Contrast Rule:** Always style primary CTA buttons with `bg-primary-btn text-primary-btn-fg hover:bg-primary-btn-hover` (`#C2410C` / `#FFFFFF` = `5.18:1` WCAG AA contrast in **both** Dark and Light themes). Reserve `--color-primary` (`#F97316` in Dark mode) for text links, focus outlines, and current-moment accents — never white text over `#F97316`.

---

## 2. Installed Primitives Catalog (`apps/web/src/components/ui/`)

Import shared primitives with lowercase paths (strict cross-platform case hygiene — never create duplicate PascalCase copies like `Badge.tsx` alongside `badge.tsx`):

| Module | Exports | Nocturne Styling & Responsive Behavior |
| :--- | :--- | :--- |
| `@/components/ui/button` | `Button`, `buttonVariants` | Variants: `default` (Tangerine AA CTA), `secondary` (bordered surface), `outline`, `ghost`, `destructive` (crimson border + wash), `link`. Sizes: `default` (`min-h-[44px]`), `sm` (`min-h-[44px] sm:min-h-[36px]`), `lg` (`min-h-[48px]`), `icon` (`44×44px`). `12px` `--radius-md`. Supports `asChild` with Next `<Link>`. Defaults to `type="button"` unless `type="submit"` is passed. |
| `@/components/ui/badge` | `Badge`, `badgeVariants` | Variants: `default`, `secondary`, `primary`, `success`, `warning`, `danger`, `destructive`, `info`, `outline`. Uses `Ubuntu Sans Mono` uppercase (`11px`) and `6px` `--radius-xs` (never `rounded-full`). |
| `@/components/ui/card` | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardAction`, `CardContent`, `CardFooter` | Uses `16px` `--radius-lg`, `1px solid var(--border-subtle)`, `shadow-none`, `min-w-0`. `CardTitle` renders upright `Ubuntu Sans` `700`. Responsive padding `p-4 sm:p-5`. |
| `@/components/ui/input` | `Input` | `min-h-[44px]`, `12px` `--radius-md`, `text-base sm:text-sm` (`16px` floor on mobile to prevent iOS Safari auto-zoom), `--color-input-bg` surface, visible focus ring. |
| `@/components/ui/textarea` | `Textarea` | `min-h-[96px]`, `12px` `--radius-md`, `text-base sm:text-sm`, vertical resize (`resize-y`), visible focus ring. |
| `@/components/ui/label` | `Label` | Radix Label primitive in upright `Ubuntu Sans` `text-sm font-medium text-text-secondary`. |
| `@/components/ui/native-select` | `NativeSelect` | Accessible `<select>` wrapped with a single Lucide `ChevronDown` (`aria-hidden="true"`), `appearance-none`, `min-h-[44px]`, `text-base sm:text-sm`. Preserves native mobile OS pickers while eliminating duplicate carets on desktop. |
| `@/components/ui/dialog` | `Dialog`, `DialogTrigger`, `DialogPortal`, `DialogClose`, `DialogOverlay`, `DialogContent`, `DialogHeader`, `DialogFooter`, `DialogTitle`, `DialogDescription` | Renders as a **safe-area bottom sheet** (`max-sm:bottom-0 max-sm:rounded-t-[var(--radius-lg)] pb-[calc(1.25rem+env(safe-area-inset-bottom))]`) on phones (`< 640px`) and a **centered modal** (`sm:max-w-sm\|md\|default\|lg` or `fullscreen`) on tablet/PC. Includes `max-h-[88dvh] overflow-y-auto overscroll-contain` and a `44×44px` close button. `DialogTitle` uses upright `Ubuntu Sans` `700`. |
| `@/components/ui/dropdown-menu` | `DropdownMenu`, `DropdownMenuTrigger`, `DropdownMenuContent`, `DropdownMenuItem`, `DropdownMenuLabel`, `DropdownMenuSeparator`, `DropdownMenuGroup`, `DropdownMenuPortal` | Nocturne floating surface (`--border-strong`, `--workspace-shadow`, `12px` `--radius-md`), keyboard navigation, and `min-h-[44px] sm:min-h-[36px]` touch-friendly items. |
| `@/components/ui/alert` | `Alert`, `AlertTitle`, `AlertDescription` | Variants: `default`, `info`, `success`, `warning`, `destructive`. `12px` `--radius-md`, uniform `1px` border (never thick `border-left` stripes). |
| `@/components/ui/separator` | `Separator` | Horizontal or vertical `1px` hairline rule in `--border-rule`. |
| `@/components/ui/command` | `Command`, `CommandDialog`, `CommandInput`, `CommandList`, `CommandEmpty`, `CommandGroup`, `CommandItem`, `CommandSeparator` | Keyboard command menu (`Ctrl+K` / `Cmd+K`) built over `cmdk` + Nocturne `Dialog`, with `44px` items and preserved focus return. |
| `@/components/ui/sonner` | `Toaster` | Notification toasts styled in Nocturne surface, border, and Tangerine action button tokens. |
| `@/components/ui/Modal` | `Modal` | High-level dialog wrapper (`title`, `description`, `trigger`, `open`, `onOpenChange`) composing shadcn `Dialog` primitives. |
| `@/components/ui/Modals` | `ConfirmModal`, `PromptModal` | Pre-built confirmation (safe `Cancel` autoFocus on destructive actions) and single-input prompt dialogs using shadcn `Dialog`, `Button`, `Input`, `Label`. |

---

## 3. When to Use shadcn/ui vs. Talora Domain Patterns

| UI Need | Use | Rationale |
| :--- | :--- | :--- |
| Action buttons, modal/form CTAs, link buttons | `Button` (`variant`, `size`, `asChild`) | Enforces `44px` touch floor, AA Tangerine CTA contrast, disabled opacity, and uniform `12px` radius |
| Modals, confirmation prompts, bottom sheets | `Dialog`, `Modal`, `ConfirmModal`, `PromptModal` | Centralizes Radix focus trap, `Esc` dismissal, `overscroll-contain`, and mobile bottom-sheet ergonomics (never import `@radix-ui/react-dialog` outside `src/components/ui/`) |
| Action/overflow menus | `DropdownMenu` | Centralizes Radix menu focus, positioning, and `44px` mobile targets (never import `@radix-ui/react-dropdown-menu` outside `src/components/ui/`) |
| Form fields & selects | `Label`, `Input`, `Textarea`, `NativeSelect` | Guarantees `16px` mobile font-size (prevents iOS Safari zoom), `44px` height, and single-chevron native pickers |
| Status tags, cohort chips, workflow labels | `Badge` | Enforces Nocturne semantic contrast pairs, `Ubuntu Sans Mono`, and `6px` `--radius-xs` |
| Inline notices, validation errors, banners | `Alert`, `AlertDescription` | Enforces uniform `1px` semantic borders without side stripes |
| Standalone content panels & forms | `Card`, `CardHeader`, `CardContent`, `CardFooter` | Zero-shadow `16px` Nocturne surfaces with responsive `p-4 sm:p-5` padding |
| Weekly timetable grid, course cards, `.data-table`, `.roster-dots`, floating shell chrome | Existing Talora domain components & CSS | Bespoke schedule positioning, compact mobile home cards, and register table row cards already implement domain-specific layouts |

---

## 4. Mobile & PC Optimality Checklist

Every shadcn/ui component and composed screen must uphold both mobile ergonomics and desktop clarity:

1. **Touch targets (`>= 44×44px`):** Interactive controls maintain `min-h-[44px]` (`sm` buttons keep `min-h-[44px]` on mobile and tighten cleanly to `sm:min-h-[36px]` only at `>= 640px` where pointer precision applies).
2. **Prevent iOS Safari zoom (`16px` floor):** Inputs, textareas, and selects use `text-base sm:text-sm` (`16px` below `640px`, compact `14px` on PC).
3. **Responsive dialogs (`max-sm` bottom sheets):** `DialogContent` docks cleanly to the bottom edge on phones (`< 640px`) with `env(safe-area-inset-bottom)` clearance and centers cleanly (`sm:max-w-sm|md|default|lg`) on PC, with `overscroll-contain` preventing background scroll chaining.
4. **Responsive button groups:** `DialogFooter` and modal form actions use `flex-col-reverse sm:flex-row` with `w-full sm:w-auto` so primary actions sit on top for thumbs on mobile and right-aligned (`Cancel` → `Primary`) on PC.
5. **No horizontal overflow:** Always place `min-w-0` on grid/flex children inside `Card` and wrap wide register tables in overflow containers.
6. **Theme parity:** Test every new component in **both** Dark (`:root`) and Light (`[data-theme='light']`) modes.

---

## 5. Workflow for Adding or Refactoring Components

1. Run `npx shadcn@latest add <component>` from `apps/web/` (only add components needed for an active task — do not bulk-scaffold unused primitives).
2. Inspect the generated file in `apps/web/src/components/ui/` and apply Talora's Nocturne standards immediately:
   - Replace any non-Talora tokens, box shadows, or `rounded-full` button/badge classes with `var(--radius-*)`, `shadow-none` on in-page cards, `Ubuntu Sans` upright headings, and `Ubuntu Sans Mono` micro-labels.
   - Replace `bg-primary` with `bg-primary-btn text-primary-btn-fg hover:bg-primary-btn-hover` on filled primary action buttons so Dark mode keeps `>= 4.5:1` contrast.
   - Add mobile touch targets (`min-h-[44px]`), `text-base sm:text-sm` on form inputs, and `overscroll-contain` on overlays.
3. Run `npm run security:audit` whenever a new Radix or UI package is added to `apps/web/package.json`.
4. Add unit coverage in [`apps/web/src/test/shadcn-ui-components.test.tsx`](../apps/web/src/test/shadcn-ui-components.test.tsx), and run `npm run lint -w apps/web`, `npm test -w apps/web`, and `npm run build -w apps/web`.
