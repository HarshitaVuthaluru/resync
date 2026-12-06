import { useCallback, useEffect, useRef, useState } from "react";
import type { RecoveryAnalytics } from "../../shared/types.ts";
import {
  createEmptyAnalytics,
  loadPersistedAnalytics,
  savePersistedAnalytics,
} from "./indexedDb.ts";

export function useRecoveryAnalytics(workspaceId: string) {
  const [analytics, setAnalytics] = useState<RecoveryAnalytics>(() =>
    createEmptyAnalytics()
  );
  const analyticsRef = useRef(analytics);
  analyticsRef.current = analytics;

  useEffect(() => {
    let cancelled = false;
    loadPersistedAnalytics(workspaceId).then((loaded) => {
      if (!cancelled) {
        analyticsRef.current = loaded;
        setAnalytics(loaded);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  const updateAnalytics = useCallback(
    async (updater: (prev: RecoveryAnalytics) => RecoveryAnalytics) => {
      const next = updater(analyticsRef.current);
      analyticsRef.current = next;
      setAnalytics(next);
      await savePersistedAnalytics(workspaceId, next);
    },
    [workspaceId]
  );

  const recordRestoration = useCallback(
    async (latencyMs: number) => {
      await updateAnalytics((prev) => ({
        ...prev,
        restorationLatencyMs: Math.round(latencyMs * 10) / 10,
        lastRestoredAt: Date.now(),
      }));
    },
    [updateAnalytics]
  );

  const recordSyncBatch = useCallback(
    async (params: {
      latencyMs: number;
      syncedCount: number;
      deduplicatedCount: number;
    }) => {
      await updateAnalytics((prev) => {
        const nextSamples = prev.syncSamples + 1;
        const prevTotalLatency = (prev.avgSyncLatencyMs ?? 0) * prev.syncSamples;
        const nextAvg =
          Math.round(((prevTotalLatency + params.latencyMs) / nextSamples) * 10) / 10;

        return {
          ...prev,
          lastSyncLatencyMs: Math.round(params.latencyMs * 10) / 10,
          avgSyncLatencyMs: nextAvg,
          syncSamples: nextSamples,
          totalSyncedDeltas: prev.totalSyncedDeltas + params.syncedCount,
          deduplicatedDeltas: prev.deduplicatedDeltas + params.deduplicatedCount,
        };
      });
    },
    [updateAnalytics]
  );

  const recordConflictResolved = useCallback(async () => {
    await updateAnalytics((prev) => ({
      ...prev,
      resolvedConflicts: prev.resolvedConflicts + 1,
    }));
  }, [updateAnalytics]);

  const recordRetryAttempt = useCallback(async () => {
    await updateAnalytics((prev) => ({
      ...prev,
      retryAttempts: prev.retryAttempts + 1,
    }));
  }, [updateAnalytics]);

  const resetAnalytics = useCallback(async () => {
    const fresh = createEmptyAnalytics();
    analyticsRef.current = fresh;
    setAnalytics(fresh);
    await savePersistedAnalytics(workspaceId, fresh);
  }, [workspaceId]);

  return {
    analytics,
    recordRestoration,
    recordSyncBatch,
    recordConflictResolved,
    recordRetryAttempt,
    resetAnalytics,
  };
}
