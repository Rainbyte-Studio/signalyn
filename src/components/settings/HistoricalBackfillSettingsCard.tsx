import React from 'react';
import {
  Database,
  ArrowRight,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { useHistoricalBackfillSnapshot } from '../../hooks/useHistoricalBackfillSnapshot';
import {
  deriveDailyPipelineProtectionStatus,
  deriveHistoricalBackfillMetrics,
  deriveHistoricalBackfillOperationalStatus,
  type HistoricalBackfillCheckpointSummary,
} from '../../utils/historicalBackfillSummary';
import type {
  BacklogInventory,
  GeminiQuotaStatus,
  HistoricalBackfillConfig,
} from '../../types';

interface HistoricalBackfillSettingsCardProps {
  canManage: boolean;
}

export interface HistoricalBackfillSettingsCardViewProps {
  canManage: boolean;
  inventory: BacklogInventory | null;
  backfillConfig: HistoricalBackfillConfig | null;
  checkpoint: HistoricalBackfillCheckpointSummary | null;
  quotaStatus: GeminiQuotaStatus | null;
  pipelineActive: boolean;
  isLoading: boolean;
  errorMessage: string | null;
  onOpenWorkspace: () => void;
  onRefresh: () => void;
}

export const HistoricalBackfillSettingsCardView: React.FC<
  HistoricalBackfillSettingsCardViewProps
> = ({
  canManage,
  inventory,
  backfillConfig,
  checkpoint,
  quotaStatus,
  pipelineActive,
  isLoading,
  errorMessage,
  onOpenWorkspace,
  onRefresh,
}) => {
  const isInitialLoading = isLoading && !inventory && !errorMessage;
  const hasLoadError = Boolean(errorMessage) && !inventory;

  const metrics = deriveHistoricalBackfillMetrics(inventory);
  const operationalStatus = deriveHistoricalBackfillOperationalStatus({
    config: backfillConfig,
    checkpoint,
    pipelineActive,
    quotaStatus,
    scheduleLabel: metrics.dailyPipelineScheduleLabel,
  });
  const dailyProtection = deriveDailyPipelineProtectionStatus({
    pipelineActive,
    dailyPipelineReserved: metrics.dailyPipelineReserved,
    scheduleLabel: metrics.dailyPipelineScheduleLabel,
  });

  return (
    <section
      aria-label="Historical Backfill Summary"
      className="p-5 bg-slate-900 border border-slate-800 rounded-xl space-y-4 shadow-sm"
    >
      {/* Header Row: Title, Operational Status, Refresh & Workspace Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-indigo-600/20 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-slate-100">Historical Backfill</h3>
              {!isInitialLoading && !hasLoadError && (
                <span
                  data-testid="backfill-operational-status"
                  className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap shrink-0 ${operationalStatus.badgeClass}`}
                >
                  {operationalStatus.label}
                </span>
              )}
              {!isInitialLoading && !hasLoadError && (
                <span className="text-[11px] text-slate-400">
                  {operationalStatus.subLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
              Analyze archived articles across strategic hardware categories while preserving daily update schedules.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            aria-label="Refresh historical backfill status"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-slate-100 text-xs font-medium transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Refresh</span>
          </button>

          {canManage && (
            <button
              type="button"
              onClick={onOpenWorkspace}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold shadow-xs transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <span>Open Historical Backfill</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Inline Error Banner with Recovery Retry */}
      {errorMessage && (
        <div
          role="alert"
          className="px-3.5 py-2.5 rounded-lg bg-rose-950/35 border border-rose-800/60 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-100 text-[11px] font-semibold transition cursor-pointer shrink-0 disabled:opacity-50"
          >
            Retry
          </button>
        </div>
      )}

      {/* 5 Explicit Canonical Metrics Grid (Zero Overlap) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        {/* 1. Pending Automatic Analysis */}
        <div className="p-3.5 bg-slate-950/50 border border-slate-800/80 rounded-lg flex flex-col justify-between space-y-1.5">
          <span className="text-[11px] font-medium text-slate-400 block">
            Pending Automatic Analysis
          </span>
          {isInitialLoading ? (
            <div className="h-7 w-14 rounded bg-slate-800 animate-pulse" aria-hidden="true" />
          ) : (
            <span
              data-testid="metric-pending-automatic-analysis"
              className={`text-xl font-bold font-mono tabular-nums ${
                hasLoadError || !inventory
                  ? 'text-slate-500'
                  : metrics.pendingAutomaticAnalysis > 0
                  ? 'text-indigo-300'
                  : 'text-slate-100'
              }`}
            >
              {hasLoadError || !inventory
                ? '—'
                : metrics.pendingAutomaticAnalysis.toLocaleString()}
            </span>
          )}
          <span className="text-[11px] text-slate-500 block">
            {isInitialLoading
              ? 'Checking automated queue'
              : hasLoadError || !inventory
              ? 'Unavailable'
              : metrics.pendingAutomaticAnalysis === 0
              ? 'No automated backlog queued'
              : 'Eligible hardware backfill'}
          </span>
        </div>

        {/* 2. Articles Analyzed */}
        <div className="p-3.5 bg-slate-950/50 border border-slate-800/80 rounded-lg flex flex-col justify-between space-y-1.5">
          <span className="text-[11px] font-medium text-slate-400 block">
            Articles Analyzed
          </span>
          {isInitialLoading ? (
            <div className="h-7 w-16 rounded bg-slate-800 animate-pulse" aria-hidden="true" />
          ) : (
            <span
              data-testid="metric-articles-analyzed"
              className="text-xl font-bold font-mono tabular-nums text-emerald-300"
            >
              {hasLoadError || !inventory
                ? '—'
                : metrics.articlesAnalyzed.toLocaleString()}
            </span>
          )}
          <span className="text-[11px] text-slate-500 block">Completed coverage</span>
        </div>

        {/* 3. Historical Articles Requiring Review */}
        <div className="p-3.5 bg-slate-950/50 border border-slate-800/80 rounded-lg flex flex-col justify-between space-y-1.5">
          <span className="text-[11px] font-medium text-slate-400 block">
            Historical Articles Requiring Review
          </span>
          {isInitialLoading ? (
            <div className="h-7 w-12 rounded bg-slate-800 animate-pulse" aria-hidden="true" />
          ) : (
            <span
              data-testid="metric-historical-requiring-review"
              className={`text-xl font-bold font-mono tabular-nums ${
                hasLoadError || !inventory
                  ? 'text-slate-500'
                  : metrics.historicalArticlesRequiringReview > 0
                  ? 'text-amber-300'
                  : 'text-emerald-300'
              }`}
            >
              {hasLoadError || !inventory
                ? '—'
                : metrics.historicalArticlesRequiringReview.toLocaleString()}
            </span>
          )}
          <span className="text-[11px] text-slate-500 block">
            {isInitialLoading
              ? 'Checking failed articles'
              : hasLoadError || !inventory
              ? 'Unavailable'
              : metrics.historicalArticlesRequiringReview > 0
              ? 'Excluded from auto-analysis · Manual review'
              : 'No items requiring review'}
          </span>
        </div>

        {/* 4. Corporate / Uncertain */}
        <div className="p-3.5 bg-slate-950/50 border border-slate-800/80 rounded-lg flex flex-col justify-between space-y-1.5">
          <span className="text-[11px] font-medium text-slate-400 block">
            Corporate / Uncertain
          </span>
          {isInitialLoading ? (
            <div className="h-7 w-14 rounded bg-slate-800 animate-pulse" aria-hidden="true" />
          ) : (
            <span
              data-testid="metric-corporate-uncertain"
              className="text-xl font-bold font-mono tabular-nums text-amber-300"
            >
              {hasLoadError || !inventory
                ? '—'
                : metrics.corporateUncertain.toLocaleString()}
            </span>
          )}
          <span className="text-[11px] text-slate-500 block">Held for strategic review</span>
        </div>

        {/* 5. Daily Pipeline Protected */}
        <div className="p-3.5 bg-slate-950/50 border border-slate-800/80 rounded-lg flex flex-col justify-between space-y-1.5">
          <span className="text-[11px] font-medium text-slate-400 block">
            Daily Pipeline Protected
          </span>
          {isInitialLoading ? (
            <div className="h-7 w-24 rounded bg-slate-800 animate-pulse" aria-hidden="true" />
          ) : (
            <span
              data-testid="metric-daily-pipeline-protected"
              className={`text-sm font-semibold flex items-center gap-1.5 pt-0.5 ${
                dailyProtection.isRunning ? 'text-amber-300' : 'text-emerald-300'
              }`}
            >
              <CheckCircle2
                className={`w-4 h-4 shrink-0 ${
                  dailyProtection.isRunning ? 'text-amber-400' : 'text-emerald-400'
                }`}
              />
              <span>{dailyProtection.label}</span>
            </span>
          )}
          <span
            data-testid="metric-daily-pipeline-schedule"
            className="text-[11px] text-slate-500 block font-mono tabular-nums"
          >
            {dailyProtection.detail}
          </span>
        </div>
      </div>

      {/* Footer Context & Direct Workspace Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs text-slate-400">
        <p className="leading-relaxed">
          Manage manual batches, review failed articles, and inspect historical coverage from the{' '}
          <button
            type="button"
            onClick={onOpenWorkspace}
            className="text-indigo-400 hover:underline font-semibold cursor-pointer"
          >
            Historical Backfill
          </button>{' '}
          workspace.
        </p>
        {!isInitialLoading && !hasLoadError && inventory && metrics.preservedReferenceArticles > 0 && (
          <span className="text-[11px] text-slate-500 font-mono tabular-nums shrink-0">
            {metrics.preservedReferenceArticles.toLocaleString()} preserved Brief references excluded
          </span>
        )}
      </div>
    </section>
  );
};

export const HistoricalBackfillSettingsCard: React.FC<HistoricalBackfillSettingsCardProps> = ({
  canManage,
}) => {
  const { setActiveTab } = useApp();
  const snapshot = useHistoricalBackfillSnapshot();

  return (
    <HistoricalBackfillSettingsCardView
      canManage={canManage}
      inventory={snapshot.inventory}
      backfillConfig={snapshot.backfillConfig}
      checkpoint={snapshot.checkpoint}
      quotaStatus={snapshot.quotaStatus}
      pipelineActive={snapshot.pipelineActive}
      isLoading={snapshot.loading}
      errorMessage={snapshot.error}
      onOpenWorkspace={() => setActiveTab('backfill')}
      onRefresh={() => {
        void snapshot.refresh();
      }}
    />
  );
};
