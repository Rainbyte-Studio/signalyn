# Signalyn Design Tokens Specification (v1.0)

**Sources of Truth:**
- CSS Custom Properties & Dual-Theme Calibration: `src/index.css`
- TypeScript Token Registry: `src/styles/designTokens.ts`
- Runtime Theme Provider: `src/context/ThemeContext.tsx`
- Pre-Paint Theme Bootstrap: `index.html`

---

## 1. Dual-Theme Architecture

Signalyn uses **Tailwind CSS v4** with class/attribute-driven dark mode:

```css
@import "tailwindcss";
@custom-variant dark (&:where(.dark, .dark *));
```

1. **Default Theme:** `dark` (`<html class="dark" data-theme="dark">`).
2. **Persistence:** `localStorage.getItem('signalyn_theme')` (`'dark' | 'light'`).
3. **Zero-FOUC Initialization:** Inline pre-paint script in `index.html` applies `.dark` and `data-theme` before React mounts.
4. **Zero-`!important` Light Calibration:** In `src/index.css`, `html[data-theme="light"]` remaps Tailwind v4 native `--color-slate-*` and semantic accent/status `--color-*-300/400/950` variables so every workspace automatically achieves WCAG AA Light-mode contrast while keeping button foreground contrast crisp (`#ffffff` on `bg-indigo-600`, `bg-emerald-600`, `bg-rose-600`).
5. **User Controls:** Available in both the global Header Account Menu (`Header.tsx`) and General Settings (`SettingsView.tsx` → *Appearance & Theme*).

---

## 2. Semantic Color Tokens (`THEME_TOKENS` & CSS Variables)

| Token Role | CSS Custom Property | Dark Mode Value | Light Mode Value |
| :--- | :--- | :--- | :--- |
| App Background | `--ds-bg-app` | `#020617` (`slate-950`) | `#f8fafc` |
| Workspace Canvas | `--ds-bg-workspace` | `#020617` | `#f1f5f9` |
| Surface Primary (Card) | `--ds-surface-primary` | `#0f172a` (`slate-900`) | `#ffffff` |
| Surface Secondary (Nested) | `--ds-surface-secondary` | `#1e293b` (`slate-800`) | `#f8fafc` |
| Surface Elevated (Modal/Popover) | `--ds-surface-elevated` | `#1e293b` | `#ffffff` |
| Surface Subtle / Hover | `--ds-surface-hover` | `#1e293b` | `#e2e8f0` |
| Surface Selected | `--ds-surface-selected` | `rgba(99, 102, 241, 0.14)` | `rgba(79, 70, 229, 0.10)` |
| Border Default | `--ds-border-default` | `#1e293b` (`slate-800`) | `#cbd5e1` |
| Border Subtle | `--ds-border-subtle` | `rgba(30, 41, 59, 0.6)` | `#e2e8f0` |
| Border Strong | `--ds-border-strong` | `#334155` (`slate-700`) | `#94a3b8` |
| Focus Ring | `--ds-focus-ring` | `#6366f1` (`indigo-500`) | `#4f46e5` (`indigo-600`) |
| Text Primary | `--ds-text-primary` | `#f8fafc` | `#0f172a` |
| Text Secondary | `--ds-text-secondary` | `#cbd5e1` | `#334155` |
| Text Muted | `--ds-text-muted` | `#94a3b8` | `#475569` |
| Text Subtle | `--ds-text-subtle` | `#64748b` | `#64748b` |
| Brand Accent Primary | `--ds-accent-primary` | `#4f46e5` | `#4f46e5` |
| Brand Accent Hover | `--ds-accent-hover` | `#6366f1` | `#4338ca` |
| Brand Accent Text | `--ds-accent-text` | `#818cf8` | `#4338ca` |

### Status Tokens
Each status family defines `-bg`, `-border`, and `-text` custom properties (`--ds-status-{success|warning|error|info|neutral}-*`) calibrated independently for Dark and Light themes.

---

## 3. Operational Status Registry (`OPERATIONAL_STATUS_MAP`)

Defined in `src/styles/designTokens.ts` and rendered via `<StatusIndicator>` in `src/components/common/DesignSystem.tsx`:

| Operational State | Tone | Label | Semantics |
| :--- | :--- | :--- | :--- |
| `active` | `success` | Active | Resource is enabled and operating normally |
| `operational` | `success` | Operational | Subsystem verified functional |
| `healthy` | `success` | Healthy | All health checks passing (static icon, never pulsing) |
| `completed` | `success` | Completed | Job or pipeline run finished cleanly |
| `pending` | `warning` | Pending | Queued or awaiting processing / review |
| `running` | `info` | Running | Active in-flight execution (uses `animate-spin` loader) |
| `paused` | `neutral` | Paused | Deliberately suspended by operator |
| `disabled` | `neutral` | Disabled | Turned off in configuration |
| `warning` | `warning` | Warning | Non-fatal anomaly or threshold approached |
| `degraded` | `warning` | Degraded | Partial capability loss or fallback mode |
| `failed` | `error` | Failed | Operation terminated with error |
| `critical` | `error` | Critical | High-severity incident requiring immediate attention |
| `unknown` | `neutral` | Unknown | Telemetry unavailable or unverified |

---

## 4. Chart & Visualization Palette (`CHART_SERIES_TOKENS`)

Components MUST reference `CHART_SERIES_TOKENS` (backed by `--ds-chart-series-1..6`, `--ds-chart-grid`, `--ds-chart-axis`) rather than raw hex strings:

| Token Key | CSS Variable | Dark Hex | Light Hex | Primary Domain Mapping |
| :--- | :--- | :--- | :--- | :--- |
| `smartphones` | `var(--ds-chart-series-1)` | `#6366f1` | `#4f46e5` | Smartphones / Primary Brand |
| `wearables` | `var(--ds-chart-series-2)` | `#06b6d4` | `#0891b2` | Wearables / Secondary Series |
| `audio` | `var(--ds-chart-series-3)` | `#10b981` | `#059669` | Audio / Positive Trend |
| `tablets` | `var(--ds-chart-series-4)` | `#a855f7` | `#7c3aed` | Tablets / Tertiary Series |
| `amberAccent` | `var(--ds-chart-series-5)` | `#f59e0b` | `#d97706` | Warnings / Price Spread |
| `criticalAccent` | `var(--ds-chart-series-6)` | `#f43f5e` | `#e11d48` | Critical / Negative Sentiment |
| `gridLine` | `var(--ds-chart-grid)` | `rgba(51, 65, 85, 0.55)` | `rgba(148, 163, 184, 0.45)` | Chart gridlines |
| `axisText` | `var(--ds-chart-axis)` | `#94a3b8` | `#475569` | Axis labels |

---

## 5. Spacing, Radii, Typography & Layout Tokens

### 4px Spacing Scale (`DESIGN_TOKENS.spacingScalePx`)
`4` (`1`), `8` (`2`), `12` (`3`), `16` (`4`), `20` (`5`), `24` (`6`), `32` (`8`), `40` (`10`), `48` (`12`), `64` (`16`) — mirrored as `--ds-space-1` through `--ds-space-16` in `src/index.css`.

### Radius Scale (`DESIGN_TOKENS.radius`)
- `card`: `rounded-xl` (`12px`)
- `modal`: `rounded-2xl` (`16px`)
- `control`: `rounded-lg` (`8px`)
- `badge`: `rounded` (`4px`)
- `pill`: `rounded-full` (reserved strictly for circular avatars, icon wells, and toggle switches)

### Workspace Layout Tiers (`DESIGN_TOKENS.layout`)
- `contentWidth.reading`: `max-w-5xl`
- `contentWidth.standard`: `max-w-7xl`
- `contentWidth.wide`: `max-w-[1600px]`
- `wideWorkspaces`: `['analytics', 'retail-prices', 'service', 'voc', 'sources', 'backfill', 'reviews', 'stories', 'system-diagnostics']`
