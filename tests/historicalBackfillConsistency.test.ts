/**
 * Regression Suite: Historical Backfill Counter Consistency, Single Source of Truth & Settings UI
 *
 * Verifies:
 * 1. Exact root-cause fix for the 0 vs 4 discrepancy:
 *    - Daily Brief–referenced FAILED articles are excluded from automatic Historical Backfill
 *      (both `getBacklogInventory()` and `previewEligibleArticles()` return 0 eligible automatic articles)
 *    - Those 4 articles are accurately counted in `historicalArticlesRequiringReview` / `actionableFailedArticles` (4)
 * 2. Exact non-overlapping accounting of Corporate / Uncertain articles (311) vs analyzed (990),
 *    pending automatic analysis (0), manual review (4), today's Daily Pipeline reserve (6),
 *    preserved Daily Brief references (55), and skipped out-of-scope (8).
 * 3. Unreferenced, non-excluded, retryable historical strategic FAILED articles ARE counted consistently
 *    in both `getBacklogInventory().eligibleForAutomaticBackfill` and `previewEligibleArticles()`.
 * 4. Operational status derivation (`Disabled`, `Enabled`, `Running`, `Paused`) and Daily Pipeline
 *    schedule with configured timezone (`06:00 Europe/Athens`).
 * 5. Settings UI (`HistoricalBackfillSettingsCardView`) loading, error, empty, populated, and
 *    post-review updated states with zero hardcoded example values.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { Article, BacklogInventory, HistoricalBackfillConfig } from '../src/types';

const mockState = vi.hoisted(() => {
  const articles = new Map<string, Article>();
  const briefReferencedIds = new Set<string>();

  const db = {
    collection: (name: string) => {
      if (name === 'articles') {
        const makeQuery = (startIdx = 0, lim = 100) => ({
          limit: (n: number) => makeQuery(startIdx, n),
          startAfter: (doc: { id: string }) => {
            const keys = [...articles.keys()];
            const idx = keys.indexOf(doc.id);
            return makeQuery(idx >= 0 ? idx + 1 : keys.length, lim);
          },
          get: async () => {
            const entries = [...articles.entries()].slice(startIdx, startIdx + lim);
            return {
              docs: entries.map(([id, data]) => ({
                id,
                data: () => ({ ...data }),
              })),
            };
          },
        });
        return makeQuery(0, 100);
      }
      return {
        get: async () => ({ docs: [] }),
        doc: () => ({
          get: async () => ({ exists: false, data: () => undefined }),
          collection: () => ({
            doc: () => ({ get: async () => ({ exists: false, data: () => undefined }) }),
            get: async () => ({ docs: [] }),
          }),
        }),
      };
    },
    doc: () => ({
      get: async () => ({ exists: false, data: () => undefined }),
    }),
  };

  return {
    articles,
    briefReferencedIds,
    db,
    reset() {
      articles.clear();
      briefReferencedIds.clear();
    },
  };
});

vi.mock('../src/server/serverFirestoreAdapter', () => ({
  getServerDb: () => mockState.db,
  cleanServerData: (v: unknown) => v,
}));

vi.mock('../src/server/backfill/backlogCleanupEngine', () => ({
  fetchArticlesForReadOnlyAudit: async () => [...mockState.articles.values()],
  classifyCorporateEcosystemSubtype: () => 'CORPORATE_STRATEGY',
  previewOutOfScopeCleanup: async () => ({ totalPendingScanned: 0, outOfScopeCandidatesCount: 0, sampleCandidates: [] }),
  executeOutOfScopeCleanup: async () => ({ dryRun: true, updatedCount: 0, eligibleOutOfScopeCount: 0, message: '' }),
  previewUncertainArticles: async () => ({ totalUncertainCount: 0, candidates: [] }),
}));

vi.mock('../src/server/backfill/historicalBacklogCleanupService', () => ({
  fetchBriefReferencedArticleIds: async () => new Set(mockState.briefReferencedIds),
}));

vi.mock('../src/server/analysisEngine', () => ({
  analyzeArticle: vi.fn(),
}));

import {
  getBacklogInventory,
  previewEligibleArticles,
} from '../src/server/backfill/backfillEngine';
import {
  deriveDailyPipelineProtectionStatus,
  deriveHistoricalBackfillMetrics,
  deriveHistoricalBackfillOperationalStatus,
  formatDailyPipelineSchedule,
} from '../src/utils/historicalBackfillSummary';
import { HistoricalBackfillSettingsCardView } from '../src/components/settings/HistoricalBackfillSettingsCard';

function makeArticle(id: string, overrides: Partial<Article> = {}): Article {
  return {
    id,
    title: 'Huawei Mate 70 flagship smartphone camera review',
    excerpt: 'Detailed smartphone launch analysis.',
    canonicalUrl: `https://example.com/${id}`,
    sourceId: 'src-test',
    sourceName: 'Test Source',
    publishedAt: '2026-11-10T10:00:00.000Z',
    collectedAt: '2026-11-10T10:05:00.000Z',
    updatedAt: '2026-11-10T10:05:00.000Z',
    language: 'en',
    market: 'Global',
    rawCategories: [],
    contentHash: `hash-${id}`,
    processingStatus: 'PENDING',
    ...overrides,
  };
}

beforeEach(() => {
  mockState.reset();
});

describe('Historical Backfill Consistency Audit & Single Source of Truth', () => {
  it('resolves the 0 vs 4 discrepancy: brief-referenced FAILED articles require manual review and are excluded from automatic backfill', async () => {
    const todayIso = new Date().toISOString();

    // 1. Analyzed historical articles
    mockState.articles.set(
      'art-analyzed-1',
      makeArticle('art-analyzed-1', {
        processingStatus: 'ANALYZED',
        relevanceCategory: 'SMARTPHONE',
      })
    );
    mockState.articles.set(
      'art-analyzed-2',
      makeArticle('art-analyzed-2', {
        processingStatus: 'ANALYZED',
        relevanceCategory: 'WEARABLE',
      })
    );

    // 2. Four historical FAILED articles referenced by Daily Briefs (exact production scenario)
    for (let i = 1; i <= 4; i++) {
      const id = `art-failed-brief-${i}`;
      mockState.articles.set(
        id,
        makeArticle(id, {
          title: `iPhone 20 Pro flagship smartphone update ${i}`,
          processingStatus: 'FAILED',
          analysisAttemptCount: 1,
          retryEligible: true,
          analysisError: '{"error":{"code":402,"message":"Your prepayment credits are depleted."}}',
          publishedAt: '2026-11-12T03:23:06.000Z',
        })
      );
      mockState.briefReferencedIds.add(id);
    }

    // 3. Corporate / Uncertain articles (tracked company, no hardware category signal)
    for (let i = 1; i <= 3; i++) {
      const id = `art-uncertain-${i}`;
      mockState.articles.set(
        id,
        makeArticle(id, {
          title: `Apple executive announces quarterly corporate strategy update ${i}`,
          excerpt: 'Financial outlook and leadership commentary.',
          processingStatus: 'PENDING',
          publishedAt: '2026-11-08T10:00:00.000Z',
        })
      );
    }

    // 4. Today's Daily Pipeline reserved strategic article
    mockState.articles.set(
      'art-today-1',
      makeArticle('art-today-1', {
        title: 'Samsung Galaxy Watch 8 wearable firmware rollout',
        processingStatus: 'PENDING',
        publishedAt: todayIso,
      })
    );

    // 5. Preserved historical Daily Brief–referenced PENDING article
    mockState.articles.set(
      'art-preserved-ref-1',
      makeArticle('art-preserved-ref-1', {
        title: 'Xiaomi 15 Ultra smartphone launch details',
        processingStatus: 'PENDING',
        publishedAt: '2026-11-05T10:00:00.000Z',
      })
    );
    mockState.briefReferencedIds.add('art-preserved-ref-1');

    // 6. Previously skipped out-of-scope article
    mockState.articles.set(
      'art-skipped-1',
      makeArticle('art-skipped-1', {
        title: 'Weekend football match highlights',
        processingStatus: 'SKIPPED_STRATEGIC_SCOPE',
        publishedAt: '2026-11-04T10:00:00.000Z',
      })
    );

    const [inventory, eligibleCandidates] = await Promise.all([
      getBacklogInventory(),
      previewEligibleArticles(20),
    ]);

    // Inventory and candidate selector MUST agree 100%: 0 articles eligible for automatic analysis
    expect(eligibleCandidates).toHaveLength(0);
    expect(inventory.pendingHistoricalStrategicArticles).toBe(0);
    expect(inventory.failedArticlesEligibleForRetry).toBe(0);
    expect(inventory.eligibleForAutomaticBackfill).toBe(0);

    // All 4 brief-referenced FAILED articles appear accurately in manual review (0 overlap with automatic queue)
    expect(inventory.actionableFailedArticles).toBe(4);
    expect(inventory.historicalArticlesRequiringReview).toBe(4);
    expect(inventory.permanentFailures).toBe(4);

    // Disjoint verification of all remaining queues (no double counting)
    expect(inventory.alreadyAnalyzedArticles).toBe(2);
    expect(inventory.pendingUncertainArticles).toBe(3);
    expect(inventory.pendingTodayStrategicArticles).toBe(1);
    expect(inventory.preservedReferenceArticles).toBe(1);
    expect(inventory.alreadySkippedArticles).toBe(1);
    expect(inventory.totalStoredArticles).toBe(12);
    expect(
      inventory.alreadyAnalyzedArticles +
        (inventory.pendingHistoricalStrategicArticles ?? 0) +
        (inventory.pendingTodayStrategicArticles ?? 0) +
        (inventory.preservedReferenceArticles ?? 0) +
        (inventory.pendingUncertainArticles ?? 0) +
        inventory.pendingOutOfScopeArticles +
        (inventory.alreadySkippedArticles ?? 0) +
        (inventory.actionableFailedArticles ?? 0) +
        (inventory.archivedFailedArticles ?? 0)
    ).toBe(inventory.totalStoredArticles);

    // 7-category reconciliation sums cleanly to totalStoredArticles
    const sevenCategorySum = Object.values(inventory.countsByCategory).reduce((a, b) => a + b, 0);
    expect(sevenCategorySum).toBe(inventory.totalStoredArticles);
    expect(inventory.countsByCategory.CORPORATE_UNCERTAIN).toBe(3);

    // Configured Daily Pipeline schedule metadata includes Europe/Athens timezone
    expect(inventory.dailyPipelineSchedule).toEqual({ time: '06:00', timezone: 'Europe/Athens' });

    // Shared selector consumed by both Settings and Workspace returns identical canonical numbers
    const metrics = deriveHistoricalBackfillMetrics(inventory, 20);
    expect(metrics.pendingAutomaticAnalysis).toBe(0);
    expect(metrics.articlesAnalyzed).toBe(2);
    expect(metrics.historicalArticlesRequiringReview).toBe(4);
    expect(metrics.corporateUncertain).toBe(3);
    expect(metrics.dailyPipelineReserved).toBe(1);
    expect(metrics.estimatedBatchesRemaining).toBe(0);
    expect(metrics.dailyPipelineScheduleLabel).toBe('06:00 Europe/Athens');
  });

  it('counts genuinely retryable unreferenced historical strategic FAILED articles identically across inventory and selector', async () => {
    mockState.articles.set(
      'art-retryable-1',
      makeArticle('art-retryable-1', {
        title: 'Huawei Watch GT 5 wearable battery test',
        processingStatus: 'FAILED',
        analysisAttemptCount: 1,
        retryEligible: true,
        publishedAt: '2026-11-06T09:00:00.000Z',
      })
    );
    mockState.articles.set(
      'art-pending-1',
      makeArticle('art-pending-1', {
        title: 'Apple AirPods Pro 3 wireless earbuds leak',
        processingStatus: 'PENDING',
        publishedAt: '2026-11-06T08:00:00.000Z',
      })
    );

    const [inventory, candidates] = await Promise.all([
      getBacklogInventory(),
      previewEligibleArticles(20),
    ]);

    expect(candidates.map((c) => c.id).sort()).toEqual(['art-pending-1', 'art-retryable-1']);
    expect(inventory.pendingHistoricalStrategicArticles).toBe(1);
    expect(inventory.failedArticlesEligibleForRetry).toBe(1);
    expect(inventory.eligibleForAutomaticBackfill).toBe(2);
    expect(inventory.historicalArticlesRequiringReview).toBe(1);

    const metrics = deriveHistoricalBackfillMetrics(inventory, 20);
    expect(metrics.pendingAutomaticAnalysis).toBe(2);
    expect(metrics.estimatedBatchesRemaining).toBe(1);
  });

  it('updates counters cleanly after administrator review archives failed articles', async () => {
    for (let i = 1; i <= 4; i++) {
      const id = `art-review-${i}`;
      mockState.articles.set(
        id,
        makeArticle(id, {
          processingStatus: 'FAILED',
          analysisAttemptCount: 1,
          retryEligible: true,
        })
      );
      mockState.briefReferencedIds.add(id);
    }

    const before = deriveHistoricalBackfillMetrics(await getBacklogInventory());
    expect(before.pendingAutomaticAnalysis).toBe(0);
    expect(before.historicalArticlesRequiringReview).toBe(4);

    // Simulate archiving all 4 reviewed articles via FailedArticlesRecoveryPanel
    for (let i = 1; i <= 4; i++) {
      const id = `art-review-${i}`;
      const existing = mockState.articles.get(id)!;
      mockState.articles.set(id, { ...existing, processingStatus: 'ARCHIVED_FAILED' });
    }

    const after = deriveHistoricalBackfillMetrics(await getBacklogInventory());
    expect(after.pendingAutomaticAnalysis).toBe(0);
    expect(after.historicalArticlesRequiringReview).toBe(0);
    expect(after.archivedFailures).toBe(4);
  });

  it('derives accurate operational statuses across Disabled, Enabled, Running, and Paused states', () => {
    const disabledCfg: HistoricalBackfillConfig = {
      enabled: false,
      source: 'default_disabled',
      updatedAt: null,
      updatedBy: 'system-default',
    };
    const enabledCfg: HistoricalBackfillConfig = {
      enabled: true,
      source: 'persisted',
      updatedAt: '2026-11-28T05:00:00.000Z',
      updatedBy: 'nick@rainbyte.studio',
    };

    expect(
      deriveHistoricalBackfillOperationalStatus({ config: disabledCfg }).label
    ).toBe('Disabled');

    expect(
      deriveHistoricalBackfillOperationalStatus({ config: enabledCfg }).label
    ).toBe('Enabled');

    expect(
      deriveHistoricalBackfillOperationalStatus({
        config: enabledCfg,
        checkpoint: { runId: 'run-1', isPaused: false, status: 'RUNNING' },
      }).label
    ).toBe('Running');

    expect(
      deriveHistoricalBackfillOperationalStatus({
        config: enabledCfg,
        executingBatch: true,
      }).label
    ).toBe('Running');

    expect(
      deriveHistoricalBackfillOperationalStatus({
        config: enabledCfg,
        checkpoint: { runId: 'run-1', isPaused: true, status: 'PAUSED' },
      }).label
    ).toBe('Paused');

    expect(
      deriveHistoricalBackfillOperationalStatus({
        config: enabledCfg,
        pipelineActive: true,
      })
    ).toMatchObject({ label: 'Paused', subLabel: 'Yielded to Daily Pipeline' });

    expect(formatDailyPipelineSchedule({ time: '06:00', timezone: 'Europe/Athens' })).toBe(
      '06:00 Europe/Athens'
    );
    expect(
      deriveDailyPipelineProtectionStatus({
        pipelineActive: false,
        dailyPipelineReserved: 6,
        scheduleLabel: '06:00 Europe/Athens',
      })
    ).toMatchObject({
      label: 'Protected',
      detail: 'Runs at 06:00 Europe/Athens · 6 today',
    });
  });

  it('renders Settings card with explicit metrics, operational status, timezone, and loading/error/empty states', () => {
    const sampleInventory: BacklogInventory = {
      totalStoredArticles: 1374,
      alreadyAnalyzedArticles: 990,
      pendingStrategicallyRelevantArticles: 6,
      pendingHistoricalStrategicArticles: 0,
      pendingTodayStrategicArticles: 6,
      pendingUncertainArticles: 311,
      pendingOutOfScopeArticles: 0,
      alreadySkippedArticles: 8,
      rawPendingArticles: 372,
      failedArticlesEligibleForRetry: 0,
      permanentFailures: 4,
      archivedFailedArticles: 0,
      actionableFailedArticles: 4,
      eligibleForAutomaticBackfill: 0,
      historicalArticlesRequiringReview: 4,
      preservedReferenceArticles: 55,
      dailyPipelineSchedule: { time: '06:00', timezone: 'Europe/Athens' },
      countsByCategory: {
        SMARTPHONE: 737,
        WEARABLE: 101,
        AUDIO: 56,
        TABLET: 39,
        CORPORATE_UNCERTAIN: 311,
        OUT_OF_SCOPE: 8,
        LEGACY_UNCLASSIFIED: 122,
      },
      countsByCompany: {},
      countsBySource: {},
      publicationDateDistribution: {},
      lastAuditedAt: '2026-11-28T06:30:00.000Z',
    };

    const populatedHtml = renderToStaticMarkup(
      createElement(HistoricalBackfillSettingsCardView, {
        canManage: true,
        inventory: sampleInventory,
        backfillConfig: {
          enabled: false,
          source: 'default_disabled',
          updatedAt: null,
          updatedBy: 'system-default',
        },
        checkpoint: null,
        quotaStatus: null,
        pipelineActive: false,
        isLoading: false,
        errorMessage: null,
        onOpenWorkspace: () => {},
        onRefresh: () => {},
      })
    );

    expect(populatedHtml).toContain('Pending Automatic Analysis');
    expect(populatedHtml).toContain('Articles Analyzed');
    expect(populatedHtml).toContain('Historical Articles Requiring Review');
    expect(populatedHtml).toContain('Corporate / Uncertain');
    expect(populatedHtml).toContain('Daily Pipeline Protected');
    expect(populatedHtml).toContain('06:00 Europe/Athens');
    expect(populatedHtml).toContain('Open Historical Backfill');
    expect(populatedHtml).toContain('Disabled');
    expect(populatedHtml).not.toContain('Articles Remaining');
    expect(populatedHtml).toMatch(/metric-pending-automatic-analysis[^>]*>0</);
    expect(populatedHtml).toMatch(/metric-articles-analyzed[^>]*>990</);
    expect(populatedHtml).toMatch(/metric-historical-requiring-review[^>]*>4</);
    expect(populatedHtml).toMatch(/metric-corporate-uncertain[^>]*>311</);

    // Loading state shows skeletons without fake numbers
    const loadingHtml = renderToStaticMarkup(
      createElement(HistoricalBackfillSettingsCardView, {
        canManage: true,
        inventory: null,
        backfillConfig: null,
        checkpoint: null,
        quotaStatus: null,
        pipelineActive: false,
        isLoading: true,
        errorMessage: null,
        onOpenWorkspace: () => {},
        onRefresh: () => {},
      })
    );
    expect(loadingHtml).toContain('Checking automated queue');
    expect(loadingHtml).not.toContain('>990<');

    // Error state renders explicit alert & Retry button and never shows fabricated 0s
    const errorHtml = renderToStaticMarkup(
      createElement(HistoricalBackfillSettingsCardView, {
        canManage: true,
        inventory: null,
        backfillConfig: null,
        checkpoint: null,
        quotaStatus: null,
        pipelineActive: false,
        isLoading: false,
        errorMessage: 'Failed to fetch backlog inventory (503)',
        onOpenWorkspace: () => {},
        onRefresh: () => {},
      })
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('Retry');
    expect(errorHtml).toMatch(/metric-pending-automatic-analysis[^>]*>—</);
  });
});
