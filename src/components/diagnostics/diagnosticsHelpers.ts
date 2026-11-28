import type { DiagnosticsSubTab } from '../../utils/navigationSync';
import type { ReleaseComparisonSummary } from '../../utils/releaseMetadata';

export const AUTHORITATIVE_PROJECT_ID = 'signalyn-5406e';
export const AUTHORITATIVE_REGION = 'us-west1';
export const AUTHORITATIVE_DATABASE_ID =
  'ai-studio-signalyn-4ae53645-c201-40dc-b0f8-89d40cdf8d34';
export const DEDICATED_SERVICE_ACCOUNT =
  'signalyn-backend@signalyn-5406e.iam.gserviceaccount.com';

export interface DiagnosticsNavItem {
  id: DiagnosticsSubTab;
  label: string;
  description: string;
}

export interface DiagnosticsNavGroup {
  id: 'general' | 'intelligence-systems' | 'infrastructure';
  label: string;
  items: DiagnosticsNavItem[];
}

export const DIAGNOSTICS_NAV_GROUPS: readonly DiagnosticsNavGroup[] = [
  {
    id: 'general',
    label: 'GENERAL',
    items: [
      {
        id: 'overview',
        label: 'Overview',
        description: 'System health, release traceability, and intelligence service status.',
      },
    ],
  },
  {
    id: 'intelligence-systems',
    label: 'INTELLIGENCE SYSTEMS',
    items: [
      {
        id: 'retail',
        label: 'Retail Intelligence',
        description: 'Firestore persistence counts, IAM identity, and write verification probes.',
      },
      {
        id: 'service',
        label: 'Service Intelligence',
        description: 'Match reconciliation, S1.2.5 quality gates, and evidence inspection.',
      },
      {
        id: 'voc',
        label: 'Voice of Customer',
        description: 'Collection telemetry, source feasibility probes, and classifier sandbox.',
      },
    ],
  },
  {
    id: 'infrastructure',
    label: 'INFRASTRUCTURE',
    items: [
      {
        id: 'operations',
        label: 'System Operations',
        description: 'Feed ingestion telemetry, collector controls, and architecture governance.',
      },
      {
        id: 'production-safety',
        label: 'Production Safety Checks',
        description: 'Deletion safeguards, Firestore transactions, and runtime environment verification.',
      },
    ],
  },
] as const;

export const ALL_DIAGNOSTICS_NAV_ITEMS: readonly DiagnosticsNavItem[] =
  DIAGNOSTICS_NAV_GROUPS.flatMap((g) => g.items);

export function getDiagnosticsNavItem(id: DiagnosticsSubTab): DiagnosticsNavItem {
  return (
    ALL_DIAGNOSTICS_NAV_ITEMS.find((item) => item.id === id) ??
    DIAGNOSTICS_NAV_GROUPS[0].items[0]
  );
}

export type WorkspaceHealthState = 'CHECKING' | 'UNAVAILABLE' | 'DEGRADED' | 'HEALTHY';

export interface WorkspaceHealthSummary {
  state: WorkspaceHealthState;
  label: string;
  detail: string;
  tone: 'neutral' | 'positive' | 'warning' | 'critical';
}

/**
 * Derives an honest top-level health indicator strictly from verified runtime signals.
 * Never reports a healthy state when the underlying health state is unknown, degraded, or unavailable.
 */
export function deriveWorkspaceHealthStatus(params: {
  isLoadingSummary: boolean;
  lastHealthCheckAt: string | null;
  failedEndpointsCount: number;
  totalEndpointsCount: number;
  writePermitted?: boolean | null;
  currentErrorSourcesCount: number;
  releaseComparison: ReleaseComparisonSummary;
}): WorkspaceHealthSummary {
  const {
    isLoadingSummary,
    lastHealthCheckAt,
    failedEndpointsCount,
    totalEndpointsCount,
    writePermitted,
    currentErrorSourcesCount,
    releaseComparison,
  } = params;

  if (!lastHealthCheckAt && isLoadingSummary) {
    return {
      state: 'CHECKING',
      label: 'Checking health',
      detail: 'Running read-only health verification',
      tone: 'neutral',
    };
  }

  if (!lastHealthCheckAt) {
    return {
      state: 'UNAVAILABLE',
      label: 'Health unverified',
      detail: 'Run Refresh Health Check to verify live services',
      tone: 'neutral',
    };
  }

  if (totalEndpointsCount > 0 && failedEndpointsCount >= totalEndpointsCount) {
    return {
      state: 'UNAVAILABLE',
      label: 'Health unavailable',
      detail: 'Diagnostic health endpoints did not respond',
      tone: 'critical',
    };
  }

  const issues: string[] = [];
  if (failedEndpointsCount > 0) {
    issues.push(`${failedEndpointsCount} health endpoint${failedEndpointsCount > 1 ? 's' : ''} unavailable`);
  }
  if (currentErrorSourcesCount > 0) {
    issues.push(`${currentErrorSourcesCount} source error${currentErrorSourcesCount > 1 ? 's' : ''}`);
  }
  if (writePermitted === false) {
    issues.push('sandbox writes blocked');
  }
  if (releaseComparison.versionMatchStatus === 'MISMATCH') {
    issues.push('release version mismatch');
  }

  if (issues.length > 0) {
    return {
      state: 'DEGRADED',
      label: 'Attention required',
      detail: issues.join(' · '),
      tone: 'warning',
    };
  }

  if (
    releaseComparison.versionMatchStatus === 'UNKNOWN' ||
    releaseComparison.status === 'BACKEND_UNAVAILABLE'
  ) {
    return {
      state: 'UNAVAILABLE',
      label: 'Partially verified',
      detail: 'Backend release metadata unavailable',
      tone: 'neutral',
    };
  }

  return {
    state: 'HEALTHY',
    label: 'System healthy',
    detail: 'All verified diagnostic checks nominal',
    tone: 'positive',
  };
}

export function formatDiagnosticTimestamp(iso?: string | null): string {
  if (!iso || iso === 'UNKNOWN') return 'Unknown';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().slice(0, 19).replace('T', ' ') + ' UTC';
}

export function formatShortTime(iso?: string | null): string {
  if (!iso) return 'Not verified';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return 'Not verified';
  return parsed.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}
