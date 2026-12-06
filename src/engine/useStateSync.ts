import { useCallback, useEffect, useRef, useState } from "react";
import { createInitialWorkspaceState } from "../../shared/defaults.ts";
import { getByFieldPath, setByFieldPath } from "../../shared/statePath.ts";
import type {
  FieldConflict,
  FieldVersionMeta,
  ResumeSummary,
  ServerWorkspaceRecord,
  StateDelta,
  UserRole,
  WorkspaceState,
} from "../../shared/types.ts";
import { buildResumeSummary, resolveConflictChoice } from "./conflictResolver.ts";
import {
  clearOutboxForWorkspace,
  enqueueOutboxDelta,
  loadLocalSnapshot,
  loadOutboxDeltas,
  loadPersistedConflicts,
  removeOutboxDeltas,
  saveLocalSnapshot,
  savePersistedConflicts,
} from "./indexedDb.ts";
import {
  SyncHttpError,
  computeRetryDelayMs,
  deduplicateOutbox,
  fetchWorkspaceRecord,
  postSyncBatch,
  postWorkspaceReset,
  postWorkspaceRole,
  reconcileServerWithLocal,
} from "./syncClient.ts";
import { useCheckpoints } from "./useCheckpoints.ts";
import { useOfflineStatus } from "./useOfflineStatus.ts";
import { useRecoveryAnalytics } from "./useRecoveryAnalytics.ts";

export type SyncStatus = "synced" | "syncing" | "offline" | "conflict" | "error";
export type SseStatus = "connected" | "reconnecting" | "offline";

export interface SyncLogEntry {
  id: string;
  time: string;
  kind: "capture" | "sync" | "offline" | "conflict" | "restore" | "error";
  text: string;
}

function getOrCreateTabIdentity(): { deviceId: string; deviceLabel: string } {
  const existingId = sessionStorage.getItem("statesync:deviceId");
  const existingLabel = sessionStorage.getItem("statesync:deviceLabel");
  if (existingId && existingLabel) {
    return { deviceId: existingId, deviceLabel: existingLabel };
  }

  const deviceId = `dev-${Math.random().toString(36).slice(2, 9)}`;
  const isSecondary =
    typeof window !== "undefined" && window.location.search.includes("device=tablet");
  const deviceLabel = isSecondary ? "Tablet B" : "Laptop A";
  sessionStorage.setItem("statesync:deviceId", deviceId);
  sessionStorage.setItem("statesync:deviceLabel", deviceLabel);
  return { deviceId, deviceLabel };
}

function nowTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function useStateSync(workspaceId: string) {
  const identityRef = useRef(getOrCreateTabIdentity());
  const [deviceLabel, setDeviceLabelState] = useState(identityRef.current.deviceLabel);

  const [state, setState] = useState<WorkspaceState>(() =>
    createInitialWorkspaceState(workspaceId)
  );
  const stateRef = useRef(state);
  stateRef.current = state;

  const [baseVersion, setBaseVersion] = useState(1);
  const baseVersionRef = useRef(baseVersion);
  baseVersionRef.current = baseVersion;

  const [fieldVersions, setFieldVersions] = useState<Record<string, FieldVersionMeta>>(
    {}
  );
  const fieldVersionsRef = useRef(fieldVersions);
  fieldVersionsRef.current = fieldVersions;

  const [outbox, setOutbox] = useState<StateDelta[]>([]);
  const [conflicts, setConflicts] = useState<FieldConflict[]>([]);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("synced");
  const [sseStatus, setSseStatus] = useState<SseStatus>("offline");
  const [permissionError, setPermissionError] = useState<string | null>(null);
  const [resumeSummary, setResumeSummary] = useState<ResumeSummary | null>(null);
  const [logs, setLogs] = useState<SyncLogEntry[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const {
    simulatedOffline,
    isOnline,
    swStatus,
    toggleSimulatedOffline: toggleOfflineFlag,
  } = useOfflineStatus();
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;

  const {
    checkpoints,
    recordCheckpoint,
    removeCheckpoint,
    resetCheckpoints,
  } = useCheckpoints(workspaceId);

  const {
    analytics,
    recordRestoration,
    recordSyncBatch,
    recordConflictResolved,
    recordRetryAttempt,
    resetAnalytics,
  } = useRecoveryAnalytics(workspaceId);

  const flushTimerRef = useRef<number | null>(null);
  const retryTimerRef = useRef<number | null>(null);
  const retryAttemptRef = useRef(0);
  const isFlushingRef = useRef(false);

  const addLog = useCallback((kind: SyncLogEntry["kind"], text: string) => {
    setLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: nowTime(),
        kind,
        text,
      },
      ...prev.slice(0, 39),
    ]);
  }, []);

  const setDeviceLabel = useCallback(
    (label: string) => {
      identityRef.current.deviceLabel = label;
      sessionStorage.setItem("statesync:deviceLabel", label);
      setDeviceLabelState(label);
      addLog("capture", `Active device identity switched to ${label}`);
    },
    [addLog]
  );

  const persistSnapshot = useCallback(
    async (
      nextState: WorkspaceState,
      version: number,
      versions: Record<string, FieldVersionMeta>,
      lastDevice = identityRef.current.deviceLabel
    ) => {
      await saveLocalSnapshot({
        workspaceId,
        baseVersion: version,
        state: nextState,
        fieldVersions: versions,
        savedAt: Date.now(),
        lastDeviceLabel: lastDevice,
      });
    },
    [workspaceId]
  );

  const applyServerRecord = useCallback(
    async (record: ServerWorkspaceRecord, pendingOutbox: StateDelta[]) => {
      const localSnap = await loadLocalSnapshot(workspaceId);
      const merged = reconcileServerWithLocal(record, pendingOutbox, localSnap);

      stateRef.current = merged;
      setState(merged);
      baseVersionRef.current = record.version;
      setBaseVersion(record.version);
      fieldVersionsRef.current = record.fieldVersions;
      setFieldVersions(record.fieldVersions);
      setLastSyncedAt(record.lastUpdatedAt);

      await persistSnapshot(
        merged,
        record.version,
        record.fieldVersions,
        record.lastDeviceLabel
      );
    },
    [workspaceId, persistSnapshot]
  );

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const flushOutbox = useCallback(async () => {
    if (!isOnlineRef.current || isFlushingRef.current) return;
    const rawPending = await loadOutboxDeltas(workspaceId);
    const pending = deduplicateOutbox(rawPending);
    setOutbox(pending);

    if (pending.length === 0) {
      clearRetryTimer();
      retryAttemptRef.current = 0;
      setSyncStatus((prev) => (prev === "conflict" ? "conflict" : "synced"));
      return;
    }

    isFlushingRef.current = true;
    setSyncStatus("syncing");
    setPermissionError(null);
    const startedAt = performance.now();

    try {
      const data = await postSyncBatch({
        workspaceId,
        deviceId: identityRef.current.deviceId,
        deviceLabel: identityRef.current.deviceLabel,
        actorRole: stateRef.current.role,
        deltas: pending,
      });

      const syncLatency = performance.now() - startedAt;
      clearRetryTimer();
      retryAttemptRef.current = 0;

      const conflictedIds = data.conflicts.map((c) => c.conflictId.replace(/^cf-/, ""));
      const rejectedIds = data.rejectedOps.map((r) => r.opId);
      const processedIds = [...data.acceptedOpIds, ...conflictedIds, ...rejectedIds];
      await removeOutboxDeltas(workspaceId, processedIds);

      const remaining = deduplicateOutbox(await loadOutboxDeltas(workspaceId));
      setOutbox(remaining);

      if (data.rejectedOps.length > 0) {
        const msg = data.rejectedOps[0].reason;
        setPermissionError(msg);
        addLog("error", `Backend rejected ${data.rejectedOps.length} op(s): ${msg}`);
      }

      if (data.conflicts.length > 0) {
        const mergedConflicts = await new Promise<FieldConflict[]>((resolve) => {
          setConflicts((prev) => {
            const existingPaths = new Set(prev.map((c) => c.fieldPath));
            const fresh = data.conflicts.filter((c) => !existingPaths.has(c.fieldPath));
            const next = [...prev, ...fresh];
            resolve(next);
            return next;
          });
        });
        await savePersistedConflicts(workspaceId, mergedConflicts);
        setSyncStatus("conflict");
        addLog(
          "conflict",
          `Detected ${data.conflicts.length} field conflict(s) during merge`
        );
      } else {
        setSyncStatus("synced");
      }

      await applyServerRecord(data.record, remaining);

      await recordSyncBatch({
        latencyMs: syncLatency,
        syncedCount: data.acceptedOpIds.length - data.deduplicatedOpIds.length,
        deduplicatedCount: data.deduplicatedOpIds.length,
      });

      if (data.acceptedOpIds.length > 0) {
        const dedupNote =
          data.deduplicatedOpIds.length > 0
            ? ` (${data.deduplicatedOpIds.length} deduplicated)`
            : "";
        addLog(
          "sync",
          `Synced ${data.acceptedOpIds.length} delta(s)${dedupNote} in ${Math.round(
            syncLatency
          )}ms → v${data.record.version}`
        );
      }
    } catch (err) {
      if (err instanceof SyncHttpError && err.status === 403) {
        clearRetryTimer();
        retryAttemptRef.current = 0;
        // Clear unauthorized queued deltas so they don't loop forever
        await removeOutboxDeltas(
          workspaceId,
          pending.map((d) => d.opId)
        );
        setOutbox([]);
        setPermissionError(err.message);
        setSyncStatus("error");
        addLog("error", err.message);
        // Re-sync authoritative server state
        try {
          const remote = await fetchWorkspaceRecord(workspaceId);
          await applyServerRecord(remote, []);
        } catch {
          // Ignore secondary fetch error
        }
      } else {
        setSyncStatus("error");
        const delayMs = computeRetryDelayMs(retryAttemptRef.current);
        retryAttemptRef.current += 1;
        await recordRetryAttempt();
        addLog(
          "offline",
          `Sync failed (${err instanceof Error ? err.message : String(err)}); retrying in ${Math.round(
            delayMs / 1000
          )}s`
        );
        clearRetryTimer();
        retryTimerRef.current = window.setTimeout(() => {
          if (isOnlineRef.current) {
            void flushOutbox();
          }
        }, delayMs);
      }
    } finally {
      isFlushingRef.current = false;
    }
  }, [
    workspaceId,
    clearRetryTimer,
    applyServerRecord,
    recordSyncBatch,
    recordRetryAttempt,
    addLog,
  ]);

  // Initial hydration from IndexedDB + server reconciliation
  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const hydrationStart = performance.now();
      const [local, rawPending, savedConflicts] = await Promise.all([
        loadLocalSnapshot(workspaceId),
        loadOutboxDeltas(workspaceId),
        loadPersistedConflicts(workspaceId),
      ]);
      if (cancelled) return;

      const pending = deduplicateOutbox(rawPending);
      setOutbox(pending);

      if (savedConflicts.length > 0) {
        setConflicts(savedConflicts);
        setSyncStatus("conflict");
      }

      if (local) {
        stateRef.current = local.state;
        setState(local.state);
        baseVersionRef.current = local.baseVersion;
        setBaseVersion(local.baseVersion);
        if (local.fieldVersions) {
          fieldVersionsRef.current = local.fieldVersions;
          setFieldVersions(local.fieldVersions);
        }

        requestAnimationFrame(() => {
          if (local.state.ui.scrollY > 0) {
            window.scrollTo({ top: local.state.ui.scrollY, behavior: "auto" });
          }
        });

        const restoreElapsed = performance.now() - hydrationStart;
        await recordRestoration(restoreElapsed);

        addLog(
          "restore",
          `Restored IndexedDB snapshot in ${restoreElapsed.toFixed(1)}ms (v${
            local.baseVersion
          }, ${pending.length} queued)`
        );
      }

      if (!isOnlineRef.current) {
        setSyncStatus(savedConflicts.length > 0 ? "conflict" : "offline");
        return;
      }

      try {
        const remote = await fetchWorkspaceRecord(workspaceId);
        if (cancelled) return;

        if (
          remote.version > 1 &&
          remote.lastDeviceId !== identityRef.current.deviceId
        ) {
          setResumeSummary(buildResumeSummary(remote, pending));
        }

        await applyServerRecord(remote, pending);

        if (!local) {
          const restoreElapsed = performance.now() - hydrationStart;
          await recordRestoration(restoreElapsed);
        }

        requestAnimationFrame(() => {
          const targetScroll =
            local && local.baseVersion >= remote.version
              ? local.state.ui.scrollY
              : remote.state.ui.scrollY;
          if (targetScroll > 0) {
            window.scrollTo({ top: targetScroll, behavior: "auto" });
          }
        });

        if (pending.length > 0) {
          await flushOutbox();
        } else if (savedConflicts.length === 0) {
          setSyncStatus("synced");
        }
      } catch {
        setSyncStatus(savedConflicts.length > 0 ? "conflict" : "offline");
      }
    }

    hydrate();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, applyServerRecord, flushOutbox, recordRestoration, addLog]);

  // Live SSE cross-device stream + automatic reconnection sync
  useEffect(() => {
    if (!isOnline) {
      setSseStatus("offline");
      setSyncStatus((prev) => (prev === "conflict" ? "conflict" : "offline"));
      return;
    }

    let hadDisconnect = false;
    const es = new EventSource(
      `/api/workspaces/${encodeURIComponent(workspaceId)}/stream`
    );

    es.onopen = () => {
      setSseStatus("connected");
      if (hadDisconnect) {
        hadDisconnect = false;
        addLog("sync", "SSE stream reconnected — reconciling & flushing outbox");
        void flushOutbox();
      }
    };

    es.onerror = () => {
      hadDisconnect = true;
      setSseStatus("reconnecting");
    };

    es.addEventListener("sync", async (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          sourceDeviceId: string;
          record: ServerWorkspaceRecord;
        };
        if (payload.sourceDeviceId === identityRef.current.deviceId) return;

        const pending = deduplicateOutbox(await loadOutboxDeltas(workspaceId));
        await applyServerRecord(payload.record, pending);
        setResumeSummary(buildResumeSummary(payload.record, pending));
        addLog(
          "sync",
          `Live update received from ${payload.record.lastDeviceLabel} (v${payload.record.version})`
        );
      } catch {
        // Ignore malformed frame
      }
    });

    es.addEventListener("reset", async (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          record: ServerWorkspaceRecord;
        };
        await clearOutboxForWorkspace(workspaceId);
        await savePersistedConflicts(workspaceId, []);
        setOutbox([]);
        setConflicts([]);
        setPermissionError(null);
        setResumeSummary(null);
        await applyServerRecord(payload.record, []);
        addLog("restore", "Workspace was reset to clean baseline");
      } catch {
        // Ignore
      }
    });

    return () => {
      es.close();
    };
  }, [workspaceId, isOnline, applyServerRecord, flushOutbox, addLog]);

  // Flush outbox when connectivity returns + emergency persistence on close/hide
  useEffect(() => {
    if (isOnline && outbox.length > 0) {
      void flushOutbox();
    }
  }, [isOnline, outbox.length, flushOutbox]);

  useEffect(() => {
    const onPersistEmergency = () => {
      const snapshotWithScroll = setByFieldPath(
        stateRef.current,
        "ui.scrollY",
        Math.round(window.scrollY)
      );
      void persistSnapshot(
        snapshotWithScroll,
        baseVersionRef.current,
        fieldVersionsRef.current
      );
    };

    window.addEventListener("beforeunload", onPersistEmergency);
    window.addEventListener("pagehide", onPersistEmergency);
    document.addEventListener("visibilitychange", onPersistEmergency);

    return () => {
      window.removeEventListener("beforeunload", onPersistEmergency);
      window.removeEventListener("pagehide", onPersistEmergency);
      document.removeEventListener("visibilitychange", onPersistEmergency);
    };
  }, [persistSnapshot]);

  // Debounced scroll position capture
  useEffect(() => {
    let timer: number | null = null;
    const onScroll = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const currentY = Math.round(window.scrollY);
        if (Math.abs(currentY - stateRef.current.ui.scrollY) < 25) return;
        const next = setByFieldPath(stateRef.current, "ui.scrollY", currentY);
        stateRef.current = next;
        setState(next);
        void persistSnapshot(
          next,
          baseVersionRef.current,
          fieldVersionsRef.current
        );
      }, 280);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (timer) window.clearTimeout(timer);
    };
  }, [persistSnapshot]);

  const updateField = useCallback(
    async (fieldPath: string, newValue: unknown, immediate = false) => {
      if (stateRef.current.role === "viewer") {
        setPermissionError("Viewer role is read-only; switch to Editor or Admin to edit.");
        return;
      }

      const prevState = stateRef.current;
      const oldValue = getByFieldPath(prevState, fieldPath);
      if (JSON.stringify(oldValue) === JSON.stringify(newValue)) return;

      const nextState = setByFieldPath(prevState, fieldPath, newValue);
      stateRef.current = nextState;
      setState(nextState);
      setPermissionError(null);

      const delta: StateDelta = {
        opId: `op-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        workspaceId,
        deviceId: identityRef.current.deviceId,
        deviceLabel: identityRef.current.deviceLabel,
        fieldPath,
        oldValue,
        newValue,
        baseVersion: baseVersionRef.current,
        timestamp: Date.now(),
      };

      await persistSnapshot(
        nextState,
        baseVersionRef.current,
        fieldVersionsRef.current
      );
      await enqueueOutboxDelta(delta);
      const updatedOutbox = deduplicateOutbox(await loadOutboxDeltas(workspaceId));
      setOutbox(updatedOutbox);

      if (fieldPath === "workflowStage") {
        await recordCheckpoint({
          state: nextState,
          baseVersion: baseVersionRef.current,
          deviceLabel: identityRef.current.deviceLabel,
          reason: "stage-change",
          label: `Entered stage: ${String(newValue)}`,
        });
      }

      if (!isOnlineRef.current) {
        setSyncStatus("offline");
        addLog("offline", `Queued offline delta: ${fieldPath}`);
        return;
      }

      addLog("capture", `Captured ${fieldPath}`);
      if (flushTimerRef.current) window.clearTimeout(flushTimerRef.current);
      flushTimerRef.current = window.setTimeout(
        () => void flushOutbox(),
        immediate ? 10 : 180
      );
    },
    [workspaceId, persistSnapshot, recordCheckpoint, flushOutbox, addLog]
  );

  const changeRole = useCallback(
    async (role: UserRole) => {
      setPermissionError(null);
      if (isOnlineRef.current) {
        try {
          const record = await postWorkspaceRole({
            workspaceId,
            role,
            deviceId: identityRef.current.deviceId,
            deviceLabel: identityRef.current.deviceLabel,
          });
          const pending = deduplicateOutbox(await loadOutboxDeltas(workspaceId));
          await applyServerRecord(record, pending);
          addLog("sync", `Server permission policy updated to ${role}`);
          return;
        } catch (err) {
          addLog(
            "error",
            `Role switch failed (${err instanceof Error ? err.message : String(err)})`
          );
          return;
        }
      }

      const next = setByFieldPath(stateRef.current, "role", role);
      stateRef.current = next;
      setState(next);
      await persistSnapshot(next, baseVersionRef.current, fieldVersionsRef.current);
      addLog("offline", `Role switched locally to ${role} (offline)`);
    },
    [workspaceId, applyServerRecord, persistSnapshot, addLog]
  );

  const toggleSimulatedOffline = useCallback(async () => {
    const goingOffline = !simulatedOffline;
    toggleOfflineFlag();

    if (goingOffline) {
      setSyncStatus("offline");
      await recordCheckpoint({
        state: stateRef.current,
        baseVersion: baseVersionRef.current,
        deviceLabel: identityRef.current.deviceLabel,
        reason: "crash-guard",
        label: "Before going offline",
      });
      addLog("offline", "Simulated offline mode enabled — edits stay in IndexedDB");
    } else {
      addLog("sync", "Connection restored — syncing queued offline deltas...");
      setTimeout(() => void flushOutbox(), 80);
    }
  }, [simulatedOffline, toggleOfflineFlag, recordCheckpoint, flushOutbox, addLog]);

  const resolveConflict = useCallback(
    async (
      conflict: FieldConflict,
      choice: "local" | "remote" | "custom",
      customValue?: unknown
    ) => {
      const { nextState, resolutionDelta } = resolveConflictChoice(
        stateRef.current,
        conflict,
        choice,
        identityRef.current.deviceId,
        identityRef.current.deviceLabel,
        customValue
      );
      stateRef.current = nextState;
      setState(nextState);

      await persistSnapshot(
        nextState,
        conflict.serverVersion,
        fieldVersionsRef.current
      );

      const remainingConflicts = conflicts.filter(
        (c) => c.conflictId !== conflict.conflictId
      );
      setConflicts(remainingConflicts);
      await savePersistedConflicts(workspaceId, remainingConflicts);

      await enqueueOutboxDelta(resolutionDelta);
      await recordConflictResolved();
      await recordCheckpoint({
        state: nextState,
        baseVersion: conflict.serverVersion,
        deviceLabel: identityRef.current.deviceLabel,
        reason: "conflict-resolved",
        label: `Resolved conflict on ${conflict.fieldPath}`,
      });

      const resolvedSource =
        choice === "custom"
          ? "custom merge"
          : choice === "local"
          ? conflict.localDevice
          : conflict.remoteDevice;
      addLog("conflict", `Resolved ${conflict.fieldPath} using ${resolvedSource}`);
      await flushOutbox();
    },
    [
      workspaceId,
      conflicts,
      persistSnapshot,
      recordConflictResolved,
      recordCheckpoint,
      flushOutbox,
      addLog,
    ]
  );

  const saveManualCheckpoint = useCallback(
    async (customLabel?: string) => {
      const cp = await recordCheckpoint({
        state: stateRef.current,
        baseVersion: baseVersionRef.current,
        deviceLabel: identityRef.current.deviceLabel,
        reason: "manual",
        label:
          customLabel?.trim() ||
          `Manual checkpoint (${stateRef.current.workflowStage})`,
      });
      addLog("restore", `Saved checkpoint "${cp.label}"`);
    },
    [recordCheckpoint, addLog]
  );

  const restoreCheckpoint = useCallback(
    async (targetState: WorkspaceState, label: string) => {
      if (stateRef.current.role === "viewer") {
        setPermissionError("Viewer role cannot restore checkpoints.");
        return;
      }

      const fieldsToSync: { path: string; val: unknown }[] = [
        { path: "title", val: targetState.title },
        { path: "workflowStage", val: targetState.workflowStage },
        { path: "selectedWidgetId", val: targetState.selectedWidgetId },
        { path: "selectedFilterTags", val: targetState.selectedFilterTags },
        { path: "unsavedDrafts", val: targetState.unsavedDrafts },
        { path: "tempCalc", val: targetState.tempCalc },
        { path: "partialAction", val: targetState.partialAction },
        { path: "ui", val: targetState.ui },
      ];
      for (const w of targetState.widgets) {
        fieldsToSync.push({ path: `widgets.${w.id}`, val: w });
      }

      const newDeltas: StateDelta[] = [];
      let next = structuredClone(stateRef.current);
      for (const item of fieldsToSync) {
        const oldVal = getByFieldPath(next, item.path);
        if (JSON.stringify(oldVal) !== JSON.stringify(item.val)) {
          next = setByFieldPath(next, item.path, item.val);
          newDeltas.push({
            opId: `cp-restore-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            workspaceId,
            deviceId: identityRef.current.deviceId,
            deviceLabel: identityRef.current.deviceLabel,
            fieldPath: item.path,
            oldValue: oldVal,
            newValue: item.val,
            baseVersion: baseVersionRef.current,
            timestamp: Date.now(),
          });
        }
      }

      stateRef.current = next;
      setState(next);
      await persistSnapshot(next, baseVersionRef.current, fieldVersionsRef.current);

      for (const d of newDeltas) {
        await enqueueOutboxDelta(d);
      }
      setOutbox(deduplicateOutbox(await loadOutboxDeltas(workspaceId)));

      requestAnimationFrame(() => {
        if (targetState.ui.scrollY >= 0) {
          window.scrollTo({ top: targetState.ui.scrollY, behavior: "smooth" });
        }
      });

      addLog("restore", `Restored checkpoint "${label}" (${newDeltas.length} delta(s))`);
      if (isOnlineRef.current && newDeltas.length > 0) {
        await flushOutbox();
      }
    },
    [workspaceId, persistSnapshot, flushOutbox, addLog]
  );

  const resetWorkspace = useCallback(async () => {
    setPermissionError(null);
    if (isOnlineRef.current) {
      try {
        const record = await postWorkspaceReset(workspaceId, stateRef.current.role);
        await clearOutboxForWorkspace(workspaceId);
        await savePersistedConflicts(workspaceId, []);
        await resetCheckpoints();
        await resetAnalytics();
        setOutbox([]);
        setConflicts([]);
        setResumeSummary(null);
        await applyServerRecord(record, []);
        addLog("restore", "Reset workspace to initial baseline");
      } catch (err) {
        if (err instanceof SyncHttpError && err.status === 403) {
          setPermissionError(err.message);
          addLog("error", err.message);
        }
      }
      return;
    }

    await clearOutboxForWorkspace(workspaceId);
    await savePersistedConflicts(workspaceId, []);
    await resetCheckpoints();
    await resetAnalytics();
    setOutbox([]);
    setConflicts([]);
    setResumeSummary(null);
    const fresh = createInitialWorkspaceState(workspaceId);
    stateRef.current = fresh;
    setState(fresh);
    fieldVersionsRef.current = {};
    setFieldVersions({});
    await persistSnapshot(fresh, 1, {});
    addLog("restore", "Reset workspace locally to initial baseline");
  }, [
    workspaceId,
    applyServerRecord,
    persistSnapshot,
    resetCheckpoints,
    resetAnalytics,
    addLog,
  ]);

  return {
    deviceId: identityRef.current.deviceId,
    deviceLabel,
    setDeviceLabel,
    state,
    baseVersion,
    fieldVersions,
    outbox,
    conflicts,
    isOnline,
    simulatedOffline,
    swStatus,
    sseStatus,
    toggleSimulatedOffline,
    syncStatus,
    permissionError,
    clearPermissionError: () => setPermissionError(null),
    resumeSummary,
    dismissResumeSummary: () => setResumeSummary(null),
    logs,
    lastSyncedAt,
    checkpoints,
    analytics,
    updateField,
    changeRole,
    flushOutbox,
    resolveConflict,
    saveManualCheckpoint,
    restoreCheckpoint,
    removeCheckpoint,
    resetWorkspace,
  };
}
