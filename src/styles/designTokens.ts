/**
 * Signalyn Design Constitution v1.0 — Centralized Design System Tokens
 *
 * Single authoritative token registry defining semantic colors (Light & Dark),
 * 4px-based spacing scale, layout container widths, typography hierarchy,
 * border radii, button variants, semantic operational statuses, and chart series.
 */

export interface ThemeTokenPalette {
  bgApp: string;
  bgWorkspace: string;
  surfacePrimary: string;
  surfaceSecondary: string;
  surfaceElevated: string;
  surfaceHover: string;
  surfaceSelected: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  textDisabled: string;
  accentPrimary: string;
  accentPrimaryHover: string;
  borderDefault: string;
  borderStrong: string;
  divider: string;
  focusIndicator: string;
  statusSuccess: string;
  statusWarning: string;
  statusError: string;
  statusInfo: string;
  statusNeutral: string;
  chartSeries: readonly [string, string, string, string, string, string];
  overlayBg: string;
  shadowSm: string;
  shadowMd: string;
  shadowLg: string;
}

export const THEME_TOKENS: Record<'light' | 'dark', ThemeTokenPalette> = {
  light: {
    bgApp: '#f8fafc',
    bgWorkspace: '#f1f5f9',
    surfacePrimary: '#ffffff',
    surfaceSecondary: '#f8fafc',
    surfaceElevated: '#ffffff',
    surfaceHover: '#f1f5f9',
    surfaceSelected: '#eef2ff',
    textPrimary: '#0f172a',
    textSecondary: '#334155',
    textMuted: '#475569',
    textDisabled: '#64748b',
    accentPrimary: '#4f46e5',
    accentPrimaryHover: '#4338ca',
    borderDefault: '#e2e8f0',
    borderStrong: '#cbd5e1',
    divider: '#e2e8f0',
    focusIndicator: 'rgba(79, 70, 229, 0.45)',
    statusSuccess: '#047857',
    statusWarning: '#b45309',
    statusError: '#be123c',
    statusInfo: '#0369a1',
    statusNeutral: '#475569',
    chartSeries: ['#4f46e5', '#0891b2', '#059669', '#7c3aed', '#d97706', '#e11d48'],
    overlayBg: 'rgba(15, 23, 42, 0.45)',
    shadowSm: '0 1px 2px 0 rgba(15, 23, 42, 0.05)',
    shadowMd: '0 4px 12px -2px rgba(15, 23, 42, 0.08)',
    shadowLg: '0 16px 32px -8px rgba(15, 23, 42, 0.14)',
  },
  dark: {
    bgApp: '#020617',
    bgWorkspace: '#020617',
    surfacePrimary: '#0f172a',
    surfaceSecondary: '#0b1220',
    surfaceElevated: '#1e293b',
    surfaceHover: 'rgba(30, 41, 59, 0.8)',
    surfaceSelected: 'rgba(79, 70, 229, 0.16)',
    textPrimary: '#f1f5f9',
    textSecondary: '#cbd5e1',
    textMuted: '#94a3b8',
    textDisabled: '#64748b',
    accentPrimary: '#4f46e5',
    accentPrimaryHover: '#6366f1',
    borderDefault: '#1e293b',
    borderStrong: '#334155',
    divider: 'rgba(30, 41, 59, 0.85)',
    focusIndicator: 'rgba(99, 102, 241, 0.75)',
    statusSuccess: '#34d399',
    statusWarning: '#fcd34d',
    statusError: '#fb7185',
    statusInfo: '#38bdf8',
    statusNeutral: '#cbd5e1',
    chartSeries: ['#6366f1', '#06b6d4', '#10b981', '#a855f7', '#f59e0b', '#f43f5e'],
    overlayBg: 'rgba(2, 6, 23, 0.72)',
    shadowSm: '0 1px 2px 0 rgba(0, 0, 0, 0.35)',
    shadowMd: '0 8px 20px -4px rgba(0, 0, 0, 0.45)',
    shadowLg: '0 20px 40px -12px rgba(0, 0, 0, 0.65)',
  },
} as const;

/**
 * Centralized Data Visualization Series Tokens (Theme-Responsive via CSS Variables)
 */
export const CHART_SERIES_TOKENS = {
  smartphones: 'var(--ds-chart-series-1)',
  wearables: 'var(--ds-chart-series-2)',
  audio: 'var(--ds-chart-series-3)',
  tablets: 'var(--ds-chart-series-4)',
  amberAccent: 'var(--ds-chart-series-5)',
  criticalAccent: 'var(--ds-chart-series-6)',
  ordered: [
    'var(--ds-chart-series-1)',
    'var(--ds-chart-series-2)',
    'var(--ds-chart-series-3)',
    'var(--ds-chart-series-4)',
    'var(--ds-chart-series-5)',
    'var(--ds-chart-series-6)',
  ] as const,
  gridLine: 'var(--ds-chart-grid)',
  axisText: 'var(--ds-chart-axis)',
} as const;

export const DESIGN_TOKENS = {
  colors: {
    background: {
      app: 'bg-slate-950',
      workspace: 'bg-[var(--ds-bg-workspace)]',
      surfacePrimary: 'bg-slate-900',
      surfaceSecondary: 'bg-[var(--ds-surface-secondary)]',
      surfaceElevated: 'bg-slate-800/90',
      surfaceSubtle: 'bg-slate-900/60',
      surfaceInteractiveHover: 'hover:bg-slate-800/80',
      surfaceSelected: 'bg-[var(--ds-surface-selected)]',
    },
    text: {
      primary: 'text-slate-100',
      secondary: 'text-slate-300',
      muted: 'text-slate-400',
      disabled: 'text-slate-500',
    },
    border: {
      default: 'border-slate-800',
      subtle: 'border-slate-800/80',
      strong: 'border-slate-700',
      divider: 'divide-slate-800/80',
      focus: 'focus-visible:ring-2 focus-visible:ring-indigo-500/80 focus-visible:outline-none',
    },
    semantic: {
      primaryAction: {
        bg: 'bg-indigo-600 hover:bg-indigo-500',
        text: 'text-indigo-400',
        border: 'border-indigo-500/40',
        subtleBg: 'bg-indigo-500/10',
      },
      verifiedSuccess: {
        bg: 'bg-emerald-600 hover:bg-emerald-500',
        text: 'text-emerald-400',
        border: 'border-emerald-500/30',
        subtleBg: 'bg-emerald-500/10',
      },
      warningReview: {
        bg: 'bg-amber-600 hover:bg-amber-500',
        text: 'text-amber-300',
        border: 'border-amber-500/30',
        subtleBg: 'bg-amber-500/10',
      },
      criticalError: {
        bg: 'bg-rose-600 hover:bg-rose-500',
        text: 'text-rose-400',
        border: 'border-rose-500/30',
        subtleBg: 'bg-rose-500/10',
      },
      informationalLikely: {
        bg: 'bg-sky-600 hover:bg-sky-500',
        text: 'text-sky-400',
        border: 'border-sky-500/30',
        subtleBg: 'bg-sky-500/10',
      },
      neutralInactive: {
        bg: 'bg-slate-800 hover:bg-slate-700',
        text: 'text-slate-400',
        border: 'border-slate-700',
        subtleBg: 'bg-slate-800/70',
      },
    },
  },

  /**
   * Authoritative 4px Spacing Scale (4px to 64px)
   */
  spacingScalePx: {
    4: '1',   // 4px  (0.25rem)
    8: '2',   // 8px  (0.5rem)
    12: '3',  // 12px (0.75rem)
    16: '4',  // 16px (1rem)
    20: '5',  // 20px (1.25rem)
    24: '6',  // 24px (1.5rem)
    32: '8',  // 32px (2rem)
    40: '10', // 40px (2.5rem)
    48: '12', // 48px (3rem)
    64: '16', // 64px (4rem)
  },

  /**
   * Workspace Layout & Responsive Width Tiers
   */
  layout: {
    workspacePadding: 'p-4 md:p-6 lg:p-8',
    sectionGap: 'space-y-6',
    contentWidth: {
      reading: 'max-w-5xl',
      standard: 'max-w-7xl',
      wide: 'max-w-[1600px]',
    },
    wideWorkspaces: [
      'analytics',
      'retail-prices',
      'service',
      'voc',
      'sources',
      'backfill',
      'reviews',
      'stories',
      'system-diagnostics',
    ] as const,
  },

  /**
   * Standardized Border Radius Tokens
   */
  radius: {
    badge: 'rounded',          // 4px-6px for compact semantic badges
    control: 'rounded-lg',     // 8px for buttons, inputs, selects
    card: 'rounded-xl',        // 12px for standard cards, panels, tables
    modal: 'rounded-2xl',      // 16px for dialogs and elevated overlays
  },

  /**
   * Standardized Typography Scale (Design Constitution v1.0)
   */
  typography: {
    workspaceTitle: 'text-xl sm:text-2xl font-semibold text-slate-100 tracking-tight',
    pageTitle: 'text-xl sm:text-2xl font-bold text-slate-100 tracking-tight',
    sectionHeader: 'text-base font-semibold text-slate-100 tracking-tight',
    cardTitle: 'text-sm font-semibold text-slate-100 tracking-tight',
    kpiDisplayLarge: 'text-2xl md:text-3xl font-bold font-mono tabular-nums tracking-tight',
    kpiDisplayMedium: 'text-xl md:text-2xl font-bold font-mono tabular-nums tracking-tight',
    bodyPrimary: 'text-sm text-slate-200 leading-relaxed',
    bodySecondary: 'text-xs text-slate-400 leading-relaxed',
    formLabel: 'text-xs font-medium text-slate-200',
    tableHeader: 'text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-400',
    tableCell: 'text-xs text-slate-200',
    tableCellNumeric: 'text-xs font-mono tabular-nums text-slate-200 text-right',
    captionMetadata: 'text-[11px] font-mono tabular-nums text-slate-400',
    technicalIdentifier: 'text-xs font-mono tabular-nums text-slate-200',
    badgeLabel: 'text-[10px] font-mono font-semibold uppercase tracking-wider',
  },

  /**
   * Card Density Variants
   */
  cardPadding: {
    compact: 'p-4',
    standard: 'p-5',
    expanded: 'p-6',
  },

  /**
   * Table Row Density Modes
   */
  tableDensity: {
    compact: 'px-3 py-2 text-xs',
    comfortable: 'px-4 py-3 text-xs',
  },

  /**
   * Global Header Specification Tokens (UI P2.2.1)
   */
  header: {
    height: 'h-16 min-h-[64px] max-h-[64px] shrink-0',
    container:
      'h-16 min-h-[64px] max-h-[64px] shrink-0 bg-slate-950/85 backdrop-blur-md border-b border-slate-800/80 px-4 md:px-6 flex items-center justify-between gap-3 sticky top-0 z-30',
    title: 'text-[15px] font-semibold text-slate-100 tracking-tight leading-tight truncate',
    subtitle: 'text-[11px] font-mono tabular-nums text-slate-400 leading-tight truncate hidden sm:block',
    controlHeight: 'h-8',
  },
} as const;

export type CardDensityVariant = keyof typeof DESIGN_TOKENS.cardPadding;

export type ButtonVariant =
  | 'primary'
  | 'secondary'
  | 'tertiary'
  | 'outline'
  | 'ghost'
  | 'destructive'
  | 'icon';

export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon';

export type SemanticStatusVariant =
  | 'verified'
  | 'likely'
  | 'review'
  | 'pending'
  | 'active'
  | 'unavailable'
  | 'error'
  | 'info'
  | 'neutral';

export type OperationalStatus =
  | 'active'
  | 'operational'
  | 'healthy'
  | 'completed'
  | 'pending'
  | 'running'
  | 'paused'
  | 'disabled'
  | 'warning'
  | 'degraded'
  | 'failed'
  | 'critical'
  | 'unknown';

export interface OperationalStatusConfig {
  label: string;
  semanticVariant: SemanticStatusVariant;
  tone: 'positive' | 'info' | 'warning' | 'critical' | 'neutral';
  iconType: 'check' | 'activity' | 'clock' | 'pause' | 'alert' | 'error' | 'help';
  textClass: string;
  surfaceClass: string;
}

export const OPERATIONAL_STATUS_MAP: Record<OperationalStatus, OperationalStatusConfig> = {
  active: {
    label: 'Active',
    semanticVariant: 'active',
    tone: 'positive',
    iconType: 'check',
    textClass: 'text-emerald-400',
    surfaceClass: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30',
  },
  operational: {
    label: 'Operational',
    semanticVariant: 'active',
    tone: 'positive',
    iconType: 'check',
    textClass: 'text-emerald-400',
    surfaceClass: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30',
  },
  healthy: {
    label: 'Healthy',
    semanticVariant: 'verified',
    tone: 'positive',
    iconType: 'check',
    textClass: 'text-emerald-400',
    surfaceClass: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30',
  },
  completed: {
    label: 'Completed',
    semanticVariant: 'verified',
    tone: 'positive',
    iconType: 'check',
    textClass: 'text-emerald-400',
    surfaceClass: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30',
  },
  pending: {
    label: 'Pending',
    semanticVariant: 'pending',
    tone: 'warning',
    iconType: 'clock',
    textClass: 'text-amber-300',
    surfaceClass: 'bg-amber-500/10 text-amber-300 border border-amber-500/30',
  },
  running: {
    label: 'Running',
    semanticVariant: 'info',
    tone: 'info',
    iconType: 'activity',
    textClass: 'text-sky-400',
    surfaceClass: 'bg-sky-500/10 text-sky-300 border border-sky-500/30',
  },
  paused: {
    label: 'Paused',
    semanticVariant: 'neutral',
    tone: 'neutral',
    iconType: 'pause',
    textClass: 'text-slate-300',
    surfaceClass: 'bg-slate-800/80 text-slate-300 border border-slate-700',
  },
  disabled: {
    label: 'Disabled',
    semanticVariant: 'unavailable',
    tone: 'neutral',
    iconType: 'pause',
    textClass: 'text-slate-400',
    surfaceClass: 'bg-slate-800/90 text-slate-400 border border-slate-700',
  },
  warning: {
    label: 'Warning',
    semanticVariant: 'review',
    tone: 'warning',
    iconType: 'alert',
    textClass: 'text-amber-300',
    surfaceClass: 'bg-amber-500/10 text-amber-300 border border-amber-500/30',
  },
  degraded: {
    label: 'Degraded',
    semanticVariant: 'review',
    tone: 'warning',
    iconType: 'alert',
    textClass: 'text-amber-300',
    surfaceClass: 'bg-amber-500/10 text-amber-300 border border-amber-500/30',
  },
  failed: {
    label: 'Failed',
    semanticVariant: 'error',
    tone: 'critical',
    iconType: 'error',
    textClass: 'text-rose-400',
    surfaceClass: 'bg-rose-500/10 text-rose-300 border border-rose-500/30',
  },
  critical: {
    label: 'Critical',
    semanticVariant: 'error',
    tone: 'critical',
    iconType: 'error',
    textClass: 'text-rose-400',
    surfaceClass: 'bg-rose-500/10 text-rose-300 border border-rose-500/30',
  },
  unknown: {
    label: 'Unknown',
    semanticVariant: 'unavailable',
    tone: 'neutral',
    iconType: 'help',
    textClass: 'text-slate-400',
    surfaceClass: 'bg-slate-800/90 text-slate-400 border border-slate-700',
  },
};

export const SEMANTIC_BADGE_STYLES: Record<
  SemanticStatusVariant,
  { defaultLabel: string; className: string }
> = {
  verified: {
    defaultLabel: 'Verified',
    className: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30',
  },
  likely: {
    defaultLabel: 'Likely',
    className: 'bg-sky-500/10 text-sky-300 border border-sky-500/30',
  },
  review: {
    defaultLabel: 'Requires Review',
    className: 'bg-amber-500/10 text-amber-300 border border-amber-500/30',
  },
  pending: {
    defaultLabel: 'Pending',
    className: 'bg-amber-500/10 text-amber-300 border border-amber-500/30',
  },
  active: {
    defaultLabel: 'Active',
    className: 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30',
  },
  unavailable: {
    defaultLabel: 'Unavailable',
    className: 'bg-slate-800/90 text-slate-400 border border-slate-700',
  },
  error: {
    defaultLabel: 'Error',
    className: 'bg-rose-500/10 text-rose-300 border border-rose-500/30',
  },
  info: {
    defaultLabel: 'Info',
    className: 'bg-indigo-500/10 text-indigo-300 border border-indigo-500/30',
  },
  neutral: {
    defaultLabel: 'Neutral',
    className: 'bg-slate-800/80 text-slate-300 border border-slate-700/80',
  },
};
