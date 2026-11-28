import { describe, it, expect, beforeEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';
import {
  THEME_TOKENS,
  CHART_SERIES_TOKENS,
  DESIGN_TOKENS,
  OPERATIONAL_STATUS_MAP,
  OperationalStatus,
} from '../src/styles/designTokens';
import {
  SIGNALYN_THEME_STORAGE_KEY,
  readStoredTheme,
  applyThemeToDocument,
} from '../src/context/ThemeContext';
import {
  WorkspaceHeader,
  Badge,
  Card,
  Button,
  IconButton,
  StatusIndicator,
  FormField,
  Input,
  Textarea,
  Checkbox,
  Switch,
  Tabs,
  Modal,
  ConfirmationDialog,
  ErrorStateCard,
  LoadingSkeleton,
  PaginationBar,
} from '../src/components/common/DesignSystem';

const ROOT = process.cwd();

function readFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

describe('Signalyn Design Constitution v1.0 — Tokens & Theme Architecture', () => {
  it('defines complete Light and Dark semantic palettes in THEME_TOKENS', () => {
    for (const mode of ['light', 'dark'] as const) {
      const palette = THEME_TOKENS[mode];
      expect(palette.bgApp).toBeTruthy();
      expect(palette.bgWorkspace).toBeTruthy();
      expect(palette.surfacePrimary).toBeTruthy();
      expect(palette.surfaceSecondary).toBeTruthy();
      expect(palette.surfaceElevated).toBeTruthy();
      expect(palette.textPrimary).toBeTruthy();
      expect(palette.textSecondary).toBeTruthy();
      expect(palette.textMuted).toBeTruthy();
      expect(palette.accentPrimary).toBeTruthy();
      expect(palette.borderDefault).toBeTruthy();
      expect(palette.statusSuccess).toBeTruthy();
      expect(palette.statusWarning).toBeTruthy();
      expect(palette.statusError).toBeTruthy();
      expect(palette.statusInfo).toBeTruthy();
      expect(palette.chartSeries).toHaveLength(6);
    }
    expect(THEME_TOKENS.light.bgApp).not.toBe(THEME_TOKENS.dark.bgApp);
    expect(THEME_TOKENS.light.textPrimary).not.toBe(THEME_TOKENS.dark.textPrimary);
  });

  it('configures Tailwind v4 @custom-variant dark and Light/Dark CSS tokens without !important hacks', () => {
    const css = readFile('src/index.css');
    expect(css).toContain('@custom-variant dark (&:where(.dark, .dark *));');
    expect(css).toContain('[data-theme="light"]');
    expect(css).toContain('[data-theme="dark"]');
    expect(css).toContain('--ds-bg-app:');
    expect(css).toContain('--ds-chart-series-1:');
    expect(css).toContain('--ds-space-16:');
    const themeSection = css
      .split('@media (prefers-reduced-motion: reduce)')[0]
      .replace(/\/\*[\s\S]*?\*\//g, '');
    expect(themeSection).not.toContain('!important');
  });

  it('bootstraps stored theme pre-paint in index.html to prevent FOUC', () => {
    const html = readFile('index.html');
    expect(html).toContain('data-theme="dark"');
    expect(html).toContain(SIGNALYN_THEME_STORAGE_KEY);
  });

  it('covers complete 4px spacing scale (4px–64px), CHART_SERIES_TOKENS, and layout width tiers', () => {
    expect(DESIGN_TOKENS.spacingScalePx[4]).toBe('1');
    expect(DESIGN_TOKENS.spacingScalePx[16]).toBe('4');
    expect(DESIGN_TOKENS.spacingScalePx[24]).toBe('6');
    expect(DESIGN_TOKENS.spacingScalePx[48]).toBe('12');
    expect(DESIGN_TOKENS.spacingScalePx[64]).toBe('16');

    expect(CHART_SERIES_TOKENS.ordered).toHaveLength(6);
    expect(CHART_SERIES_TOKENS.smartphones).toBe('var(--ds-chart-series-1)');
    expect(CHART_SERIES_TOKENS.wearables).toBe('var(--ds-chart-series-2)');
    expect(CHART_SERIES_TOKENS.audio).toBe('var(--ds-chart-series-3)');
    expect(CHART_SERIES_TOKENS.tablets).toBe('var(--ds-chart-series-4)');

    expect(DESIGN_TOKENS.layout.contentWidth.standard).toBe('max-w-7xl');
    expect(DESIGN_TOKENS.layout.contentWidth.wide).toBe('max-w-[1600px]');
    expect(DESIGN_TOKENS.layout.wideWorkspaces).toContain('analytics');
    expect(DESIGN_TOKENS.layout.wideWorkspaces).toContain('system-diagnostics');
  });

  it('maps all 13 canonical operational statuses with non-color-only iconType & labels', () => {
    const expectedStatuses: OperationalStatus[] = [
      'active',
      'operational',
      'healthy',
      'completed',
      'pending',
      'running',
      'paused',
      'disabled',
      'warning',
      'degraded',
      'failed',
      'critical',
      'unknown',
    ];
    expect(Object.keys(OPERATIONAL_STATUS_MAP).sort()).toEqual([...expectedStatuses].sort());
    for (const status of expectedStatuses) {
      const cfg = OPERATIONAL_STATUS_MAP[status];
      expect(cfg.label.length).toBeGreaterThan(0);
      expect(cfg.iconType).toBeTruthy();
      expect(cfg.surfaceClass).toBeTruthy();
    }
  });
});

describe('ThemeContext helpers', () => {
  beforeEach(() => {
    // Ensure safe behavior in Node/Vitest without DOM globals
  });

  it('defaults to dark when localStorage is absent and handles document updates safely', () => {
    expect(readStoredTheme()).toBe('dark');
    expect(() => applyThemeToDocument('light')).not.toThrow();
    expect(() => applyThemeToDocument('dark')).not.toThrow();
  });

  it('reads light/dark cleanly when window.localStorage is stubbed', () => {
    const store = new Map<string, string>();
    const prevWindow = (globalThis as any).window;
    (globalThis as any).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    };
    try {
      expect(readStoredTheme()).toBe('dark');
      store.set(SIGNALYN_THEME_STORAGE_KEY, 'light');
      expect(readStoredTheme()).toBe('light');
      store.set(SIGNALYN_THEME_STORAGE_KEY, 'invalid');
      expect(readStoredTheme()).toBe('dark');
    } finally {
      (globalThis as any).window = prevWindow;
    }
  });
});

describe('DesignSystem.tsx — Constitutional Shared Primitives (SSR)', () => {
  it('renders all 16 constitutional primitives with semantic roles and labels', () => {
    const headerHtml = renderToStaticMarkup(
      React.createElement(WorkspaceHeader, {
        title: 'Intelligence Overview',
        description: 'Executive summary',
      })
    );
    expect(headerHtml).toContain('Intelligence Overview');

    const badgeHtml = renderToStaticMarkup(
      React.createElement(Badge, { variant: 'verified', label: 'Verified' })
    );
    expect(badgeHtml).toContain('Verified');

    const cardHtml = renderToStaticMarkup(
      React.createElement(Card, { density: 'compact', interactive: true }, 'Metric Panel')
    );
    expect(cardHtml).toContain('rounded-xl');
    expect(cardHtml).toContain('Metric Panel');

    const tertiaryBtnHtml = renderToStaticMarkup(
      React.createElement(Button, { variant: 'tertiary', size: 'sm' }, 'Inspect')
    );
    expect(tertiaryBtnHtml).toContain('Inspect');

    const iconBtnHtml = renderToStaticMarkup(
      React.createElement(IconButton, { 'aria-label': 'Close panel', variant: 'ghost' }, '×')
    );
    expect(iconBtnHtml).toContain('aria-label="Close panel"');

    const statusHtml = renderToStaticMarkup(
      React.createElement(StatusIndicator, { status: 'healthy', boxed: true })
    );
    expect(statusHtml).toContain('Healthy');
    expect(statusHtml).not.toContain('animate-pulse');

    const formHtml = renderToStaticMarkup(
      React.createElement(FormField, {
        label: 'Target Name',
        htmlFor: 'target-input',
        required: true,
        error: 'Required',
        children: React.createElement(Input, {
          id: 'target-input',
          hasError: true,
          defaultValue: 'HUAWEI',
        }),
      })
    );
    expect(formHtml).toContain('Target Name');
    expect(formHtml).toContain('role="alert"');
    expect(formHtml).toContain('aria-invalid="true"');

    const textareaHtml = renderToStaticMarkup(
      React.createElement(Textarea, { placeholder: 'Notes', rows: 3 })
    );
    expect(textareaHtml).toContain('placeholder="Notes"');

    const checkboxHtml = renderToStaticMarkup(
      React.createElement(Checkbox, { label: 'Track competitor', checked: true, readOnly: true })
    );
    expect(checkboxHtml).toContain('Track competitor');

    const switchHtml = renderToStaticMarkup(
      React.createElement(Switch, { checked: true, onChange: () => {}, label: 'Auto refresh' })
    );
    expect(switchHtml).toContain('role="switch"');
    expect(switchHtml).toContain('aria-checked="true"');

    const tabsHtml = renderToStaticMarkup(
      React.createElement(Tabs, {
        ariaLabel: 'Section tabs',
        activeId: 'overview',
        onChange: () => {},
        items: [
          { id: 'overview', label: 'Overview', count: 4 },
          { id: 'history', label: 'History' },
        ],
      })
    );
    expect(tabsHtml).toContain('role="tablist"');
    expect(tabsHtml).toContain('role="tab"');
    expect(tabsHtml).toContain('aria-selected="true"');

    const modalHtml = renderToStaticMarkup(
      React.createElement(Modal, {
        isOpen: true,
        onClose: () => {},
        title: 'Inspect Record',
        children: 'Details',
      })
    );
    expect(modalHtml).toContain('role="dialog"');
    expect(modalHtml).toContain('aria-modal="true"');
    expect(modalHtml).toContain('aria-label="Close dialog"');
    expect(modalHtml).toContain('rounded-2xl');

    const confirmHtml = renderToStaticMarkup(
      React.createElement(ConfirmationDialog, {
        isOpen: true,
        title: 'Delete Entry',
        description: 'This action is permanent.',
        destructive: true,
        onConfirm: () => {},
        onCancel: () => {},
      })
    );
    expect(confirmHtml).toContain('Delete Entry');
    expect(confirmHtml).toContain('border-rose-800/70');

    const errorHtml = renderToStaticMarkup(
      React.createElement(ErrorStateCard, {
        title: 'Load Failed',
        description: 'Unable to fetch data.',
        onRetry: () => {},
      })
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('Retry');

    const skeletonHtml = renderToStaticMarkup(
      React.createElement(LoadingSkeleton, { variant: 'metrics', rows: 4 })
    );
    expect(skeletonHtml).toContain('aria-busy="true"');

    const paginationHtml = renderToStaticMarkup(
      React.createElement(PaginationBar, {
        page: 2,
        totalPages: 5,
        totalItems: 120,
        onPageChange: () => {},
      })
    );
    expect(paginationHtml).toContain('aria-label="Pagination"');
    expect(paginationHtml).toContain('120 items');
  });
});

describe('Codebase Design Consistency Guardrails', () => {
  it('verifies AnalyticsView uses centralized CHART_SERIES_TOKENS rather than hardcoded hex colors', () => {
    const analytics = readFile('src/components/analytics/AnalyticsView.tsx');
    expect(analytics).toContain('CHART_SERIES_TOKENS.smartphones');
    expect(analytics).toContain('CHART_SERIES_TOKENS.wearables');
    expect(analytics).toContain('CHART_SERIES_TOKENS.audio');
    expect(analytics).toContain('CHART_SERIES_TOKENS.tablets');
    expect(analytics).not.toContain("'#6366F1'");
    expect(analytics).not.toContain("'#06B6D4'");
    expect(analytics).not.toContain("'#10B981'");
    expect(analytics).not.toContain("'#A855F7'");
  });

  it('verifies zero decorative animate-pulse dots in SourcesManager, Header, Sidebar, DailyBriefView, FeedView', () => {
    expect(readFile('src/components/sources/SourcesManager.tsx')).not.toContain('animate-pulse');
    expect(readFile('src/components/layout/Header.tsx')).not.toContain('animate-pulse');
    expect(readFile('src/components/layout/Sidebar.tsx')).not.toContain('animate-pulse');
    expect(readFile('src/components/dailybrief/DailyBriefView.tsx')).not.toContain('animate-pulse');
    expect(readFile('src/components/feed/FeedView.tsx')).not.toContain('animate-pulse');
    expect(readFile('src/components/feed/ArticleIntelligenceModal.tsx')).not.toContain('animate-pulse');
  });

  it('verifies dual-theme switching is wired in App, Header, and SettingsView', () => {
    expect(readFile('src/App.tsx')).toContain('ThemeProvider');
    expect(readFile('src/App.tsx')).toContain('Skip to main content');
    expect(readFile('src/components/layout/Header.tsx')).toContain('useTheme');
    expect(readFile('src/components/settings/SettingsView.tsx')).toContain('useTheme');
    expect(readFile('src/components/settings/SettingsView.tsx')).toContain('role="tablist"');
  });

  it('verifies DailyBriefView inline cards use rounded-xl rather than modal rounded-2xl', () => {
    expect(readFile('src/components/dailybrief/DailyBriefView.tsx')).not.toContain('rounded-2xl');
  });

  it('verifies DeleteConfirmModal and SafeDeleteSourceModal provide Escape dismissal and accessible labels', () => {
    for (const modalPath of [
      'src/components/sources/DeleteConfirmModal.tsx',
      'src/components/sources/SafeDeleteSourceModal.tsx',
    ]) {
      const content = readFile(modalPath);
      expect(content).toContain("event.key === 'Escape'");
      expect(content).toContain('aria-labelledby');
      expect(content).toContain('aria-label="Close dialog"');
    }
  });

  it('verifies all 6 authoritative governance documents exist under docs/design/', () => {
    const docs = [
      'docs/design/DESIGN_CONSTITUTION.md',
      'docs/design/DESIGN_TOKENS.md',
      'docs/design/COMPONENT_GUIDELINES.md',
      'docs/design/RESPONSIVE_GUIDELINES.md',
      'docs/design/UI_AUDIT_REPORT.md',
      'docs/design/DESIGN_CHANGELOG.md',
    ];
    for (const docPath of docs) {
      const fullPath = path.join(ROOT, docPath);
      expect(fs.existsSync(fullPath)).toBe(true);
      expect(fs.readFileSync(fullPath, 'utf8').trim().length).toBeGreaterThan(500);
    }
  });
});
