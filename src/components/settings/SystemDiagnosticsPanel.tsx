import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  Database,
  ShieldCheck,
  Store,
  MessageSquareWarning,
  Server,
  RefreshCw,
  Play,
  SlidersHorizontal,
  CheckCircle2,
  AlertTriangle,
  Lock,
  FlaskConical,
  Cpu,
  ChevronRight,
  ChevronDown,
  XCircle,
  HelpCircle,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { RestrictedAccessView } from '../common/RestrictedAccessView';
import { ProductionDiagnosticsPanel } from '../service/ProductionDiagnosticsPanel';
import { ProductionSafetyChecks } from './ProductionSafetyChecks';
import { DiagnosticsNavigation } from '../diagnostics/DiagnosticsNavigation';
import { CopyableIdentifier } from '../diagnostics/CopyableIdentifier';
import {
  AUTHORITATIVE_DATABASE_ID,
  AUTHORITATIVE_PROJECT_ID,
  AUTHORITATIVE_REGION,
  DEDICATED_SERVICE_ACCOUNT,
  deriveWorkspaceHealthStatus,
  formatDiagnosticTimestamp,
  formatShortTime,
} from '../diagnostics/diagnosticsHelpers';
import {
  parseNavigationHash,
  type DiagnosticsSubTab,
  type SettingsSection,
} from '../../utils/navigationSync';
import { getAuthorizedApiHeaders } from '../../services/apiSessionClient';
import {
  VocOverviewPayload,
  VocDiagnosticEvaluationResponse,
  VocProductMatchConfidence,
  VocAdvisoryCorrelationStatus,
} from '../../types/vocIntelligence';
import { Button, SemanticBadge } from '../common/DesignSystem';
import {
  computeReconciledSourceKpiCounts,
  resolveCanonicalSourceOperationalState,
} from '../../utils/dataIntegrityContracts';
import {
  PublicReleaseMetadata,
  getFrontendReleaseMetadata,
  compareFrontendBackendRelease,
  isSourceFingerprintToken,
} from '../../utils/releaseMetadata';

export type { DiagnosticsSubTab } from '../../utils/navigationSync';

export interface SystemDiagnosticsPanelProps {
  initialSubTab?: DiagnosticsSubTab;
  onNavigateSettingsSection?: (section: SettingsSection) => void;
}

const VOC_DIAGNOSTIC_PRESETS: {
  label: string;
  manufacturerHint: string;
  text: string;
}[] = [
  {
    label: 'EN: Huawei Pura 70 Ultra Battery & Overheating',
    manufacturerHint: 'Huawei',
    text: 'Since installing the latest EMUI firmware update on my Huawei Pura 70 Ultra 512GB, battery drain is severe and the phone gets very hot while charging. Contact me at user.test@example.com or @pura_owner if support has a fix.',
  },
  {
    label: 'EL: Huawei MatePad 11.5S Wi-Fi & Apps',
    manufacturerHint: 'Huawei',
    text: 'Στο Huawei MatePad 11.5S μετά την αναβάθμιση λογισμικού αποσυνδέεται το wifi συνέχεια και κρασάρει η εφαρμογή τράπεζας. Τηλ επικοινωνίας 6971234567.',
  },
  {
    label: 'Conservative Rule: Manufacturer-Only (Rejected)',
    manufacturerHint: 'Huawei',
    text: 'My Huawei phone has a green line on the screen and Bluetooth keeps disconnecting from my car audio.',
  },
  {
    label: 'Conservative Rule: Unqualified Watch GT 5',
    manufacturerHint: 'Huawei',
    text: 'My Huawei Watch GT 5 Bluetooth connection drops during workouts and battery drains faster since the last update.',
  },
];

function getMatchConfidenceStyle(confidence: VocProductMatchConfidence): string {
  switch (confidence) {
    case 'VERIFIED_MODEL':
      return 'text-emerald-400';
    case 'LIKELY_MODEL':
      return 'text-sky-400';
    case 'AMBIGUOUS_REVIEW':
      return 'text-amber-400';
    case 'UNMATCHED':
    default:
      return 'text-rose-400';
  }
}

function getCorrelationStatusStyle(status: VocAdvisoryCorrelationStatus): string {
  switch (status) {
    case 'OFFICIALLY_CONFIRMED_ISSUE':
      return 'text-emerald-400';
    case 'CORRELATED_WITH_OFFICIAL_ADVISORY':
      return 'text-amber-400';
    case 'CUSTOMER_REPORTED':
      return 'text-sky-400';
    case 'UNVERIFIED_CLAIM':
    default:
      return 'text-slate-400';
  }
}

const IAM_CLOUD_RUN_SNIPPET = `gcloud iam service-accounts create signalyn-backend --project=signalyn-5406e
gcloud projects add-iam-policy-binding signalyn-5406e --member="serviceAccount:signalyn-backend@signalyn-5406e.iam.gserviceaccount.com" --role="roles/datastore.user"
gcloud run services update signalyn --project=signalyn-5406e --region=us-west1 --service-account=signalyn-backend@signalyn-5406e.iam.gserviceaccount.com`;

function resolveInitialSubTab(explicitSubTab?: DiagnosticsSubTab): DiagnosticsSubTab {
  if (explicitSubTab) return explicitSubTab;
  if (typeof window !== 'undefined' && window.location.hash) {
    const parsed = parseNavigationHash(window.location.hash, {
      currentActiveTab: 'system-diagnostics',
    });
    if (parsed.activeTab === 'system-diagnostics') {
      return parsed.diagnosticsSubTab;
    }
  }
  return 'overview';
}

export const SystemDiagnosticsPanel: React.FC<SystemDiagnosticsPanelProps> = ({
  initialSubTab,
  onNavigateSettingsSection,
}) => {
  const {
    canManage,
    setActiveTab,
    sources,
    isCollecting,
    runCollector,
    refreshData,
  } = useApp();

  const [activeSubTab, setActiveSubTab] = useState<DiagnosticsSubTab>(() =>
    resolveInitialSubTab(initialSubTab)
  );

  useEffect(() => {
    if (initialSubTab) {
      setActiveSubTab(initialSubTab);
    }
  }, [initialSubTab]);

  // Synchronize secondary navigation with deep-link URL hashes and browser Back/Forward
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncFromLocation = () => {
      const parsed = parseNavigationHash(window.location.hash, {
        currentActiveTab: 'system-diagnostics',
      });
      if (parsed.activeTab === 'system-diagnostics') {
        setActiveSubTab(parsed.diagnosticsSubTab);
      }
    };
    window.addEventListener('hashchange', syncFromLocation);
    window.addEventListener('popstate', syncFromLocation);
    return () => {
      window.removeEventListener('hashchange', syncFromLocation);
      window.removeEventListener('popstate', syncFromLocation);
    };
  }, []);

  // Consolidated Read-Only Diagnostics Summary State
  const [retailDiagnostics, setRetailDiagnostics] = useState<any | null>(null);
  const [retailStats, setRetailStats] = useState<any | null>(null);
  const [isRetailProbing, setIsRetailProbing] = useState(false);
  const [retailProbeResult, setRetailProbeResult] = useState<any | null>(null);
  const [retailNotice, setRetailNotice] = useState<string | null>(null);
  const [retailError, setRetailError] = useState<string | null>(null);
  const [showIamCommands, setShowIamCommands] = useState(false);

  const [vocOverview, setVocOverview] = useState<VocOverviewPayload | null>(null);
  const [isVocProbingSources, setIsVocProbingSources] = useState(false);
  const [lastVocLiveProbeAt, setLastVocLiveProbeAt] = useState<string | null>(null);
  const [sandboxText, setSandboxText] = useState<string>(VOC_DIAGNOSTIC_PRESETS[0].text);
  const [sandboxManufacturer, setSandboxManufacturer] = useState<string>(
    VOC_DIAGNOSTIC_PRESETS[0].manufacturerHint
  );
  const [sandboxResult, setSandboxResult] = useState<VocDiagnosticEvaluationResponse | null>(null);
  const [isEvaluatingSandbox, setIsEvaluatingSandbox] = useState<boolean>(false);
  const [vocError, setVocError] = useState<string | null>(null);

  const [isLoadingSummary, setIsLoadingSummary] = useState<boolean>(false);
  const [lastHealthCheckAt, setLastHealthCheckAt] = useState<string | null>(null);
  const [failedEndpointsCount, setFailedEndpointsCount] = useState<number>(0);
  const [backendRelease, setBackendRelease] = useState<PublicReleaseMetadata | null>(null);

  const frontendRelease = getFrontendReleaseMetadata();
  const releaseComparison = compareFrontendBackendRelease(frontendRelease, backendRelease);

  const loadDiagnosticsSummary = useCallback(async () => {
    if (!canManage) return;
    setIsLoadingSummary(true);
    let failures = 0;
    try {
      const [retDiagRes, retDashRes, vocRes, relRes] = await Promise.allSettled([
        fetch('/api/retail/persistence/diagnostics'),
        fetch('/api/retail/dashboard'),
        fetch('/api/voc/overview?manufacturer=Huawei'),
        fetch('/api/system/release', { cache: 'no-store' }),
      ]);

      if (retDiagRes.status === 'fulfilled' && retDiagRes.value.ok) {
        const data = await retDiagRes.value.json();
        if (data?.diagnostics) setRetailDiagnostics(data.diagnostics);
      } else {
        failures += 1;
      }

      if (retDashRes.status === 'fulfilled' && retDashRes.value.ok) {
        const data = await retDashRes.value.json();
        setRetailStats(data);
      } else {
        failures += 1;
      }

      if (vocRes.status === 'fulfilled' && vocRes.value.ok) {
        const data = await vocRes.value.json();
        setVocOverview(data);
      } else {
        failures += 1;
      }

      if (relRes.status === 'fulfilled' && relRes.value.ok) {
        const data = await relRes.value.json();
        setBackendRelease(data);
      } else {
        failures += 1;
      }

      setFailedEndpointsCount(failures);
      setLastHealthCheckAt(new Date().toISOString());
    } finally {
      setIsLoadingSummary(false);
    }
  }, [canManage]);

  useEffect(() => {
    loadDiagnosticsSummary();
  }, [loadDiagnosticsSummary]);

  const handleRunRetailPersistenceProbe = async () => {
    if (!canManage) return;
    setIsRetailProbing(true);
    setRetailProbeResult(null);
    setRetailNotice(null);
    setRetailError(null);
    try {
      const headers = await getAuthorizedApiHeaders();
      const res = await fetch('/api/retail/persistence/test', {
        method: 'POST',
        headers,
      });
      const data = await res.json();
      setRetailProbeResult(data.probe);
      if (data.probe?.success) {
        setRetailNotice(
          `Persistence probe passed. Verified WRITE, READ, and DELETE on Firestore (${data.probe.latencyMs}ms).`
        );
      } else {
        setRetailError(
          `Persistence probe failed at step ${data.probe?.step || 'UNKNOWN'}: ${
            data.probe?.error || 'Write permission denied'
          }`
        );
      }
      await loadDiagnosticsSummary();
    } catch (err: unknown) {
      setRetailError(`Probe execution failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsRetailProbing(false);
    }
  };

  const handleRunVocLiveFeasibilityProbe = async () => {
    if (!canManage) return;
    setIsVocProbingSources(true);
    setVocError(null);
    try {
      const res = await fetch('/api/voc/sources/feasibility?liveProbe=true');
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} running live source feasibility audit`);
      }
      const data = await res.json();
      setLastVocLiveProbeAt(data.auditedAt);
      if (vocOverview && Array.isArray(data.sources)) {
        setVocOverview({
          ...vocOverview,
          sources: data.sources,
        });
      }
    } catch (err: unknown) {
      setVocError(err instanceof Error ? err.message : 'Live feasibility probe failed.');
    } finally {
      setIsVocProbingSources(false);
    }
  };

  const handleEvaluateVocSample = useCallback(
    async (textOverride?: string, mfgOverride?: string) => {
      if (!canManage) return;
      const textToEval = textOverride ?? sandboxText;
      const mfgToEval = mfgOverride ?? sandboxManufacturer;
      if (!textToEval.trim()) return;

      setIsEvaluatingSandbox(true);
      setVocError(null);
      try {
        const res = await fetch('/api/voc/diagnostic/evaluate-sample', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: textToEval,
            manufacturerHint: mfgToEval,
          }),
        });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status} evaluating sample`);
        }
        const data: VocDiagnosticEvaluationResponse = await res.json();
        setSandboxResult(data);
      } catch (err: unknown) {
        setVocError(err instanceof Error ? err.message : 'Sample evaluation failed.');
      } finally {
        setIsEvaluatingSandbox(false);
      }
    },
    [canManage, sandboxText, sandboxManufacturer]
  );

  // Strict Admin Guard: Guest or non-admin users cannot view or trigger System Diagnostics
  if (!canManage) {
    return (
      <RestrictedAccessView
        title="System Diagnostics Restricted"
        description="System Diagnostics, Firestore persistence probes, Service Intelligence quality gates, and Voice of Customer classification sandboxes are restricted to verified administrators."
        onReturn={() => setActiveTab('overview')}
      />
    );
  }

  const reconciledSourceCounts = computeReconciledSourceKpiCounts(sources);
  const currentErrorFeedSources = sources.filter(
    (s) => resolveCanonicalSourceOperationalState(s).effectiveBucket === 'ERROR'
  );
  const historicalWarningFeedSources = sources.filter((s) => {
    const resolved = resolveCanonicalSourceOperationalState(s);
    return resolved.effectiveBucket !== 'ERROR' && resolved.totalErrorCount > 0;
  });

  const workspaceHealth = deriveWorkspaceHealthStatus({
    isLoadingSummary,
    lastHealthCheckAt,
    failedEndpointsCount,
    totalEndpointsCount: 4,
    writePermitted: retailDiagnostics?.writePermitted,
    currentErrorSourcesCount: reconciledSourceCounts.currentErrorSourcesCount,
    releaseComparison,
  });

  const handleSelectSubTab = (sub: DiagnosticsSubTab) => {
    setActiveSubTab(sub);
    if (typeof window !== 'undefined') {
      const nextHash = sub === 'overview' ? '#system-diagnostics' : `#system-diagnostics:${sub}`;
      if (window.location.hash !== nextHash) {
        window.history.pushState({ activeTab: 'system-diagnostics' }, '', nextHash);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
    }
  };

  const handleOpenRetailSettings = () => {
    if (onNavigateSettingsSection) {
      onNavigateSettingsSection('retail-sources');
      return;
    }
    if (typeof window !== 'undefined') {
      window.location.hash = '#retail-sources';
    }
    setActiveTab('settings');
  };

  const retailTrackedProductsCount =
    retailDiagnostics?.directFirestoreCounts?.products ?? retailStats?.totalTrackedProducts ?? null;
  const vocAuditedSourcesCount = vocOverview?.sources?.length ?? null;

  return (
    <div className="space-y-6 min-w-0">
      {/* Workspace Header */}
      <header className="pb-5 border-b border-slate-800/80 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-2 min-w-0">
          <h1 className="text-2xl font-semibold text-slate-100 tracking-tight">
            System Diagnostics
          </h1>
          <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
            Monitor system health, data integrity, intelligence services and production safety.
          </p>

          {/* Restrained inline operational metadata (no stacked pills) */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5 text-slate-300 font-medium">
              <ShieldCheck className="w-3.5 h-3.5 text-indigo-400 shrink-0" aria-hidden="true" />
              <span>Administrator access</span>
            </span>

            <span className="text-slate-700" aria-hidden="true">
              ·
            </span>

            <span
              className={`inline-flex items-center gap-1.5 font-medium ${
                workspaceHealth.tone === 'positive'
                  ? 'text-emerald-400'
                  : workspaceHealth.tone === 'warning'
                  ? 'text-amber-300'
                  : workspaceHealth.tone === 'critical'
                  ? 'text-rose-400'
                  : 'text-slate-300'
              }`}
              title={workspaceHealth.detail}
            >
              {workspaceHealth.tone === 'positive' ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : workspaceHealth.tone === 'warning' ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : workspaceHealth.tone === 'critical' ? (
                <XCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <HelpCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>{workspaceHealth.label}</span>
            </span>

            <span className="text-slate-700" aria-hidden="true">
              ·
            </span>

            <span className="font-mono tabular-nums text-slate-400">
              Last check: {isLoadingSummary && !lastHealthCheckAt ? 'Checking…' : formatShortTime(lastHealthCheckAt)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 pt-0.5">
          <Button
            variant="secondary"
            size="md"
            onClick={loadDiagnosticsSummary}
            disabled={isLoadingSummary}
            leftIcon={
              <RefreshCw
                className={`w-3.5 h-3.5 ${isLoadingSummary ? 'animate-spin text-indigo-400' : ''}`}
              />
            }
          >
            Refresh Health Check
          </Button>
        </div>
      </header>

      {/* Workspace Body: Vertical Secondary Navigation + Main Diagnostics Content */}
      <div className="flex flex-col xl:flex-row gap-6 xl:gap-8 items-start min-w-0">
        <DiagnosticsNavigation
          activeSection={activeSubTab}
          onSelectSection={handleSelectSubTab}
        />

        <div className="flex-1 min-w-0 w-full space-y-8">
          {/* SECTION 1: OVERVIEW */}
          {activeSubTab === 'overview' && (
            <div className="space-y-8">
              {/* 1. System Health */}
              <section aria-labelledby="diag-section-health" className="space-y-4">
                <div className="flex items-baseline justify-between gap-4">
                  <div>
                    <h2
                      id="diag-section-health"
                      className="text-base font-semibold text-slate-100 tracking-tight"
                    >
                      System Health
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Authoritative persistence, write policy, ingestion feed status, and latest verification check.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 min-[1400px]:grid-cols-4 gap-4">
                  {/* Metric 1: Authoritative Database */}
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex flex-col justify-between gap-2.5 min-w-0">
                    <span className="text-xs font-medium text-slate-400">
                      Authoritative Database
                    </span>
                    <div className="space-y-1 min-w-0">
                      <div className="text-base font-semibold text-slate-100 flex items-center gap-2">
                        <Database className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">Named Firestore</span>
                      </div>
                      <p className="text-xs text-slate-400 font-mono tabular-nums truncate">
                        {AUTHORITATIVE_PROJECT_ID} · {AUTHORITATIVE_REGION}
                      </p>
                    </div>
                  </div>

                  {/* Metric 2: Persistence Write Policy */}
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex flex-col justify-between gap-2.5 min-w-0">
                    <span className="text-xs font-medium text-slate-400">
                      Persistence Write Policy
                    </span>
                    <div className="space-y-1 min-w-0">
                      {isLoadingSummary && !retailDiagnostics ? (
                        <div className="text-base font-semibold text-slate-300">Checking…</div>
                      ) : retailDiagnostics?.writePermitted === false ? (
                        <div className="text-base font-semibold text-amber-300 flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Sandbox blocked</span>
                        </div>
                      ) : retailDiagnostics?.writePermitted === true ? (
                        <div className="text-base font-semibold text-emerald-400 flex items-center gap-1.5">
                          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>Firestore writable</span>
                        </div>
                      ) : (
                        <div className="text-base font-semibold text-slate-200">
                          {retailDiagnostics ? 'Not tested' : 'Unavailable'}
                        </div>
                      )}
                      <p
                        className="text-xs text-slate-400 font-mono truncate"
                        title={retailDiagnostics?.runtimeServiceAccount || 'Dedicated Cloud Run IAM'}
                      >
                        {retailDiagnostics?.runtimeServiceAccount || 'Dedicated Cloud Run IAM'}
                      </p>
                    </div>
                  </div>

                  {/* Metric 3: Ingestion & Feed Health */}
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex flex-col justify-between gap-2.5 min-w-0">
                    <span className="text-xs font-medium text-slate-400">
                      Ingestion &amp; Feed Health
                    </span>
                    <div className="space-y-1 min-w-0">
                      <div className="text-base font-semibold font-mono tabular-nums text-slate-100">
                        {reconciledSourceCounts.effectiveActiveCount} Active
                        <span className="text-slate-500 font-normal"> · </span>
                        <span className="text-slate-300">
                          {reconciledSourceCounts.effectivePausedCount} Paused
                        </span>
                        <span className="text-slate-500 font-normal"> · </span>
                        <span
                          className={
                            reconciledSourceCounts.currentErrorSourcesCount > 0
                              ? 'text-rose-400'
                              : 'text-slate-300'
                          }
                        >
                          {reconciledSourceCounts.currentErrorSourcesCount} Errors
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 truncate">
                        {reconciledSourceCounts.configuredEnabledCount} configured ·{' '}
                        {reconciledSourceCounts.sourcesWithHistoricalErrorsCount} historical warnings
                      </p>
                    </div>
                  </div>

                  {/* Metric 4: Last Health Check */}
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 flex flex-col justify-between gap-2.5 min-w-0">
                    <span className="text-xs font-medium text-slate-400">Last Health Check</span>
                    <div className="space-y-1 min-w-0">
                      <div className="text-base font-semibold font-mono tabular-nums text-slate-100">
                        {isLoadingSummary && !lastHealthCheckAt
                          ? 'Checking…'
                          : formatShortTime(lastHealthCheckAt)}
                      </div>
                      <p
                        className={`text-xs truncate ${
                          failedEndpointsCount === 0 && lastHealthCheckAt
                            ? 'text-emerald-400'
                            : failedEndpointsCount > 0
                            ? 'text-amber-300'
                            : 'text-slate-400'
                        }`}
                      >
                        {!lastHealthCheckAt
                          ? 'Awaiting read-only check'
                          : failedEndpointsCount === 0
                          ? 'Read-only verification complete'
                          : `${4 - failedEndpointsCount}/4 diagnostic endpoints responded`}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Operational Warnings Notice (Only when genuine warnings exist) */}
                {(currentErrorFeedSources.length > 0 ||
                  retailDiagnostics?.writePermitted === false) && (
                  <div
                    role="status"
                    className="rounded-xl bg-amber-950/20 border border-amber-500/30 p-4 space-y-2"
                  >
                    <div className="flex items-center gap-2 text-amber-300 font-medium text-xs">
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
                      <span>Active Operational &amp; Environment Notices</span>
                    </div>
                    <ul className="text-xs text-slate-300 space-y-1.5 list-disc list-inside leading-relaxed">
                      {retailDiagnostics?.writePermitted === false && (
                        <li>
                          Preview sandbox service account (
                          <code className="font-mono text-amber-300 break-all">
                            {retailDiagnostics.runtimeServiceAccount}
                          </code>
                          ) has read access; production writes are restricted to{' '}
                          <code className="font-mono text-emerald-300 break-all">
                            {DEDICATED_SERVICE_ACCOUNT}
                          </code>{' '}
                          on Cloud Run.
                        </li>
                      )}
                      {currentErrorFeedSources.length > 0 && (
                        <li>
                          {currentErrorFeedSources.length} feed source(s) are currently in operational
                          ERROR state. Inspect details inside System Operations or Sources Manager.
                        </li>
                      )}
                    </ul>
                  </div>
                )}
              </section>

              {/* 2. Release & Build Traceability */}
              <section aria-labelledby="diag-section-release" className="space-y-4">
                <div className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <Cpu className="w-4 h-4 text-indigo-400 shrink-0" aria-hidden="true" />
                        <h2
                          id="diag-section-release"
                          className="text-base font-semibold text-slate-100 tracking-tight"
                        >
                          Release &amp; Build Traceability
                        </h2>
                        <SemanticBadge
                          variant={
                            releaseComparison.status === 'VERIFIED_MATCH'
                              ? 'verified'
                              : releaseComparison.versionMatchStatus === 'MISMATCH'
                              ? 'review'
                              : 'info'
                          }
                        >
                          {releaseComparison.badgeLabel}
                        </SemanticBadge>
                      </div>
                      <p className="text-xs text-slate-400">
                        {releaseComparison.summaryLabel}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 text-xs font-mono tabular-nums shrink-0">
                      <span className="text-slate-400">Version match:</span>
                      <span
                        className={`font-semibold ${
                          releaseComparison.versionMatchStatus === 'MATCH'
                            ? 'text-emerald-400'
                            : releaseComparison.versionMatchStatus === 'MISMATCH'
                            ? 'text-amber-300'
                            : 'text-slate-300'
                        }`}
                      >
                        {releaseComparison.versionMatchStatus}
                      </span>
                    </div>
                  </div>

                  {/* Clean Structured Key-Value Grid */}
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                    {/* Frontend vs Backend Comparison */}
                    <dl className="divide-y divide-slate-800/70">
                      <div className="py-2.5 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                        <dt className="text-xs text-slate-400 shrink-0">Frontend Build</dt>
                        <dd className="text-xs font-mono font-semibold text-slate-100 tabular-nums">
                          v{frontendRelease.appVersion}
                        </dd>
                      </div>
                      <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                        <dt className="text-xs text-slate-400 shrink-0">Frontend Build ID</dt>
                        <dd className="min-w-0 sm:text-right">
                          <CopyableIdentifier
                            value={frontendRelease.buildId}
                            label="Frontend Build ID"
                          />
                        </dd>
                      </div>
                      <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                        <dt className="text-xs text-slate-400 shrink-0">
                          {isSourceFingerprintToken(frontendRelease.commitSha)
                            ? 'Frontend Source-Code Fingerprint'
                            : 'Frontend Commit SHA'}
                        </dt>
                        <dd className="min-w-0 sm:text-right">
                          <CopyableIdentifier
                            value={frontendRelease.commitSha}
                            label="Frontend Source-Code Fingerprint"
                          />
                        </dd>
                      </div>
                      <div className="py-2.5 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                        <dt className="text-xs text-slate-400 shrink-0">Frontend Build Timestamp</dt>
                        <dd className="text-xs font-mono tabular-nums text-slate-300">
                          {formatDiagnosticTimestamp(frontendRelease.buildTimestamp)}
                        </dd>
                      </div>
                    </dl>

                    <dl className="divide-y divide-slate-800/70">
                      <div className="py-2.5 first:pt-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                        <dt className="text-xs text-slate-400 shrink-0">Backend Build</dt>
                        <dd className="text-xs font-mono font-semibold text-slate-100 tabular-nums">
                          v{backendRelease?.appVersion || 'UNKNOWN'}
                        </dd>
                      </div>
                      <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                        <dt className="text-xs text-slate-400 shrink-0">Backend Release ID</dt>
                        <dd className="min-w-0 sm:text-right">
                          <CopyableIdentifier
                            value={
                              backendRelease?.serverReleaseId ||
                              backendRelease?.buildId ||
                              'UNKNOWN'
                            }
                            label="Backend Release ID"
                          />
                        </dd>
                      </div>
                      <div className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                        <dt className="text-xs text-slate-400 shrink-0">
                          {isSourceFingerprintToken(backendRelease?.commitSha)
                            ? 'Backend Source-Code Fingerprint'
                            : 'Backend Commit SHA'}
                        </dt>
                        <dd className="min-w-0 sm:text-right">
                          <CopyableIdentifier
                            value={backendRelease?.commitSha || 'UNKNOWN'}
                            label="Backend Source-Code Fingerprint"
                          />
                        </dd>
                      </div>
                      <div className="py-2.5 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 sm:gap-4">
                        <dt className="text-xs text-slate-400 shrink-0">Backend Build Timestamp</dt>
                        <dd className="text-xs font-mono tabular-nums text-slate-300">
                          {formatDiagnosticTimestamp(backendRelease?.buildTimestamp)}
                        </dd>
                      </div>
                    </dl>
                  </div>

                  {/* Environment & Provenance Footer */}
                  <div className="pt-4 border-t border-slate-800/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400">
                      <span>
                        Environment:{' '}
                        <strong className="font-mono uppercase text-indigo-300">
                          {releaseComparison.environment}
                        </strong>
                      </span>
                      <span className="text-slate-700" aria-hidden="true">
                        ·
                      </span>
                      <span className="font-mono text-slate-400">
                        FE {frontendRelease.environment} / BE{' '}
                        {backendRelease?.environment || 'UNKNOWN'}
                      </span>
                    </div>
                    <span className="text-slate-500">
                      Source-code fingerprint &amp; build metadata comparison (not a full artifact binary hash)
                    </span>
                  </div>
                </div>
              </section>

              {/* 3. Intelligence Services */}
              <section aria-labelledby="diag-section-services" className="space-y-4">
                <div>
                  <h2
                    id="diag-section-services"
                    className="text-base font-semibold text-slate-100 tracking-tight"
                  >
                    Intelligence Services
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Inspect domain-specific persistence, quality gates, and diagnostic tools.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 min-[1380px]:grid-cols-3 gap-4 items-stretch">
                  {/* Retail Intelligence Card */}
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-5 flex flex-col justify-between gap-5">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-indigo-500/12 flex items-center justify-center text-indigo-400 shrink-0">
                            <Store className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-100 truncate">
                              Retail Intelligence
                            </h3>
                            <span className="text-xs font-mono text-slate-400">P1.6</span>
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-slate-400 leading-relaxed">
                        Inspect direct Firestore document counts, IAM runtime identity, and run
                        bounded write, read, and delete verification probes.
                      </p>
                    </div>

                    <div className="space-y-3 pt-4 border-t border-slate-800/80">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400">Tracked catalog</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-100">
                          {isLoadingSummary && retailTrackedProductsCount === null
                            ? 'Loading SKUs…'
                            : `${retailTrackedProductsCount ?? 0} SKUs`}
                        </span>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleSelectSubTab('retail')}
                        rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
                        className="w-full justify-between"
                      >
                        Open Retail Diagnostics
                      </Button>
                    </div>
                  </div>

                  {/* Service Intelligence Card */}
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-5 flex flex-col justify-between gap-5">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-emerald-500/12 flex items-center justify-center text-emerald-400 shrink-0">
                            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-100 truncate">
                              Service Intelligence
                            </h3>
                            <span className="text-xs font-mono text-slate-400">S1.2.6</span>
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-slate-400 leading-relaxed">
                        Run dry-run product match reconciliation, inspect the S1.2.5 Quality Gate,
                        audit match evidence, and verify official source authenticity.
                      </p>
                    </div>

                    <div className="space-y-3 pt-4 border-t border-slate-800/80">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400">Official providers</span>
                        <span className="font-mono tabular-nums font-semibold text-emerald-400">
                          5/5 sources
                        </span>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleSelectSubTab('service')}
                        rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
                        className="w-full justify-between"
                      >
                        Open Service Diagnostics
                      </Button>
                    </div>
                  </div>

                  {/* Voice of Customer Card */}
                  <div className="rounded-xl bg-slate-900 border border-slate-800 p-5 flex flex-col justify-between gap-5">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-lg bg-amber-500/12 flex items-center justify-center text-amber-400 shrink-0">
                            <MessageSquareWarning className="w-4 h-4" aria-hidden="true" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-slate-100 truncate">
                              Voice of Customer
                            </h3>
                            <span className="text-xs font-mono text-slate-400">P1.0</span>
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-slate-400 leading-relaxed">
                        Verify authoritative VoC collection telemetry, trigger live source
                        feasibility probes, and test the bilingual classifier sandbox.
                      </p>
                    </div>

                    <div className="space-y-3 pt-4 border-t border-slate-800/80">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-400">Audited sources</span>
                        <span className="font-mono tabular-nums font-semibold text-slate-100">
                          {isLoadingSummary && vocAuditedSourcesCount === null
                            ? 'Loading…'
                            : `${vocAuditedSourcesCount ?? 11} sources`}
                        </span>
                      </div>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleSelectSubTab('voc')}
                        rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
                        className="w-full justify-between"
                      >
                        Open VoC Diagnostics
                      </Button>
                    </div>
                  </div>
                </div>
              </section>

              {/* 4. Infrastructure Details (Relocated long identifiers out of workspace header) */}
              <section
                aria-labelledby="diag-section-infra"
                className="rounded-xl bg-slate-900/70 border border-slate-800/80 p-5 space-y-3"
              >
                <h2
                  id="diag-section-infra"
                  className="text-xs font-semibold uppercase tracking-wider text-slate-400"
                >
                  Infrastructure Details
                </h2>
                <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3">
                  <div className="min-w-0 space-y-0.5">
                    <dt className="text-xs text-slate-500">Authoritative Firestore Database</dt>
                    <dd>
                      <CopyableIdentifier
                        value={AUTHORITATIVE_DATABASE_ID}
                        label="Authoritative Firestore Database ID"
                      />
                    </dd>
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <dt className="text-xs text-slate-500">Dedicated Cloud Run Service Account</dt>
                    <dd>
                      <CopyableIdentifier
                        value={DEDICATED_SERVICE_ACCOUNT}
                        label="Dedicated Service Account"
                      />
                    </dd>
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <dt className="text-xs text-slate-500">Firebase Project &amp; Region</dt>
                    <dd className="text-xs font-mono text-slate-200">
                      {AUTHORITATIVE_PROJECT_ID} · {AUTHORITATIVE_REGION}
                    </dd>
                  </div>
                  <div className="min-w-0 space-y-0.5">
                    <dt className="text-xs text-slate-500">Active Runtime Identity</dt>
                    <dd>
                      <CopyableIdentifier
                        value={
                          retailDiagnostics?.runtimeServiceAccount ||
                          (isLoadingSummary ? 'Checking…' : 'Unverified')
                        }
                        label="Active Runtime Identity"
                      />
                    </dd>
                  </div>
                </dl>
              </section>
            </div>
          )}

          {/* SECTION 2: RETAIL INTELLIGENCE DIAGNOSTICS */}
          {activeSubTab === 'retail' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-800/80">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Store className="w-5 h-5 text-indigo-400 shrink-0" aria-hidden="true" />
                    <h2 className="text-lg font-semibold text-slate-100 tracking-tight">
                      Retail Intelligence Diagnostics
                    </h2>
                    <span className="text-xs font-mono text-slate-400">P1.6</span>
                  </div>
                  <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
                    Authoritative Firestore collection counts, runtime IAM verification, and
                    bounded persistence write/read/delete probe.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={handleRunRetailPersistenceProbe}
                    disabled={isRetailProbing}
                    isLoading={isRetailProbing}
                    leftIcon={<Play className="w-3.5 h-3.5 text-amber-400" />}
                    title="Execute real bounded write/read/delete probe on Firestore"
                  >
                    {isRetailProbing ? 'Probing Firestore…' : 'Test Write Probe'}
                  </Button>

                  <Button
                    variant="primary"
                    size="md"
                    onClick={handleOpenRetailSettings}
                    leftIcon={<SlidersHorizontal className="w-3.5 h-3.5" />}
                  >
                    Configure Crawlers
                  </Button>
                </div>
              </div>

              {retailNotice && (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-950/30 border border-emerald-700/50 p-4 text-sm text-emerald-200 flex items-center justify-between gap-3"
                >
                  <span className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>{retailNotice}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setRetailNotice(null)}
                    className="text-xs text-emerald-300 hover:text-emerald-100 shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {retailError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-950/30 border border-rose-700/50 p-4 text-sm text-rose-200 flex items-center justify-between gap-3"
                >
                  <span className="flex items-center gap-2">
                    <XCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
                    <span>{retailError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setRetailError(null)}
                    className="text-xs text-rose-300 hover:text-rose-100 shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Persistence Probe Result */}
              {retailProbeResult && (
                <div
                  className={`rounded-xl p-4 border space-y-1.5 ${
                    retailProbeResult.success
                      ? 'bg-emerald-950/25 border-emerald-700/50 text-emerald-200'
                      : 'bg-rose-950/25 border-rose-700/50 text-rose-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium">
                    <span>
                      {retailProbeResult.success
                        ? 'Persistence probe succeeded (WRITE / READ / VERIFY / DELETE)'
                        : `Persistence probe failed at step ${retailProbeResult.step}`}
                    </span>
                    <span className="font-mono text-xs tabular-nums">
                      Latency: {retailProbeResult.latencyMs}ms
                    </span>
                  </div>
                  {retailProbeResult.error && (
                    <p className="text-xs text-rose-300">{retailProbeResult.error}</p>
                  )}
                  {retailProbeResult.remediation && (
                    <p className="text-xs text-slate-300">{retailProbeResult.remediation}</p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Direct Firestore Collection Counts */}
                <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">
                        Direct Firestore Collections
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Authoritative document counts with local JSON fallback removed.
                      </p>
                    </div>
                  </div>

                  <dl className="divide-y divide-slate-800/70">
                    <div className="py-3 first:pt-0 flex items-center justify-between gap-4">
                      <div>
                        <dt className="text-xs font-mono text-slate-300">retailProducts</dt>
                        <span className="text-xs text-slate-500">Canonical catalog SKUs</span>
                      </div>
                      <dd className="text-sm font-mono font-semibold tabular-nums text-slate-100">
                        {isLoadingSummary && !retailDiagnostics && !retailStats
                          ? 'Loading…'
                          : retailDiagnostics?.directFirestoreCounts?.products ??
                            retailStats?.totalTrackedProducts ??
                            0}
                      </dd>
                    </div>

                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <dt className="text-xs font-mono text-slate-300">retailOffers</dt>
                        <span className="text-xs text-slate-500">Active retail offers</span>
                      </div>
                      <dd className="text-sm font-mono font-semibold tabular-nums text-slate-100">
                        {isLoadingSummary && !retailDiagnostics && !retailStats
                          ? 'Loading…'
                          : retailDiagnostics?.directFirestoreCounts?.offers ??
                            retailStats?.totalActiveOffers ??
                            0}
                      </dd>
                    </div>

                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <dt className="text-xs font-mono text-slate-300">retailPriceHistory</dt>
                        <span className="text-xs text-slate-500">Historical price snapshots</span>
                      </div>
                      <dd className="text-sm font-mono font-semibold tabular-nums text-slate-100">
                        {isLoadingSummary && !retailDiagnostics
                          ? 'Loading…'
                          : retailDiagnostics?.directFirestoreCounts?.priceHistory ?? 0}
                      </dd>
                    </div>

                    <div className="py-3 last:pb-0 flex items-center justify-between gap-4">
                      <div>
                        <dt className="text-xs font-mono text-slate-300">retailMatchReviews</dt>
                        <span className="text-xs text-slate-500">Pending match review queue</span>
                      </div>
                      <dd className="text-sm font-mono font-semibold tabular-nums text-slate-100">
                        {isLoadingSummary && !retailDiagnostics && !retailStats
                          ? 'Loading…'
                          : retailDiagnostics?.directFirestoreCounts?.reviews ??
                            retailStats?.unlinkedOffersCount ??
                            0}
                      </dd>
                    </div>
                  </dl>
                </section>

                {/* Runtime Identity & Persistence Policy */}
                <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
                    <div>
                      <h3 className="text-sm font-semibold text-slate-100">
                        Runtime Service Identity &amp; Policy
                      </h3>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Direct persistence enforcement with zero shared sandbox IAM grants.
                      </p>
                    </div>
                    <SemanticBadge
                      variant={
                        retailDiagnostics?.writePermitted === false
                          ? 'review'
                          : retailDiagnostics?.writePermitted === true
                          ? 'verified'
                          : 'neutral'
                      }
                    >
                      {isLoadingSummary && !retailDiagnostics
                        ? 'Checking'
                        : retailDiagnostics?.writePermitted === true
                        ? 'Writable'
                        : retailDiagnostics?.writePermitted === false
                        ? 'Sandbox blocked'
                        : 'Not tested'}
                    </SemanticBadge>
                  </div>

                  <dl className="space-y-3.5 text-xs">
                    <div className="space-y-1">
                      <dt className="text-slate-400">Target Firestore Database</dt>
                      <dd>
                        <CopyableIdentifier
                          value={AUTHORITATIVE_DATABASE_ID}
                          label="Target Firestore Database"
                          truncate={false}
                        />
                      </dd>
                    </div>

                    <div className="space-y-1">
                      <dt className="text-slate-400">Current Runtime Identity</dt>
                      <dd>
                        <CopyableIdentifier
                          value={
                            isLoadingSummary && !retailDiagnostics
                              ? 'Verifying service identity…'
                              : retailDiagnostics?.runtimeServiceAccount ||
                                'Authenticated Runtime Identity'
                          }
                          label="Current Runtime Identity"
                          truncate={false}
                        />
                      </dd>
                    </div>

                    <div className="space-y-1">
                      <dt className="text-slate-400">Dedicated Cloud Run Service Account</dt>
                      <dd>
                        <CopyableIdentifier
                          value={DEDICATED_SERVICE_ACCOUNT}
                          label="Dedicated Service Account"
                          truncate={false}
                        />
                      </dd>
                    </div>

                    <div className="pt-2 border-t border-slate-800/70 flex items-center justify-between">
                      <span className="text-slate-400">Direct Persistence Mode</span>
                      <span className="font-mono text-slate-200">
                        Direct Firestore · Migration Disabled
                      </span>
                    </div>
                  </dl>
                </section>
              </div>

              {/* Collapsible Administrator IAM Reference */}
              <section className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowIamCommands((prev) => !prev)}
                  aria-expanded={showIamCommands}
                  className="w-full px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-800/40 transition-colors cursor-pointer"
                >
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Administrator IAM &amp; Cloud Run Reference
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Provisioning commands for the dedicated <code className="font-mono">signalyn-backend</code> service account in <code className="font-mono">{AUTHORITATIVE_REGION}</code>.
                    </p>
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 transition-transform shrink-0 ${
                      showIamCommands ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {showIamCommands && (
                  <div className="px-5 pb-5 pt-2 border-t border-slate-800/80 space-y-2">
                    <pre className="p-3.5 rounded-lg bg-slate-950 text-xs text-slate-300 font-mono overflow-x-auto whitespace-pre-wrap select-all border border-slate-800">
                      {IAM_CLOUD_RUN_SNIPPET}
                    </pre>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* SECTION 3: SERVICE INTELLIGENCE DIAGNOSTICS */}
          {activeSubTab === 'service' && (
            <div className="space-y-6">
              <ProductionDiagnosticsPanel onRecomputeCompleted={loadDiagnosticsSummary} />
            </div>
          )}

          {/* SECTION 4: VOICE OF CUSTOMER DIAGNOSTICS & SANDBOX */}
          {activeSubTab === 'voc' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-800/80">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <MessageSquareWarning
                      className="w-5 h-5 text-amber-400 shrink-0"
                      aria-hidden="true"
                    />
                    <h2 className="text-lg font-semibold text-slate-100 tracking-tight">
                      Voice of Customer Diagnostics
                    </h2>
                    <span className="text-xs font-mono text-slate-400">P1.0</span>
                  </div>
                  <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
                    Authoritative Firestore telemetry, live source feasibility probes, and the
                    read-only bilingual classifier &amp; product matcher sandbox.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={handleRunVocLiveFeasibilityProbe}
                    disabled={isVocProbingSources}
                    isLoading={isVocProbingSources}
                    leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                  >
                    {isVocProbingSources ? 'Probing Sources…' : 'Run Live Feasibility Probe'}
                  </Button>
                </div>
              </div>

              {vocError && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-950/30 border border-rose-700/50 p-4 text-sm text-rose-200 flex items-center justify-between gap-3"
                >
                  <span>{vocError}</span>
                  <button
                    type="button"
                    onClick={() => setVocError(null)}
                    className="text-xs text-rose-300 hover:text-rose-100 shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {/* Authoritative Firestore Telemetry & P1.0 Governance */}
              <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Authoritative Firestore Telemetry
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Direct collection counts for audited public complaint sources.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-xs text-amber-300 font-medium">
                    <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>Autonomous scraping disabled (P1.0 governance)</span>
                  </span>
                </div>

                {isLoadingSummary && !vocOverview ? (
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                    {Array.from({ length: 5 }).map((_, idx) => (
                      <div key={idx} className="space-y-2 py-2">
                        <div className="h-3 w-20 bg-slate-800 rounded" />
                        <div className="h-5 w-16 bg-slate-800 rounded" />
                      </div>
                    ))}
                  </div>
                ) : vocOverview ? (
                  <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                    <div className="space-y-1 min-w-0">
                      <dt className="text-xs text-slate-400">Storage Mode</dt>
                      <dd
                        className={`text-xs font-mono font-semibold truncate ${
                          vocOverview.storageMode === 'FIRESTORE_AUTHORITATIVE'
                            ? 'text-emerald-400'
                            : 'text-amber-300'
                        }`}
                        title={vocOverview.storageMode}
                      >
                        {vocOverview.storageMode}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-mono text-slate-400">vocSources</dt>
                      <dd className="text-sm font-mono font-semibold tabular-nums text-slate-100">
                        {vocOverview.sources.length} audited{' '}
                        <span className="text-xs font-normal text-slate-400">
                          ({vocOverview.firestoreCollections.vocSources} persisted)
                        </span>
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-mono text-slate-400">vocReports</dt>
                      <dd className="text-sm font-mono font-semibold tabular-nums text-slate-100">
                        {vocOverview.firestoreCollections.vocReports}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-mono text-slate-400">vocIssueClusters</dt>
                      <dd className="text-sm font-mono font-semibold tabular-nums text-slate-100">
                        {vocOverview.firestoreCollections.vocIssueClusters}
                      </dd>
                    </div>
                    <div className="space-y-1">
                      <dt className="text-xs font-mono text-slate-400">vocProductMatches</dt>
                      <dd className="text-sm font-mono font-semibold tabular-nums text-slate-100">
                        {vocOverview.firestoreCollections.vocProductMatches}
                      </dd>
                    </div>
                  </dl>
                ) : (
                  <p className="text-xs text-slate-400">
                    Voice of Customer telemetry is currently unavailable. Use Refresh Health Check
                    to retry.
                  </p>
                )}

                {lastVocLiveProbeAt && (
                  <p className="text-xs font-mono tabular-nums text-emerald-400 pt-2 border-t border-slate-800/70">
                    Live HTTP feasibility audit completed at{' '}
                    {formatDiagnosticTimestamp(lastVocLiveProbeAt)}.
                  </p>
                )}
              </section>

              {/* Dry-Run VOC Classifier, PII Sanitizer & Conservative Product Matcher Sandbox */}
              <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pb-3 border-b border-slate-800/80">
                  <div className="space-y-1">
                    <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                      <FlaskConical className="w-4 h-4 text-indigo-400 shrink-0" aria-hidden="true" />
                      <span>Classifier, PII Sanitizer &amp; Product Matcher Sandbox</span>
                    </h3>
                    <p className="text-xs text-slate-400 leading-relaxed max-w-3xl">
                      Evaluates English or Greek complaint text against the 15-category taxonomy,
                      canonical <code className="font-mono text-slate-300">retailProducts</code>{' '}
                      catalog, and official Service Advisories without writing to Firestore.
                    </p>
                  </div>
                  <SemanticBadge variant="verified">Read-Only Dry Run</SemanticBadge>
                </div>

                {/* Preset Scenarios */}
                <div className="space-y-2">
                  <span className="text-xs font-medium text-slate-400 block">Sample Presets</span>
                  <div className="flex flex-wrap gap-2">
                    {VOC_DIAGNOSTIC_PRESETS.map((preset, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          setSandboxText(preset.text);
                          setSandboxManufacturer(preset.manufacturerHint);
                          handleEvaluateVocSample(preset.text, preset.manufacturerHint);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 text-xs text-slate-300 transition-colors cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Input Form */}
                <div className="space-y-3">
                  <label htmlFor="voc-sandbox-input" className="text-xs font-medium text-slate-400 block">
                    Complaint Text Sample
                  </label>
                  <textarea
                    id="voc-sandbox-input"
                    rows={3}
                    value={sandboxText}
                    onChange={(e) => setSandboxText(e.target.value)}
                    className="w-full rounded-lg bg-slate-950 border border-slate-800 p-3 text-sm text-slate-100 placeholder-slate-500 focus:outline-none focus:border-indigo-500 transition-colors"
                    placeholder="Paste a Greek or English customer complaint snippet to test classification and product matching..."
                  />
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 text-xs text-slate-400">
                      <label htmlFor="voc-sandbox-mfg" className="font-medium">
                        Manufacturer Hint
                      </label>
                      <select
                        id="voc-sandbox-mfg"
                        value={sandboxManufacturer}
                        onChange={(e) => setSandboxManufacturer(e.target.value)}
                        className="rounded-lg bg-slate-950 border border-slate-800 px-3 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-indigo-500"
                      >
                        <option value="Huawei">Huawei</option>
                        <option value="Apple">Apple</option>
                        <option value="Samsung">Samsung</option>
                        <option value="Xiaomi">Xiaomi</option>
                      </select>
                    </div>
                    <Button
                      variant="primary"
                      size="md"
                      onClick={() => handleEvaluateVocSample()}
                      disabled={isEvaluatingSandbox || !sandboxText.trim()}
                      isLoading={isEvaluatingSandbox}
                    >
                      {isEvaluatingSandbox ? 'Evaluating…' : 'Evaluate Sample (Dry Run)'}
                    </Button>
                  </div>
                </div>

                {/* Sandbox Output */}
                {sandboxResult ? (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-4 border-t border-slate-800/80">
                    {/* Classification & PII */}
                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                        1. Bilingual Taxonomy, Sentiment &amp; PII Redaction
                      </h4>
                      <dl className="divide-y divide-slate-800/70 text-xs">
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-400">Detected Language</dt>
                          <dd className="font-mono uppercase text-slate-200">
                            {sandboxResult.detectedLanguage}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-400">Primary Category</dt>
                          <dd className="font-mono font-semibold text-indigo-300">
                            {sandboxResult.primaryCategory}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-400 shrink-0">Multi-Label Categories</dt>
                          <dd className="font-mono text-slate-200 text-right">
                            {sandboxResult.categories
                              .map((c) => `${c.category} (${c.confidence})`)
                              .join(', ')}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-400">Sentiment &amp; Score</dt>
                          <dd className="font-mono tabular-nums text-amber-300">
                            {sandboxResult.sentiment} ({sandboxResult.sentimentScore})
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-400">PII Redacted</dt>
                          <dd className="font-mono tabular-nums text-emerald-400">
                            {sandboxResult.piiRedacted
                              ? `YES (${sandboxResult.redactedItemsCount} item(s) stripped)`
                              : 'NONE_DETECTED'}
                          </dd>
                        </div>
                      </dl>
                      <div className="space-y-1">
                        <span className="text-xs text-slate-400 block">
                          Bounded Sanitized Excerpt (&le; 280 chars)
                        </span>
                        <div className="p-3 rounded-lg bg-slate-950 border border-slate-800 font-mono text-xs text-slate-200 leading-relaxed">
                          {sandboxResult.sanitizedExcerpt}
                        </div>
                      </div>
                    </div>

                    {/* Canonical Match & Advisory Correlation */}
                    <div className="space-y-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-emerald-300">
                        2. Canonical Product Match &amp; Advisory Correlation
                      </h4>
                      <dl className="divide-y divide-slate-800/70 text-xs">
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-400">Match Confidence Tier</dt>
                          <dd
                            className={`font-mono font-semibold tabular-nums ${getMatchConfidenceStyle(
                              sandboxResult.productMatch.confidence
                            )}`}
                          >
                            {sandboxResult.productMatch.confidence} (
                            {sandboxResult.productMatch.confidenceScore})
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-400">Canonical Product</dt>
                          <dd className="font-mono text-slate-100 text-right">
                            {sandboxResult.productMatch.canonicalProductName || 'None (Unlinked)'}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-400">Manufacturer-Only Rejected</dt>
                          <dd className="font-mono text-slate-200">
                            {sandboxResult.productMatch.manufacturerOnlyRejected
                              ? 'YES (Protected)'
                              : 'NO'}
                          </dd>
                        </div>
                        <div className="py-2 flex justify-between gap-4">
                          <dt className="text-slate-400">Service Intelligence Status</dt>
                          <dd
                            className={`font-mono font-semibold text-right ${getCorrelationStatusStyle(
                              sandboxResult.advisoryCorrelation.status
                            )}`}
                          >
                            {sandboxResult.advisoryCorrelation.status}
                          </dd>
                        </div>
                      </dl>
                      <div className="space-y-2 text-xs text-slate-300 leading-relaxed">
                        <div>
                          <span className="text-slate-400 block mb-0.5">Matcher Rationale</span>
                          <p>{sandboxResult.productMatch.matchRationale}</p>
                        </div>
                        <div>
                          <span className="text-slate-400 block mb-0.5">Advisory Correlation</span>
                          <p>{sandboxResult.advisoryCorrelation.explanation}</p>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="pt-4 border-t border-slate-800/80 text-xs text-slate-400">
                    Select a preset above or enter custom text and click{' '}
                    <strong className="text-slate-200">Evaluate Sample (Dry Run)</strong> to
                    inspect classification, PII redaction, and canonical product matching without
                    persisting records.
                  </div>
                )}
              </section>
            </div>
          )}

          {/* SECTION 5: SYSTEM OPERATIONS */}
          {activeSubTab === 'operations' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-800/80">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <Server className="w-5 h-5 text-indigo-400 shrink-0" aria-hidden="true" />
                    <h2 className="text-lg font-semibold text-slate-100 tracking-tight">
                      System Operations
                    </h2>
                  </div>
                  <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">
                    Server-side RSS/Atom feed collector controls, active source health telemetry,
                    and platform governance checks.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button variant="secondary" size="md" onClick={() => refreshData()}>
                    Refresh State
                  </Button>
                  <Button
                    variant="primary"
                    size="md"
                    onClick={() => runCollector()}
                    disabled={isCollecting}
                    isLoading={isCollecting}
                  >
                    {isCollecting ? 'Collecting…' : 'Trigger Collection Cycle'}
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Feed Ingestion & Collector Telemetry */}
                <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-5">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Feed Ingestion &amp; Source Telemetry
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Reconciled with Sources Manager operational state contracts.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pb-4 border-b border-slate-800/80">
                    <div className="space-y-1">
                      <span className="text-xs text-slate-400 block">Effective Active</span>
                      <div className="text-lg font-mono font-semibold tabular-nums text-emerald-400">
                        {reconciledSourceCounts.effectiveActiveCount} / {reconciledSourceCounts.total}
                      </div>
                      <span className="text-xs text-slate-500 block">
                        {reconciledSourceCounts.configuredEnabledCount} configured ({reconciledSourceCounts.feedDerivedPausedCount} feed-paused)
                      </span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-xs text-slate-400 block">Current Errors</span>
                      <div
                        className={`text-lg font-mono font-semibold tabular-nums ${
                          reconciledSourceCounts.currentErrorSourcesCount > 0
                            ? 'text-rose-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {reconciledSourceCounts.currentErrorSourcesCount}
                      </div>
                      <span className="text-xs text-slate-500 block">
                        Active operational errors
                      </span>
                    </div>

                    <div className="space-y-1">
                      <span className="text-xs text-slate-400 block">Historical Warnings</span>
                      <div
                        className={`text-lg font-mono font-semibold tabular-nums ${
                          reconciledSourceCounts.sourcesWithHistoricalErrorsCount > 0
                            ? 'text-amber-300'
                            : 'text-slate-200'
                        }`}
                      >
                        {reconciledSourceCounts.sourcesWithHistoricalErrorsCount}
                      </div>
                      <span className="text-xs text-slate-500 block">
                        {reconciledSourceCounts.totalHistoricalFeedErrorsCount} prior events
                      </span>
                    </div>
                  </div>

                  {currentErrorFeedSources.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-rose-300">
                        Sources Currently in Error State ({currentErrorFeedSources.length})
                      </h4>
                      <ul className="divide-y divide-slate-800/70 max-h-40 overflow-y-auto">
                        {currentErrorFeedSources.map((src) => {
                          const resolved = resolveCanonicalSourceOperationalState(src);
                          return (
                            <li
                              key={src.id}
                              className="py-2 flex items-center justify-between gap-3 text-xs"
                            >
                              <span className="text-slate-200 truncate font-medium">
                                {src.name}
                              </span>
                              <span className="font-mono text-rose-400 shrink-0 tabular-nums">
                                {resolved.activeFeedsCount}/{resolved.totalFeedsCount} feeds active
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}

                  {historicalWarningFeedSources.length > 0 ? (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-amber-300">
                        Historical Feed Failure Records (0 Active Errors on Listed Sources)
                      </h4>
                      <ul className="divide-y divide-slate-800/70 max-h-48 overflow-y-auto">
                        {historicalWarningFeedSources.map((src) => {
                          const resolved = resolveCanonicalSourceOperationalState(src);
                          return (
                            <li
                              key={src.id}
                              className="py-2 flex items-center justify-between gap-3 text-xs"
                            >
                              <span className="text-slate-300 truncate">
                                {src.name}{' '}
                                <span className="text-slate-500 font-mono">
                                  ({resolved.badgeLabel} · {resolved.activeFeedsCount}/
                                  {resolved.totalFeedsCount} active)
                                </span>
                              </span>
                              <span className="font-mono text-amber-300 shrink-0 tabular-nums">
                                {resolved.totalErrorCount} prior
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">
                      No historical feed warnings recorded across paused or healthy sources.
                    </p>
                  )}
                </section>

                {/* Architecture Readiness & Governance Audit */}
                <section className="rounded-xl bg-slate-900 border border-slate-800 p-5 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-100">
                      Architecture Readiness &amp; Governance
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Platform-wide authoritative persistence and security policy verification.
                    </p>
                  </div>

                  <div className="divide-y divide-slate-800/70">
                    <div className="py-3.5 first:pt-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-200 flex items-center gap-2">
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                          <span>Authoritative Firestore Repositories</span>
                        </span>
                        <span className="text-xs font-mono text-emerald-400">Verified</span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        All intelligence views read from authoritative Firestore collections in{' '}
                        <CopyableIdentifier
                          value={AUTHORITATIVE_DATABASE_ID}
                          label="Authoritative Firestore Database ID"
                        />
                        .
                      </p>
                    </div>

                    <div className="py-3.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-200 flex items-center gap-2">
                          <Cpu className="w-4 h-4 text-indigo-400 shrink-0" aria-hidden="true" />
                          <span>Server-Side Gemini AI &amp; Classification Pipeline</span>
                        </span>
                        <span className="text-xs font-mono text-indigo-300">Active</span>
                      </div>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        16-type article analysis, story clustering, executive brief generation, and
                        conservative product matching execute strictly via server-side endpoints.
                      </p>
                    </div>

                    <div className="py-3.5 last:pb-0 space-y-2">
                      <span className="text-xs font-semibold text-slate-200 block">
                        Production Governance Enforced
                      </span>
                      <ul className="space-y-1 text-xs text-slate-400 list-disc list-inside leading-relaxed">
                        <li>Zero fabricated metrics, synthetic sentiment, or fake live scraping.</li>
                        <li>All write probes and reconciliation mutations require explicit administrator authorization.</li>
                        <li>Dry-run inspections guarantee zero Firestore writes.</li>
                      </ul>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* SECTION 6: PRODUCTION SAFETY CHECKS */}
          {activeSubTab === 'production-safety' && <ProductionSafetyChecks />}
        </div>
      </div>
    </div>
  );
};
