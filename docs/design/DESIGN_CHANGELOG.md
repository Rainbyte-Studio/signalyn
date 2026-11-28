# Signalyn Design System Changelog

All notable changes to the Signalyn visual identity, design tokens, shared UI primitives, and governance constitution are documented here.

---

## [1.0.0] — Signalyn Design Constitution v1.0

### Added
- **Authoritative Design Governance Suite (`docs/design/`):**
  - `DESIGN_CONSTITUTION.md` — Platform-wide visual principles, layout hierarchy, typography, spacing, accessibility, anti-patterns, and PR compliance checklist.
  - `DESIGN_TOKENS.md` — Dual-theme semantic palette, CSS custom properties, Tailwind v4 `@custom-variant dark` architecture, 4px spacing scale, chart series tokens, and 13 operational statuses.
  - `COMPONENT_GUIDELINES.md` — Usage reference for all shared primitives in `src/components/common/`.
  - `RESPONSIVE_GUIDELINES.md` — Viewport breakpoint matrix (`360px`–`2560px`), width tiers, drawer collapse, and table/modal rules.
  - `UI_AUDIT_REPORT.md` — Empirical audit across all 17 workspaces and 40 components.
- **Dual-Theme Architecture (Light & Dark):**
  - Created `src/context/ThemeContext.tsx` (`ThemeProvider`, `useTheme`, `SIGNALYN_THEME_STORAGE_KEY`, `readStoredTheme`, `applyThemeToDocument`).
  - Added pre-paint theme bootstrap script in `index.html` to eliminate FOUC.
  - Configured Tailwind v4 `@custom-variant dark` and complete Light/Dark semantic CSS variables + zero-`!important` Light calibration in `src/index.css`.
  - Added Dark/Light appearance controls in both `Header.tsx` (Account Menu) and `SettingsView.tsx` (*Appearance & Theme*).
- **Expanded Token Registry (`src/styles/designTokens.ts`):**
  - Added `THEME_TOKENS` (`light` & `dark`), `CHART_SERIES_TOKENS`, `OPERATIONAL_STATUS_MAP` (13 states), `DESIGN_TOKENS.layout` width tiers, `64px` spacing step, and `tertiary` button variant while preserving 100% backward compatibility with UI P2.1 / P2.2 / P2.2.1 contracts.
- **16 New Constitutional Primitives (`src/components/common/DesignSystem.tsx`):**
  - `WorkspaceHeader`, `Badge`, `Card`, `IconButton`, `StatusIndicator`, `FormField`, `Input`, `Textarea`, `Checkbox`, `Switch`, `Tabs`, `Modal`, `ConfirmationDialog`, `ErrorStateCard`, `LoadingSkeleton`, and `PaginationBar`.
- **Automated Design Guardrails (`tests/designConstitution.test.ts`):**
  - Verifies token completeness, zero `!important` light hacks, all 13 operational statuses, theme persistence helpers, SSR rendering of new primitives, governance docs presence, and codebase consistency rules.

### Changed
- **Application Shell (`App.tsx`, `Sidebar.tsx`, `ToastContainer.tsx`):**
  - Added `"Skip to main content"` link and `<main id="main-content" tabIndex={-1}>`.
  - Applied `max-w-[1600px]` wide analytical tier to 9 dense workspaces while keeping standard views at `max-w-7xl`.
  - Standardized `min-h-[36px]` sidebar navigation rows and non-monospace group headers.
  - Added `aria-live="polite"` and accessible dismiss labels to `ToastContainer.tsx`.
- **Workspace Visual Refinements:**
  - `AnalyticsView.tsx`: Replaced 4 hardcoded hex chart colors with `CHART_SERIES_TOKENS`.
  - `SourcesManager.tsx`: Replaced decorative pulsing green dot in `HEALTHY` status badge with static `<CheckCircle2>` icon.
  - `DailyBriefView.tsx`: Normalized 6 inline `rounded-2xl` cards to `rounded-xl`; replaced pulsing `Play` icon while running with spinning `RefreshCw`.
  - `FeedView.tsx` & `ArticleIntelligenceModal.tsx`: Removed decorative/redundant `animate-pulse` and replaced thick `border-l-2` quote stripe with subtle hairline border.
  - `StoriesView.tsx`: Refined chronology connector to crisp `1px` hairline border.
  - `SettingsView.tsx`: Added `role="tablist"` / `role="tab"` / `aria-selected` semantics to Settings section tabs.
  - `DeleteConfirmModal.tsx` & `SafeDeleteSourceModal.tsx`: Added Escape dismissal, backdrop dismissal, `aria-labelledby`, and `aria-label="Close dialog"` close buttons.

---

## Pre-1.0 Foundations (Historical Context)
- **System Diagnostics Workspace Redesign:** Relocated Unified System Diagnostics out of nested Settings tabs into a dedicated administrator-only workspace (`#system-diagnostics`) with vertical section rail (`DiagnosticsNavigation.tsx`).
- **UI P2.2.1 Header Consistency:** Unified sticky `h-14` header bar, concise Account Menu, and direct navigation hash synchronization.
- **UI P2.2 Navigation Restructuring:** Established canonical 5-group Sidebar taxonomy across 17 routes.
- **UI P2.1 Initial Design System:** Introduced initial `designTokens.ts` and core `AppPage`, `PageHeader`, `MetricCard`, `DataTableContainer`, and `Button` primitives.
