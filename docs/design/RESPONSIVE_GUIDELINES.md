# Signalyn Responsive & Viewport Guidelines (v1.0)

Signalyn must remain readable, navigable, and free of unintended horizontal page overflow across viewports from **360px (compact mobile)** through **2560px (ultrawide desktop monitors)**.

---

## 1. Breakpoint Matrix

| Tier | Viewport Width | Tailwind Prefix | Shell & Layout Behavior |
| :--- | :--- | :--- | :--- |
| **Compact Mobile** | `360px – 639px` | Base (unprefixed) | Sidebar collapsed to slide-over drawer (`lg:hidden` toggle). Single-column KPI/card stacks (`grid-cols-1`). Workspace padding `p-4`. Header actions collapse secondary text labels cleanly. |
| **Large Mobile / Phablet** | `640px – 767px` | `sm:` | 2-column KPI grids (`sm:grid-cols-2`), horizontal filter wrapping (`flex-wrap`), workspace padding `sm:p-6`. |
| **Tablet** | `768px – 1023px` | `md:` | 2–3 column card grids (`md:grid-cols-2`, `md:grid-cols-3`), sidebar remains slide-over drawer to preserve content width for tables and charts. |
| **Laptop / Standard Desktop** | `1024px – 1279px` | `lg:` | Persistent left sidebar (`w-64`, `256px`). Secondary rails (e.g., System Diagnostics navigation) render beside main panel (`lg:grid-cols-[240px_1fr]`). |
| **Wide Desktop** | `1280px – 1535px` | `xl:` | Full 4–5 column metric grids; dense analytical tables render without cramped wrapping. |
| **Ultrawide** | `1536px – 2560px+` | `2xl:` | Centered max-width containers (`max-w-7xl` standard / `max-w-[1600px]` dense operational) prevent excessive line lengths and visual sprawl. |

---

## 2. Workspace Max-Width Policy (`App.tsx` & `DESIGN_TOKENS.layout`)

- **Standard Workspaces (`max-w-7xl`, `1280px`):** Overview, Intelligence Feed, Companies, Products, Competitors, Trends, Settings, Daily Brief. Keeps prose and editorial cards at optimal scanning density on 1440p/4K screens.
- **Wide Operational & Analytical Workspaces (`max-w-[1600px]`):** Analytics, Retail Prices, Service Intelligence, Voice of Customer, Sources, Historical Backfill, Entity Review, Stories, System Diagnostics. Provides breathing room for multi-column tables, comparative matrices, and dual-pane consoles.

---

## 3. Navigation Collapse & Drawer Rules

1. **Primary Sidebar (`Sidebar.tsx`):**
   - Desktop (`>= 1024px`): Fixed `w-64` persistent rail with independent vertical scrolling (`overflow-y-auto`).
   - Tablet & Mobile (`< 1024px`): Off-canvas slide-over drawer with dimmed backdrop, Escape/backdrop dismissal, and auto-close on route selection.
2. **Secondary Navigation (`DiagnosticsNavigation.tsx`, Settings tabs):**
   - **System Diagnostics:** Collapses from a `240px` vertical desktop rail into a clean horizontal scrollable section switcher on `< 1024px`.
   - **Settings Section Tabs:** Horizontal `role="tablist"` with `overflow-x-auto` and `whitespace-nowrap` so tabs never awkwardly stack mid-word.
3. **Top Header (`Header.tsx`):**
   - Sticky `h-16` (`64px`) across all breakpoints (`DESIGN_TOKENS.header.height`).
   - Primary target badge and user identity text truncate cleanly (`truncate max-w-[100px]`) without pushing Account Menu off-screen at `360px`.

---

## 4. Tables, Charts, Toolbars & Modals

- **Data Tables:** Every `<table>` MUST be enclosed in `<DataTableContainer>` (`overflow-x-auto`) with `min-w-full`. Never allow a table to expand `document.body` width.
- **Filter Toolbars:** Use `<FilterToolbar>` (`flex flex-wrap items-center gap-2.5`). Avoid fixed pixel widths on search inputs (`w-full sm:w-64` instead of `w-[320px]`).
- **Charts & Visualizations:** Custom SVG/CSS bar charts scale fluidly (`w-full`) inside `<ChartCard>` containers; long category or brand labels truncate with `min-w-0 truncate` inside flex rows.
- **Modals & Dialogs:** Always apply `p-4` outer viewport padding, `w-full max-w-*` width cap, and `max-h-[90vh] flex flex-col overflow-hidden` with `overflow-y-auto` on the modal body so actions in the footer remain reachable on short viewports (`640px`–`768px` height).
- **Touch & Pointer Targets:** Primary navigation links enforce `min-h-[36px]`; buttons enforce `min-h-[32px]` (`sm`) to `min-h-[36px]` (`md`); icon buttons enforce at least `32px × 32px`.
