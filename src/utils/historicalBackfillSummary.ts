/**
 * Signalyn — Canonical Historical Backfill Metrics & Operational Status Selectors
 *
 * Single source of truth consumed by BOTH:
 * - Settings -> Historical Backfill (`HistoricalBackfillSettingsCard`)
 * - Historical Backfill workspace (`HistoricalBackfillSection`)
 *
 * Guarantees identical counter semantics, operational status labels, and Daily
 * Pipeline schedule/protection display across all views without duplicating
 * aggregation logic or overlapping queues.
 */

import type {
  BacklogInventory,
  GeminiQuotaStatus,
  HistoricalBackfillConfig,
} from '../types';

export const DAILY_PIPELINE_SCHEDULE_TIME = '06:00';
export const DAILY_PIPELINE_TIMEZONE = 'Europe/Athens';

export interface HistoricalBackfillCheckpointSummary {
  runId: string;
  isPaused: boolean;
  status?: string;
}

export interface HistoricalBackfillCanonicalMetrics {
  /** Historical articles genuinely eligible for automatic backfill batch selection (0 overlap with manual review-only failures or Corporate / Uncertain). */
  pendingAutomaticAnalysis: number;
  /** Historical PENDING strategic hardware articles eligible for automatic backfill. */
  pendingHistoricalStrategic: number;
  /** Historical FAILED articles that remain eligible for automatic backfill retry. */
  retryableAutomaticFailures: number;
  /** Successfully analyzed articles across all tracked categories. */
  articlesAnalyzed: number;
  /** Historical FAILED articles requiring administrator review/recovery (includes failed items excluded from automatic backfill, e.g., Daily Brief references or exhausted retries). */
  historicalArticlesRequiringReview: number;
  /** Failed articles excluded from automatic backfill retry (manual review / recovery / archival only). */
  manualReviewOnlyFailures: number;
  /** Archived failed historical articles (already resolved/retired from active review). */
  archivedFailures: number;
  /** Pending Corporate / Uncertain articles held conservatively for strategic review (never auto-analyzed by backfill). */
  corporateUncertain: number;
  /** Today's 24h Europe/Athens reporting window strategic articles reserved for the Daily Pipeline. */
  dailyPipelineReserved: number;
  /** Historical IN_SCOPE PENDING articles preserved for Daily Brief references and excluded from automatic backfill. */
  preservedReferenceArticles: number;
  /** Previously skipped out-of-scope articles. */
  skippedOutOfScope: number;
  /** Pending out-of-scope articles. */
  pendingOutOfScope: number;
  /** Denominator for strategic hardware analysis progress: analyzed + pendingAutomaticAnalysis + dailyPipelineReserved. */
  strategicTotal: number;
  /** Honest completion percentage (0% when strategicTotal is 0). */
  completionPct: number;
  /** Estimated manual batches required to clear pendingAutomaticAnalysis at the selected batch size. */
  estimatedBatchesRemaining: number;
  /** Configured Daily Pipeline schedule formatted with its authoritative timezone. */
  dailyPipelineScheduleLabel: string;
}

export type HistoricalBackfillOperationalState =
  | 'DISABLED'
  | 'ENABLED'
  | 'RUNNING'
  | 'PAUSED';

export interface HistoricalBackfillOperationalStatus {
  state: HistoricalBackfillOperationalState;
  /** Concise operational status badge label: Disabled | Enabled | Running | Paused */
  label: 'Disabled' | 'Enabled' | 'Running' | 'Paused';
  /** Secondary context explaining why the current state applies */
  subLabel: string;
  tone: 'neutral' | 'positive' | 'warning' | 'critical' | 'active';
  headline: string;
  detail: string;
  bannerToneClass: string;
  badgeClass: string;
  indicatorClass: string;
}

export interface DailyPipelineProtectionStatus {
  isRunning: boolean;
  label: string;
  scheduleLabel: string;
  detail: string;
}

export function formatDailyPipelineSchedule(
  schedule?: { time?: string; timezone?: string } | null
): string {
  const time = schedule?.time?.trim() || DAILY_PIPELINE_SCHEDULE_TIME;
  const timezone = schedule?.timezone?.trim() || DAILY_PIPELINE_TIMEZONE;
  return `${time} ${timezone}`;
}

export function deriveHistoricalBackfillMetrics(
  inventory: BacklogInventory | null | undefined,
  batchSize = 20
): HistoricalBackfillCanonicalMetrics {
  const scheduleLabel = formatDailyPipelineSchedule(inventory?.dailyPipelineSchedule);

  if (!inventory) {
    return {
      pendingAutomaticAnalysis: 0,
      pendingHistoricalStrategic: 0,
      retryableAutomaticFailures: 0,
      articlesAnalyzed: 0,
      historicalArticlesRequiringReview: 0,
      manualReviewOnlyFailures: 0,
      archivedFailures: 0,
      corporateUncertain: 0,
      dailyPipelineReserved: 0,
      preservedReferenceArticles: 0,
      skippedOutOfScope: 0,
      pendingOutOfScope: 0,
      strategicTotal: 0,
      completionPct: 0,
      estimatedBatchesRemaining: 0,
      dailyPipelineScheduleLabel: scheduleLabel,
    };
  }

  const articlesAnalyzed = inventory.alreadyAnalyzedArticles ?? 0;
  const pendingHistoricalStrategic =
    inventory.pendingHistoricalStrategicArticles ??
    inventory.pendingStrategicallyRelevantArticles ??
    0;
  const retryableAutomaticFailures = inventory.failedArticlesEligibleForRetry ?? 0;
  const manualReviewOnlyFailures = inventory.permanentFailures ?? 0;
  const archivedFailures = inventory.archivedFailedArticles ?? 0;
  const dailyPipelineReserved = inventory.pendingTodayStrategicArticles ?? 0;
  const corporateUncertain = inventory.pendingUncertainArticles ?? 0;
  const preservedReferenceArticles = inventory.preservedReferenceArticles ?? 0;
  const skippedOutOfScope = inventory.alreadySkippedArticles ?? 0;
  const pendingOutOfScope = inventory.pendingOutOfScopeArticles ?? 0;

  // Canonical automatic backfill queue: strictly matches selectHistoricalCandidates()
  const pendingAutomaticAnalysis =
    inventory.eligibleForAutomaticBackfill ??
    pendingHistoricalStrategic + retryableAutomaticFailures;

  // Canonical manual review queue: all active FAILED articles awaiting admin inspection/recovery
  const historicalArticlesRequiringReview =
    inventory.historicalArticlesRequiringReview ??
    inventory.actionableFailedArticles ??
    retryableAutomaticFailures + manualReviewOnlyFailures;

  const strategicTotal =
    articlesAnalyzed + pendingAutomaticAnalysis + dailyPipelineReserved;
  const completionPct =
    strategicTotal > 0
      ? Math.min(100, Math.round((articlesAnalyzed / strategicTotal) * 100))
      : 0;
  const safeBatchSize = Math.max(1, batchSize);
  const estimatedBatchesRemaining =
    pendingAutomaticAnalysis > 0
      ? Math.ceil(pendingAutomaticAnalysis / safeBatchSize)
      : 0;

  return {
    pendingAutomaticAnalysis,
    pendingHistoricalStrategic,
    retryableAutomaticFailures,
    articlesAnalyzed,
    historicalArticlesRequiringReview,
    manualReviewOnlyFailures,
    archivedFailures,
    corporateUncertain,
    dailyPipelineReserved,
    preservedReferenceArticles,
    skippedOutOfScope,
    pendingOutOfScope,
    strategicTotal,
    completionPct,
    estimatedBatchesRemaining,
    dailyPipelineScheduleLabel: scheduleLabel,
  };
}

export function deriveHistoricalBackfillOperationalStatus(input: {
  config: HistoricalBackfillConfig | null | undefined;
  checkpoint?: HistoricalBackfillCheckpointSummary | null;
  pipelineActive?: boolean;
  quotaStatus?: GeminiQuotaStatus | null;
  executingBatch?: boolean;
  batchSize?: number;
  scheduleLabel?: string;
}): HistoricalBackfillOperationalStatus {
  const {
    config,
    checkpoint = null,
    pipelineActive = false,
    quotaStatus = null,
    executingBatch = false,
    batchSize = 20,
    scheduleLabel = formatDailyPipelineSchedule(),
  } = input;

  const enabled = config?.enabled === true;
  const isDefaultDisabled = config?.source !== 'persisted';
  const hasActiveRun = Boolean(checkpoint?.runId);
  const checkpointPaused = Boolean(checkpoint?.isPaused || checkpoint?.status === 'PAUSED');
  const checkpointRunning = Boolean(
    hasActiveRun && !checkpointPaused && checkpoint?.status === 'RUNNING'
  );

  if (executingBatch || (enabled && checkpointRunning && !pipelineActive)) {
    return {
      state: 'RUNNING',
      label: 'Running',
      subLabel: 'Processing manual batch',
      tone: 'active',
      headline: 'Analyzing historical batch...',
      detail: `Processing up to ${batchSize} archived articles in this manual batch. Daily Pipeline (${scheduleLabel}) retains priority.`,
      bannerToneClass: 'border-indigo-700/60 bg-indigo-950/30 text-indigo-200',
      badgeClass: 'bg-indigo-950/60 border-indigo-700/60 text-indigo-300',
      indicatorClass: 'bg-indigo-400',
    };
  }

  if (!enabled) {
    if (pipelineActive) {
      return {
        state: 'DISABLED',
        label: 'Disabled',
        subLabel: 'Daily update running',
        tone: 'warning',
        headline: 'Historical processing is disabled · Daily update in progress',
        detail: `Historical backfill remains disabled while today’s Daily Pipeline (${scheduleLabel}) executes.`,
        bannerToneClass: 'border-amber-800/60 bg-amber-950/25 text-amber-200',
        badgeClass: 'bg-slate-950 border-slate-700 text-slate-300',
        indicatorClass: 'bg-amber-400',
      };
    }
    if (quotaStatus?.statusLevel === 'EXHAUSTED') {
      return {
        state: 'DISABLED',
        label: 'Disabled',
        subLabel: 'Quota limit reached',
        tone: 'critical',
        headline: 'Historical processing is disabled · Gemini quota limit reached',
        detail: quotaStatus.userMessage,
        bannerToneClass: 'border-rose-800/60 bg-rose-950/25 text-rose-200',
        badgeClass: 'bg-slate-950 border-slate-700 text-slate-300',
        indicatorClass: 'bg-rose-400',
      };
    }
    return {
      state: 'DISABLED',
      label: 'Disabled',
      subLabel: isDefaultDisabled ? 'Disabled by default' : 'Disabled by administrator',
      tone: 'neutral',
      headline: isDefaultDisabled
        ? 'Historical processing is disabled by default'
        : 'Historical processing is disabled',
      detail:
        'SIGNALYN prioritizes current market intelligence, Stories, and the Daily Brief. Enable explicitly only when needed.',
      bannerToneClass: 'border-slate-700/80 bg-slate-900 text-slate-200',
      badgeClass: 'bg-slate-950 border-slate-700 text-slate-300',
      indicatorClass: 'bg-slate-400',
    };
  }

  // Historical processing is explicitly ENABLED below
  if (pipelineActive) {
    return {
      state: 'PAUSED',
      label: 'Paused',
      subLabel: 'Yielded to Daily Pipeline',
      tone: 'warning',
      headline: 'Paused for daily update',
      detail: `Historical processing is paused automatically until today’s Daily Pipeline (${scheduleLabel}) completes.`,
      bannerToneClass: 'border-amber-800/60 bg-amber-950/25 text-amber-200',
      badgeClass: 'bg-amber-950/50 border-amber-700/60 text-amber-300',
      indicatorClass: 'bg-amber-400',
    };
  }

  if (quotaStatus?.statusLevel === 'EXHAUSTED') {
    return {
      state: 'PAUSED',
      label: 'Paused',
      subLabel: 'Gemini quota limit reached',
      tone: 'critical',
      headline: 'Gemini quota limit reached',
      detail: quotaStatus.userMessage,
      bannerToneClass: 'border-rose-800/60 bg-rose-950/25 text-rose-200',
      badgeClass: 'bg-rose-950/50 border-rose-700/60 text-rose-300',
      indicatorClass: 'bg-rose-400',
    };
  }

  if (quotaStatus?.statusLevel === 'RESERVED_ONLY') {
    return {
      state: 'PAUSED',
      label: 'Paused',
      subLabel: 'Daily quota reserved',
      tone: 'warning',
      headline: 'Remaining daily quota reserved for Daily Intelligence',
      detail: quotaStatus.userMessage,
      bannerToneClass: 'border-amber-800/60 bg-amber-950/25 text-amber-200',
      badgeClass: 'bg-amber-950/50 border-amber-700/60 text-amber-300',
      indicatorClass: 'bg-amber-400',
    };
  }

  if (checkpointPaused) {
    return {
      state: 'PAUSED',
      label: 'Paused',
      subLabel: 'Checkpoint saved',
      tone: 'warning',
      headline: 'Historical analysis paused',
      detail: 'Progress is saved. Select Continue Analysis whenever you choose to proceed.',
      bannerToneClass: 'border-amber-800/50 bg-amber-950/20 text-amber-200',
      badgeClass: 'bg-amber-950/50 border-amber-700/60 text-amber-300',
      indicatorClass: 'bg-amber-400',
    };
  }

  return {
    state: 'ENABLED',
    label: 'Enabled',
    subLabel: 'Manual batches only',
    tone: 'positive',
    headline: 'Historical processing enabled (manual batches only)',
    detail: `Daily update scheduled for ${scheduleLabel}. Today’s articles and daily Gemini quota remain protected.`,
    bannerToneClass: 'border-slate-800 bg-slate-900/90 text-slate-200',
    badgeClass: 'bg-emerald-950/50 border-emerald-700/60 text-emerald-300',
    indicatorClass: 'bg-emerald-400',
  };
}

export function deriveDailyPipelineProtectionStatus(input: {
  pipelineActive?: boolean;
  dailyPipelineReserved?: number;
  scheduleLabel?: string;
}): DailyPipelineProtectionStatus {
  const scheduleLabel = input.scheduleLabel || formatDailyPipelineSchedule();
  const reserved = input.dailyPipelineReserved ?? 0;

  if (input.pipelineActive) {
    return {
      isRunning: true,
      label: 'Running · Protected',
      scheduleLabel,
      detail: `Active run holds priority lock (${scheduleLabel})`,
    };
  }

  return {
    isRunning: false,
    label: 'Protected',
    scheduleLabel,
    detail:
      reserved > 0
        ? `Runs at ${scheduleLabel} · ${reserved.toLocaleString()} today`
        : `Runs at ${scheduleLabel}`,
  };
}
