# Signalyn Component Guidelines (v1.0)

All reusable UI components live in `src/components/common/`. Feature workspaces MUST compose these primitives instead of duplicating bespoke markup or inline styling conventions.

---

## 1. Layout & Structural Primitives (`src/components/common/DesignSystem.tsx`)

| Component | Purpose | Key Rules |
| :--- | :--- | :--- |
| `<AppPage>` | Root wrapper for every workspace (`space-y-6`). | Every top-level route view renders inside `<AppPage>`. |
| `<PageHeader>` / `<WorkspaceHeader>` | Canonical page title, optional badge, concise subtitle, and right-aligned action cluster. | One `<h1>` per workspace; never stack promotional banners above it. |
| `<SectionHeader>` | Sub-section heading with optional icon, metadata badge, and right action. | Use `text-base font-semibold` (not oversized uppercase mono banners). |
| `<SectionCard>` / `<Card>` | Primary content container (`bg-slate-900 border border-slate-800 rounded-xl`). | Supports `density="compact" \| "standard" \| "expanded"` and `interactive` hover state. Never use `rounded-2xl` on inline cards. |
| `<ResponsiveGrid>` | Standardized responsive grid (`cols={2 \| 3 \| 4 \| 5}`). | Enforces consistent `gap-4` / `gap-6` across viewports. |
| `<FilterToolbar>` | Horizontal filter/search control bar with `flex-wrap`. | Wrap filter selects, search inputs, and segmented controls cleanly on narrow viewports. |
| `<ChartCard>` | Dedicated container for SVG/CSS analytical visualizations. | Pairs title, subtitle, optional legend/controls, and chart canvas inside a unified `rounded-xl` surface. |
| `<DataTableContainer>` | Scroll-safe table wrapper (`overflow-x-auto rounded-xl border border-slate-800`). | Mandatory around every `<table>` to prevent horizontal page overflow. |

---

## 2. Buttons & Interactive Controls

### `<Button>`
- **Variants:** `primary`, `secondary`, `tertiary`, `outline`, `ghost`, `destructive`, `icon`.
- **Sizes:** `sm`, `md`, `lg`, `icon`.
- **Props:** `leftIcon`, `rightIcon`, `isLoading` (automatically renders spinner and disables button), full native button attributes.
- **Hierarchy Rule:** At most **one** `primary` CTA per header or dialog footer. Secondary actions use `secondary` or `outline`; inline row controls use `tertiary` or `ghost`; irreversible mutations use `destructive`.

### `<IconButton>`
- Mandatory `aria-label` prop enforced at the TypeScript level—preventing inaccessible unlabelled icon buttons.
- Variants: `default`, `ghost`, `destructive`. Sizes: `sm` (`h-8 w-8`), `md` (`h-9 w-9`).

### `<SegmentedControl>` & `<Tabs>`
- `<SegmentedControl>`: Compact mutually exclusive filter switcher (e.g., timeframe or view mode).
- `<Tabs>`: Accessible `role="tablist"` / `role="tab"` / `aria-selected` horizontal navigation strip accepting `items`, `activeId`, `onChange`, and `ariaLabel`, with optional icons and count badges.
- **Nesting Rule:** Never stack two horizontal tab bars directly on top of each other. For multi-section administration consoles (like System Diagnostics), pair a vertical left rail (`DiagnosticsNavigation`) with clean card content.

---

## 3. Form Primitives

| Component | Semantics & Features |
| :--- | :--- |
| `<FormField>` | Associates `<label htmlFor>`, required asterisk, helper text (`aria-describedby`), and error message (`role="alert"`). |
| `<Input>` | Consistent `h-9` text input with `focus-visible:ring-2 focus-visible:ring-indigo-500`, optional `leftIcon`, and `invalid` border state. |
| `<Textarea>` | Multi-line text input matching `<Input>` border, radius (`rounded-lg`), and focus tokens. |
| `<SelectControl>` | Styled `<select>` with integrated chevron and optional prefix icon. |
| `<Checkbox>` | Accessible checkbox row with label, optional description, and keyboard focus ring. |
| `<Switch>` | Accessible `role="switch"` with `aria-checked`, smooth thumb transition, and clear text label. |

---

## 4. Badges, Statuses & Metrics

- **`<SemanticBadge>` / `<Badge>`:** Compact inline metadata tags (`verified`, `review`, `warning`, `error`, `info`, `neutral`, `primary`). Keep text concise (1–3 words).
- **`<StatusIndicator status={OperationalStatus} />`:** Authoritative indicator for all 13 operational states (`active`, `operational`, `healthy`, `completed`, `pending`, `running`, `paused`, `disabled`, `warning`, `degraded`, `failed`, `critical`, `unknown`). Always pairs a semantic icon with human-readable text (`running` spins; `healthy` and `active` remain calm and static).
- **`<MetricCard>` / `<StatCard>`:** Uniform KPI display featuring uppercase 11px label, `tabular-nums` primary value, optional trend/subtext, and subtle icon well.
- **`<CopyableIdentifier>` (`src/components/common/CopyableIdentifier.tsx`):** Monospace ID/SHA/hash chip with click-to-copy feedback and truncation tooltip.

---

## 5. Overlays, Dialogs & Feedback States

- **`<Modal>`:** Centered dialog (`rounded-2xl`, `max-h-[90vh]`, internal scroll body) with `role="dialog"`, `aria-modal="true"`, `aria-labelledby`, Escape key dismissal, backdrop click dismissal, and accessible Close button (`aria-label="Close dialog"`).
- **`<ConfirmationDialog>`:** Composes `<Modal>` for destructive or high-impact actions (`destructive?: boolean`, `isProcessing?: boolean`), with clear title, consequence description, Cancel button, and explicit Confirm button with loading lock.
- **`<EmptyStateCard>`:** Centered neutral empty state with icon, concise title, explanatory description, and optional primary recovery CTA.
- **`<ErrorStateCard>`:** `role="alert"` error container with diagnostic message and optional Retry action.
- **`<LoadingSkeleton>`:** `aria-busy="true"` shimmer skeleton supporting `variant="card" | "table" | "metrics"`. (Legitimate use of `animate-pulse`.)
- **`<PaginationBar>`:** Unified table/feed pagination footer showing item range (`Showing X–Y of Z`), page indicator, and Previous/Next controls.
- **`<RestrictedAccessView>` (`src/components/common/RestrictedAccessView.tsx`):** Standard administrator-only access guard for protected routes.
- **`<ToastContainer>` (`src/components/layout/ToastContainer.tsx`):** Live region (`aria-live="polite"`) transient notifications with explicit dismiss buttons (`aria-label="Dismiss notification"`).
