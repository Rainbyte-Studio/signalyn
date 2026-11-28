import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import fs from 'node:fs';
import path from 'node:path';

import {
  NAVIGATION_GROUPS,
  getGroupForTab,
  getResolvedNavigationGroups,
} from '../src/config/navigationConfig';
import {
  parseNavigationHash,
  buildNavigationHash,
  isDiagnosticsHash,
  NavigationHistoryController,
} from '../src/utils/navigationSync';
import {
  DIAGNOSTICS_NAV_GROUPS,
  ALL_DIAGNOSTICS_NAV_ITEMS,
  AUTHORITATIVE_DATABASE_ID,
  AUTHORITATIVE_PROJECT_ID,
  AUTHORITATIVE_REGION,
  DEDICATED_SERVICE_ACCOUNT,
  deriveWorkspaceHealthStatus,
  formatDiagnosticTimestamp,
  formatShortTime,
} from '../src/components/diagnostics/diagnosticsHelpers';
import { DiagnosticsNavigation } from '../src/components/diagnostics/DiagnosticsNavigation';
import { CopyableIdentifier } from '../src/components/diagnostics/CopyableIdentifier';
import type { ReleaseComparisonSummary } from '../src/utils/releaseMetadata';

function makeReleaseComparison(
  status: ReleaseComparisonSummary['status']
): ReleaseComparisonSummary {
  const isMatch = status === 'VERIFIED_MATCH';
  const versionMatchStatus: ReleaseComparisonSummary['versionMatchStatus'] =
    status === 'VERIFIED_MATCH' || status === 'PARTIAL_MATCH_UNKNOWN_FIELDS'
      ? 'MATCH'
      : status === 'VERSION_MISMATCH'
      ? 'MISMATCH'
      : 'UNKNOWN';

  const frontend = {
    appVersion: '2.3.2.5',
    buildId: 'signalyn-v2.3.2.5-src-1234567890ab',
    commitSha: 'src-1234567890ab',
    buildTimestamp: '2026-11-28T10:00:00.000Z',
    environment: 'production',
    serverReleaseId: 'UNKNOWN',
  };

  const backend =
    status === 'BACKEND_UNAVAILABLE'
      ? null
      : {
          appVersion: status === 'VERSION_MISMATCH' ? '2.3.2.4' : '2.3.2.5',
          buildId:
            status === 'VERSION_MISMATCH'
              ? 'signalyn-v2.3.2.4-src-abcdef123456'
              : 'signalyn-v2.3.2.5-src-1234567890ab',
          commitSha: status === 'VERSION_MISMATCH' ? 'src-abcdef123456' : 'src-1234567890ab',
          buildTimestamp: '2026-11-28T10:00:00.000Z',
          environment: 'production',
          serverReleaseId: 'signalyn-00032-prod',
        };

  return {
    status,
    versionMatchStatus,
    isMatch,
    isMatched: isMatch,
    environment: 'production',
    badgeLabel: isMatch ? 'VERIFIED MATCH' : status,
    summaryLabel: isMatch ? 'Matched' : status,
    badgeTone: isMatch ? 'verified' : status === 'VERSION_MISMATCH' ? 'warning' : 'neutral',
    detailText: 'Test release comparison',
    frontend,
    backend,
  };
}

describe('Signalyn — System Diagnostics Workspace & Navigation Redesign', () => {
  const readSrc = (relPath: string) => fs.readFileSync(path.resolve(relPath), 'utf8');

  describe('1. Dedicated Administration Navigation & Route Protection', () => {
    it('places System Diagnostics in ADMINISTRATION between Entity Reviews and Settings as an admin-only route', () => {
      const adminGroup = NAVIGATION_GROUPS.find((g) => g.id === 'administration');
      expect(adminGroup).toBeDefined();
      expect(
        adminGroup!.items.map((i) => ({
          id: i.id,
          label: i.label,
          requiresManage: Boolean(i.requiresManage),
        }))
      ).toEqual([
        { id: 'reviews', label: 'Entity Reviews', requiresManage: true },
        { id: 'system-diagnostics', label: 'System Diagnostics', requiresManage: true },
        { id: 'settings', label: 'Settings', requiresManage: false },
      ]);
      expect(getGroupForTab('system-diagnostics')).toBe('administration');
    });

    it('hides System Diagnostics from non-admin users while keeping it visible for administrators', () => {
      const badges = { productionStoriesCount: 10, sourcesCount: 12, pendingReviewsCount: 1 };
      const adminIds = getResolvedNavigationGroups(true, badges, 'overview').flatMap((g) =>
        g.items.map((i) => i.id)
      );
      const guestIds = getResolvedNavigationGroups(false, badges, 'overview').flatMap((g) =>
        g.items.map((i) => i.id)
      );

      expect(adminIds).toContain('system-diagnostics');
      expect(guestIds).not.toContain('system-diagnostics');
    });

    it('enforces administrator gating in both App.tsx and SystemDiagnosticsPanel.tsx', () => {
      const appSrc = readSrc('src/App.tsx');
      const panelSrc = readSrc('src/components/settings/SystemDiagnosticsPanel.tsx');

      expect(appSrc).toContain("case 'system-diagnostics':");
      expect(appSrc).toContain('canManage ? (');
      expect(appSrc).toContain('<SystemDiagnosticsPanel />');
      expect(appSrc).toContain('title="System Diagnostics Restricted"');

      expect(panelSrc).toContain('if (!canManage)');
      expect(panelSrc).toContain('<RestrictedAccessView');
      expect(panelSrc).toContain("onReturn={() => setActiveTab('overview')}");
    });

    it('removes redundant System Diagnostics tab, embedded panel, and shortcut card from SettingsView', () => {
      const settingsSrc = readSrc('src/components/settings/SettingsView.tsx');
      expect(settingsSrc).not.toContain('<SystemDiagnosticsPanel');
      expect(settingsSrc).not.toContain('Unified System Diagnostics');
      expect(settingsSrc).not.toContain("id: 'system-diagnostics'");
    });

    it('updates Sidebar footer, Header shortcuts, and module deep links to open the dedicated workspace', () => {
      const sidebarSrc = readSrc('src/components/layout/Sidebar.tsx');
      const headerSrc = readSrc('src/components/layout/Header.tsx');
      const serviceSrc = readSrc('src/components/service/ServiceIntelligenceView.tsx');
      const vocSrc = readSrc('src/components/voc/VoiceOfCustomerView.tsx');
      const analyticsSrc = readSrc('src/components/analytics/AnalyticsView.tsx');
      const retailSrc = readSrc('src/components/retail/RetailPricesView.tsx');

      expect(sidebarSrc).toContain("handleSelectTab('system-diagnostics')");
      expect(headerSrc).toContain("case 'system-diagnostics':");
      expect(headerSrc).toContain("return 'System Diagnostics';");
      expect(headerSrc).toContain("handleOpenDiagnostics('#system-diagnostics')");
      expect(headerSrc).toContain("handleOpenDiagnostics('#system-diagnostics:operations')");

      expect(serviceSrc).toContain("setActiveTab('system-diagnostics')");
      expect(vocSrc).toContain("setActiveTab('system-diagnostics')");
      expect(analyticsSrc).toContain("setActiveTab('system-diagnostics')");
      expect(retailSrc).toContain('#system-diagnostics:retail');
    });
  });

  describe('2. Deep Links, Legacy Hash Compatibility & Browser History', () => {
    it('parses all 6 canonical System Diagnostics hashes and legacy Settings-prefixed hashes', () => {
      expect(parseNavigationHash('#system-diagnostics')).toMatchObject({
        activeTab: 'system-diagnostics',
        diagnosticsSubTab: 'overview',
        canonicalHash: '#system-diagnostics',
      });
      expect(parseNavigationHash('#system-diagnostics:retail')).toMatchObject({
        activeTab: 'system-diagnostics',
        diagnosticsSubTab: 'retail',
        canonicalHash: '#system-diagnostics:retail',
      });
      expect(parseNavigationHash('#system-diagnostics:service')).toMatchObject({
        activeTab: 'system-diagnostics',
        diagnosticsSubTab: 'service',
        canonicalHash: '#system-diagnostics:service',
      });
      expect(parseNavigationHash('#system-diagnostics:voc')).toMatchObject({
        activeTab: 'system-diagnostics',
        diagnosticsSubTab: 'voc',
        canonicalHash: '#system-diagnostics:voc',
      });
      expect(parseNavigationHash('#system-diagnostics:operations')).toMatchObject({
        activeTab: 'system-diagnostics',
        diagnosticsSubTab: 'operations',
        canonicalHash: '#system-diagnostics:operations',
      });
      expect(parseNavigationHash('#system-diagnostics:production-safety')).toMatchObject({
        activeTab: 'system-diagnostics',
        diagnosticsSubTab: 'production-safety',
        canonicalHash: '#system-diagnostics:production-safety',
      });

      // Legacy hashes resolve cleanly to dedicated workspace
      expect(parseNavigationHash('#settings:system-diagnostics')).toMatchObject({
        activeTab: 'system-diagnostics',
        diagnosticsSubTab: 'overview',
        canonicalHash: '#system-diagnostics',
      });
      expect(parseNavigationHash('#settings:system-diagnostics:voc')).toMatchObject({
        activeTab: 'system-diagnostics',
        diagnosticsSubTab: 'voc',
        canonicalHash: '#system-diagnostics:voc',
      });
      expect(parseNavigationHash('#settings/system-diagnostics:production-safety')).toMatchObject({
        activeTab: 'system-diagnostics',
        diagnosticsSubTab: 'production-safety',
        canonicalHash: '#system-diagnostics:production-safety',
      });
    });

    it('preserves diagnostics sub-tab hashes and supports Back/Forward and reload', () => {
      expect(isDiagnosticsHash('#system-diagnostics:retail')).toBe(true);
      expect(isDiagnosticsHash('#general')).toBe(false);
      expect(
        buildNavigationHash('system-diagnostics', {
          preserveExistingDiagnosticsHash: true,
          currentHash: '#system-diagnostics:voc',
        })
      ).toBe('#system-diagnostics:voc');

      const nav = new NavigationHistoryController('#overview');
      nav.navigateToTab('system-diagnostics');
      expect(nav.getState().activeTab).toBe('system-diagnostics');
      expect(nav.getState().diagnosticsSubTab).toBe('overview');
      expect(nav.getState().urlHash).toBe('#system-diagnostics');

      nav.navigateToDiagnosticsSection('production-safety');
      expect(nav.getState().diagnosticsSubTab).toBe('production-safety');
      expect(nav.getState().urlHash).toBe('#system-diagnostics:production-safety');

      const reloaded = nav.reload();
      expect(reloaded.activeTab).toBe('system-diagnostics');
      expect(reloaded.diagnosticsSubTab).toBe('production-safety');

      nav.back();
      expect(nav.getState().activeTab).toBe('system-diagnostics');
      expect(nav.getState().diagnosticsSubTab).toBe('overview');

      nav.back();
      expect(nav.getState().activeTab).toBe('overview');
      expect(nav.getState().urlHash).toBe('#overview');

      nav.forward();
      expect(nav.getState().activeTab).toBe('system-diagnostics');
    });
  });

  describe('3. Honest Health Status Derivation & Metadata Integrity', () => {
    it('never reports HEALTHY when checking, unverified, unavailable, degraded, or release-mismatched', () => {
      expect(
        deriveWorkspaceHealthStatus({
          isLoadingSummary: true,
          lastHealthCheckAt: null,
          failedEndpointsCount: 0,
          totalEndpointsCount: 3,
          writePermitted: null,
          currentErrorSourcesCount: 0,
          releaseComparison: makeReleaseComparison('BACKEND_UNAVAILABLE'),
        }).state
      ).toBe('CHECKING');

      expect(
        deriveWorkspaceHealthStatus({
          isLoadingSummary: false,
          lastHealthCheckAt: null,
          failedEndpointsCount: 0,
          totalEndpointsCount: 3,
          writePermitted: null,
          currentErrorSourcesCount: 0,
          releaseComparison: makeReleaseComparison('BACKEND_UNAVAILABLE'),
        }).state
      ).toBe('UNAVAILABLE');

      expect(
        deriveWorkspaceHealthStatus({
          isLoadingSummary: false,
          lastHealthCheckAt: '2026-11-28T10:00:00.000Z',
          failedEndpointsCount: 3,
          totalEndpointsCount: 3,
          writePermitted: null,
          currentErrorSourcesCount: 0,
          releaseComparison: makeReleaseComparison('BACKEND_UNAVAILABLE'),
        }).state
      ).toBe('UNAVAILABLE');

      expect(
        deriveWorkspaceHealthStatus({
          isLoadingSummary: false,
          lastHealthCheckAt: '2026-11-28T10:00:00.000Z',
          failedEndpointsCount: 0,
          totalEndpointsCount: 3,
          writePermitted: true,
          currentErrorSourcesCount: 0,
          releaseComparison: makeReleaseComparison('VERSION_MISMATCH'),
        }).state
      ).toBe('DEGRADED');

      expect(
        deriveWorkspaceHealthStatus({
          isLoadingSummary: false,
          lastHealthCheckAt: '2026-11-28T10:00:00.000Z',
          failedEndpointsCount: 0,
          totalEndpointsCount: 3,
          writePermitted: true,
          currentErrorSourcesCount: 2,
          releaseComparison: makeReleaseComparison('VERIFIED_MATCH'),
        }).state
      ).toBe('DEGRADED');

      expect(
        deriveWorkspaceHealthStatus({
          isLoadingSummary: false,
          lastHealthCheckAt: '2026-11-28T10:00:00.000Z',
          failedEndpointsCount: 0,
          totalEndpointsCount: 3,
          writePermitted: false,
          currentErrorSourcesCount: 0,
          releaseComparison: makeReleaseComparison('VERIFIED_MATCH'),
        }).state
      ).toBe('DEGRADED');

      expect(
        deriveWorkspaceHealthStatus({
          isLoadingSummary: false,
          lastHealthCheckAt: '2026-11-28T10:00:00.000Z',
          failedEndpointsCount: 0,
          totalEndpointsCount: 3,
          writePermitted: true,
          currentErrorSourcesCount: 0,
          releaseComparison: makeReleaseComparison('BACKEND_UNAVAILABLE'),
        }).state
      ).toBe('UNAVAILABLE');
    });

    it('reports HEALTHY only when live health check succeeded, write policy is open, sources have 0 errors, and release matches', () => {
      const result = deriveWorkspaceHealthStatus({
        isLoadingSummary: false,
        lastHealthCheckAt: '2026-11-28T10:00:00.000Z',
        failedEndpointsCount: 0,
        totalEndpointsCount: 3,
        writePermitted: true,
        currentErrorSourcesCount: 0,
        releaseComparison: makeReleaseComparison('VERIFIED_MATCH'),
      });
      expect(result.state).toBe('HEALTHY');
      expect(result.label).toBe('System healthy');
    });

    it('formats timestamps cleanly and exposes authoritative infrastructure constants for Overview details', () => {
      expect(formatDiagnosticTimestamp(null)).toBe('Unknown');
      expect(formatDiagnosticTimestamp('2026-11-28T10:30:00.000Z')).toBe('2026-11-28 10:30:00 UTC');
      expect(formatShortTime(null)).toBe('Not verified');
      expect(formatShortTime('invalid')).toBe('Not verified');
      expect(AUTHORITATIVE_DATABASE_ID).toBe(
        'ai-studio-signalyn-4ae53645-c201-40dc-b0f8-89d40cdf8d34'
      );
      expect(AUTHORITATIVE_PROJECT_ID).toBe('signalyn-5406e');
      expect(AUTHORITATIVE_REGION).toBe('us-west1');
      expect(DEDICATED_SERVICE_ACCOUNT).toBe(
        'signalyn-backend@signalyn-5406e.iam.gserviceaccount.com'
      );
    });
  });

  describe('4. Grouped Secondary Navigation, Typography & Safety Verification', () => {
    it('defines the exact 3 navigation groups and 6 diagnostics sections', () => {
      expect(DIAGNOSTICS_NAV_GROUPS.map((g) => g.label)).toEqual([
        'GENERAL',
        'INTELLIGENCE SYSTEMS',
        'INFRASTRUCTURE',
      ]);
      expect(ALL_DIAGNOSTICS_NAV_ITEMS.map((s) => s.id)).toEqual([
        'overview',
        'retail',
        'service',
        'voc',
        'operations',
        'production-safety',
      ]);
    });

    it('renders desktop vertical navigation and mobile/tablet accessible select without horizontal tab strips', () => {
      const html = renderToStaticMarkup(
        React.createElement(DiagnosticsNavigation, {
          activeSection: 'service',
          onSelectSection: vi.fn(),
        })
      );

      expect(html).toContain('aria-label="System Diagnostics Navigation"');
      expect(html).toContain('aria-label="System Diagnostics Sections"');
      expect(html).toContain('aria-current="page"');
      expect(html).toContain('GENERAL');
      expect(html).toContain('INTELLIGENCE SYSTEMS');
      expect(html).toContain('INFRASTRUCTURE');
      expect(html).toContain('<select');
      expect(html).toContain('<optgroup label="INTELLIGENCE SYSTEMS"');
      expect(html).toContain('Production Safety Checks');
    });

    it('renders CopyableIdentifier with accessible copy button and clean wrapping/truncation support', () => {
      const html = renderToStaticMarkup(
        React.createElement(CopyableIdentifier, {
          value: 'ai-studio-signalyn-4ae53645-c201-40dc-b0f8-89d40cdf8d34',
          label: 'Database ID',
          truncate: false,
        })
      );

      expect(html).toContain('ai-studio-signalyn-4ae53645-c201-40dc-b0f8-89d40cdf8d34');
      expect(html).toContain('aria-label="Copy Database ID"');
      expect(html).toContain('break-all');
    });

    it('uses the redesigned heading/subtitle and does not auto-execute POST write probes or VoC sandbox calls on mount', () => {
      const panelSrc = readSrc('src/components/settings/SystemDiagnosticsPanel.tsx');

      expect(panelSrc).toContain('System Diagnostics');
      expect(panelSrc).toContain(
        'Monitor system health, data integrity, intelligence services and production safety.'
      );
      expect(panelSrc).not.toContain('Unified System Diagnostics & Authoritative Persistence Center');

      // Ensure no automatic POST /api/voc/diagnostic/evaluate-sample inside useEffect
      expect(panelSrc).not.toContain("if (activeSubTab === 'voc' && !vocEvalResult");
      // Ensure write probe and VoC dry-run remain strictly user-initiated actions
      expect(panelSrc).toContain('handleRunRetailPersistenceProbe');
      expect(panelSrc).toContain('handleEvaluateVocSample');
      expect(panelSrc).toContain("import { getAuthorizedApiHeaders } from '../../services/apiSessionClient';");
    });
  });
});
