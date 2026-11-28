# Signalyn Design Constitution v1.0

**Status:** Authoritative  
**Effective Version:** 1.0.0  
**Scope:** All existing and future Signalyn web workspaces, overlays, navigation shells, data tables, charts, and administration consoles.

---

## 1. Mission & Visual Identity

Signalyn is an enterprise competitive, retail, service, and market intelligence platform. Its interface must feel calm, analytical, authoritative, and cohesive across every screen—never like a collection of independently styled feature prototypes.

### Core Design Principles
1. **Clarity over ornament:** Data, evidence provenance, and actionable intelligence come first. Decorative chrome, pulsing status dots, neon glows, and gratuitous gradients are prohibited.
2. **One authoritative system:** Every workspace consumes tokens from `src/styles/designTokens.ts` and `src/index.css`, and composes shared primitives from `src/components/common/DesignSystem.tsx`.
3. **Dual-theme parity:** Signalyn ships with calibrated **Dark** (default) and **Light** themes via `ThemeContext` (`localStorage` key `signalyn_theme`) and Tailwind v4 `@custom-variant dark` + semantic CSS variables—never ad-hoc `!important` overrides.
4. **Quiet structural geometry:** Clean 1px hairline borders (`border-slate-800` in dark, calibrated `--ds-border-default` in light), crisp radii (`rounded-xl` cards, `rounded-lg` controls, `rounded` badges, `rounded-2xl` modals only), and disciplined 4px spacing intervals (`4px` to `64px`).
5. **Accessible by default:** Keyboard operability, visible focus rings, semantic landmarks, screen-reader labels, and non-color-only status indicators (icon + text) are mandatory—targeting WCAG 2.2 AA compliance.

---

## 2. Architecture & Layout Hierarchy

### Application Shell
- **Global Top Bar (`Header.tsx`):** Fixed `h-16` (`64px`) height (`DESIGN_TOKENS.header.height`), sticky at top (`z-30`), single-row desktop layout containing mobile sidebar toggle, primary target indicator, global search, notification bell, and Account Menu (with Dark/Light theme switcher, Settings shortcut, Admin Diagnostics shortcut, and sign-out).
- **Primary Sidebar (`Sidebar.tsx`):** Fixed `w-64` (`256px`) on desktop (`lg:`), collapsible slide-over drawer below `1024px`. Strictly organized into **5 navigation groups** (`Workspace`, `Market Intelligence`, `Customer & Service`, `Analytics & Data`, `Administration`), with `min-h-[36px]` rows and non-monospace group headers.
- **Skip Navigation & Main Landmark (`App.tsx`):** Accessible `"Skip to main content"` link targeting `<main id="main-content" tabIndex={-1}>`.

### Workspace Container & Width Tiers
All workspaces MUST wrap their root content in `<AppPage>` and open with `<PageHeader>` (or `<WorkspaceHeader>`). Width tiers are governed by `DESIGN_TOKENS.layout.contentWidth`:
- **Reading / Editorial (`max-w-5xl`):** Long-form briefing or narrative documentation.
- **Standard Workspace (`max-w-7xl`):** Overview, Intelligence Feed, Companies, Products, Competitors, Trends, Settings.
- **Wide Analytical / Operational (`max-w-[1600px]`):** Analytics, Retail Prices, Service Intelligence, Voice of Customer, Sources, Historical Backfill, Entity Review, Stories, System Diagnostics.

---

## 3. Typography Constitution

- **UI Sans (`--ds-font-sans`):** `Inter`, system sans fallback. Used for all headings, navigation items, section titles, button labels, body prose, and descriptive metadata.
- **Monospace (`--ds-font-mono`):** `JetBrains Mono`, system monospace fallback. Strictly reserved for **tabular metrics, timestamps, ISO dates, release SHAs, collection IDs, URLs, domains, and code identifiers**. Do NOT use `font-mono` on navigation group headers, modal headings, or multi-sentence prose.
- **Scale & Hierarchy:**
  - Page Title: `text-2xl font-bold tracking-tight` (`24px`)
  - Section Title: `text-base font-semibold tracking-tight` (`16px`)
  - Card Title: `text-sm font-semibold` (`14px`)
  - Body / Primary Copy: `text-sm leading-relaxed` (`14px`)
  - Compact UI / Table Cell / Control: `text-xs` (`12px`)
  - Metadata / Badge Floor: `text-[11px]` (`11px`). New components MUST NOT introduce sub-11px (`text-[8px]`–`text-[10px]`) text; legacy micro-labels are progressively raised to `11px`–`12px`.
- **Numeric Alignment:** Use `tabular-nums` on KPI values, percentages, prices, counts, and timestamp columns.

---

## 4. Spacing, Elevation & Radius Discipline

- **4px Base Grid:** All padding, gaps, and margins follow the 4px scale (`4, 8, 12, 16, 20, 24, 32, 40, 48, 64` px — `--ds-space-1` through `--ds-space-16`).
- **Workspace Rhythm:** Page padding `p-4 sm:p-6`, vertical section cadence `space-y-6`, card padding `p-5` (or `p-4` for compact KPI/metric cards).
- **Radius Contract:**
  - Inline Cards & Panels: `rounded-xl` (`12px`)
  - Modals & Drawers ONLY: `rounded-2xl` (`16px`)
  - Inputs, Selects, Buttons, Sub-rows: `rounded-lg` (`8px`)
  - Badges & Status Tags: `rounded` or `rounded-md` (`4px`–`6px`) — avoid oversized `rounded-full` pill clutter on rectangular tags.
- **Borders:** Single hairline `1px` borders only. Thick decorative left accent stripes (`border-l-2`, `border-l-4`) on cards or quote boxes are prohibited.

---

## 5. Interactive Controls, Statuses & Data Visualization

- **Button Hierarchy (`Button` in `DesignSystem.tsx`):**
  - `primary`: Single highest-priority CTA per surface (`bg-indigo-600 text-white`).
  - `secondary`: Standard supporting actions (`bg-slate-800 border-slate-700`).
  - `tertiary` / `ghost`: Low-emphasis inline or toolbar actions.
  - `outline`: Neutral framed action (`border-slate-700`).
  - `destructive`: Irreversible mutations (`bg-rose-600 text-white`), always gated behind a confirmation dialog.
- **Operational Statuses (`OPERATIONAL_STATUS_MAP` & `<StatusIndicator>`):**
  - Canonical 13 states: `active`, `operational`, `healthy`, `completed`, `pending`, `running`, `paused`, `disabled`, `warning`, `degraded`, `failed`, `critical`, `unknown`.
  - Status MUST always pair semantic color with an explicit icon and clear text label—never color dots alone.
  - Static healthy/active states MUST NEVER pulse (`animate-pulse` is strictly reserved for skeleton loading placeholders; active in-flight work uses `animate-spin` on a spinner icon).
- **Charts & Tables:**
  - Charts MUST consume `CHART_SERIES_TOKENS` (`var(--ds-chart-series-1..6)`) and never hardcode raw hex strings inside components.
  - Tables MUST wrap in `<DataTableContainer>` with `overflow-x-auto`, sticky or cleanly separated `thead`, tabular numeric alignment (`text-right tabular-nums`), and explicit empty/loading/error states.
- **Modals & Confirmation Dialogs:**
  - Must provide `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, Escape key dismissal (when not mutating), backdrop click dismissal, `max-h-[90vh]` scroll containment, and an accessible `aria-label="Close dialog"` button.

---

## 6. Prohibited Anti-Patterns

1. Hardcoding raw hex colors in components instead of `DESIGN_TOKENS` / `CHART_SERIES_TOKENS` / CSS variables.
2. Using `!important` CSS overrides for theme switching.
3. Decorative `animate-pulse` on live/healthy badges, icons, or static illustrations.
4. Applying `rounded-2xl` to inline dashboard cards (reserved for modals/dialogs).
5. Creating thick `border-l-2` / `border-l-4` accent stripes on cards or callouts.
6. Building new screens with bespoke page headers or ad-hoc spacing instead of `<AppPage>` + `<PageHeader>`.
7. Shipping destructive actions without an accessible confirmation modal or explicit inline alertdialog confirmation.
8. Introducing unlabelled icon-only buttons (missing `aria-label`) or inaccessible clickable `<div>` elements where `<button>` belongs.

---

## 7. Mandatory Compliance Checklist (All Future PRs & Workspaces)

Before merging any UI change or new workspace, verify every item below:

- [ ] **Shell & Header:** Uses `<AppPage>` and `<PageHeader>` / `<WorkspaceHeader>`, respects `DESIGN_TOKENS.layout.contentWidth` tier.
- [ ] **Dual Theme:** Tested mentally and via tokens in both `data-theme="dark"` and `data-theme="light"`; zero hardcoded hex colors or `!important` theme hacks.
- [ ] **Shared Primitives:** Uses `DesignSystem.tsx` primitives (`Button`, `Badge`/`SemanticBadge`, `StatusIndicator`, `Card`/`SectionCard`, `DataTableContainer`, `Modal`/`ConfirmationDialog`, `EmptyStateCard`, `ErrorStateCard`, `LoadingSkeleton`).
- [ ] **Typography & Spacing:** Follows 4px grid, no sub-11px text on new elements, `font-mono` limited to metrics/IDs/timestamps/URLs.
- [ ] **Status & Motion:** All operational states include icon + label; zero decorative `animate-pulse` on static indicators.
- [ ] **Accessibility:** Proper semantic roles (`tablist`/`tab`, `dialog`, `alert`, `radiogroup`), `aria-label` on icon buttons, Escape dismissal on modals, visible `focus-visible:ring-2` focus states.
- [ ] **Responsive:** Safe from `360px` to `2560px` with no horizontal page overflow; tables wrapped in horizontal scroll containers; modals constrained to `max-h-[90vh]`.
- [ ] **Automated Guardrails:** `tests/designConstitution.test.ts`, `tests/uiP21DesignSystem.test.ts`, `tests/uiP22NavigationDiagnostics.test.ts`, and `tests/uiP221HeaderConsistency.test.ts` all pass.
