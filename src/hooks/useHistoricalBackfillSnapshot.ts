/**
 * Signalyn — Shared Read-Only Historical Backfill Snapshot Hook
 *
 * Fetches the canonical read-only inventory, enablement config, checkpoint state,
 * Daily Pipeline runtime status, and Gemini quota status in a single parallel round-trip.
 * Consumed by both Settings (`HistoricalBackfillSettingsCard`) and the dedicated
 * Historical Backfill workspace (`HistoricalBackfillSection`) so both views stay
 * 100% consistent without duplicated aggregation or extra API calls.
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { aiIntelligenceService } from '../services/aiIntelligenceService';
import type {
  BacklogInventory,
  GeminiQuotaStatus,
  HistoricalBackfillConfig,
} from '../types';
import type { HistoricalBackfillCheckpointSummary } from '../utils/historicalBackfillSummary';

export interface HistoricalBackfillSnapshotState {
  inventory: BacklogInventory | null;
  backfillConfig: HistoricalBackfillConfig | null;
  checkpoint: HistoricalBackfillCheckpointSummary | null;
  quotaStatus: GeminiQuotaStatus | null;
  pipelineActive: boolean;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  setBackfillConfig: React.Dispatch<React.SetStateAction<HistoricalBackfillConfig | null>>;
  setCheckpoint: React.Dispatch<React.SetStateAction<HistoricalBackfillCheckpointSummary | null>>;
  setPipelineActive: React.Dispatch<React.SetStateAction<boolean>>;
}

const DEFAULT_DISABLED_CONFIG: HistoricalBackfillConfig = {
  enabled: false,
  source: 'default_disabled',
  updatedAt: null,
  updatedBy: 'system-default',
};

export function useHistoricalBackfillSnapshot(): HistoricalBackfillSnapshotState {
  const [inventory, setInventory] = useState<BacklogInventory | null>(null);
  const [backfillConfig, setBackfillConfig] = useState<HistoricalBackfillConfig | null>(null);
  const [checkpoint, setCheckpoint] = useState<HistoricalBackfillCheckpointSummary | null>(null);
  const [quotaStatus, setQuotaStatus] = useState<GeminiQuotaStatus | null>(null);
  const [pipelineActive, setPipelineActive] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef<boolean>(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [inv, ckpt, pipelineStatus, cfg, quota] = await Promise.all([
        aiIntelligenceService.getBacklogInventory(),
        aiIntelligenceService.getHistoricalBackfillCheckpoint().catch(() => null),
        aiIntelligenceService.getPipelineStatus().catch(() => null),
        aiIntelligenceService
          .getHistoricalBackfillConfig()
          .catch(() => DEFAULT_DISABLED_CONFIG),
        aiIntelligenceService.getGeminiQuotaStatus().catch(() => null),
      ]);

      if (!mountedRef.current) return;

      setInventory(inv);
      setBackfillConfig(cfg);
      setQuotaStatus(quota);
      setCheckpoint(ckpt);
      setPipelineActive(Boolean(pipelineStatus?.isRunning || pipelineStatus?.lease?.active));
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      setError(
        err instanceof Error ? err.message : 'Could not load historical backfill status.'
      );
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    inventory,
    backfillConfig,
    checkpoint,
    quotaStatus,
    pipelineActive,
    loading,
    error,
    refresh,
    setBackfillConfig,
    setCheckpoint,
    setPipelineActive,
  };
}
