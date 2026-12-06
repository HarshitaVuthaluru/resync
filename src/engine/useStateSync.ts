import { useCallback, useEffect, useRef, useState } from "react";
import { createInitialWorkspaceState } from "../../shared/defaults.ts";
import { getByFieldPath, setByFieldPath } from "../../shared/statePath.ts";
import type {
  FieldConflict,
  ResumeSummary,
  ServerWorkspaceRecord,
  StateDelta,
  SyncBatchResponse,
  WorkspaceState,
} from "../../shared/types.ts";
import { buildResumeSummary, resolveConflictChoice } from "./conflictResolver.ts";
import {
  clearOutboxForWorkspace,
  enqueueOutboxDelta,
  loadLocalSnapshot,
  loadOutboxDeltas,
  removeOutboxDeltas,
  saveLocalSnapshot,
} from "./indexedDb.ts";

export type SyncStatus = "synced" | "syncing" | "offline" | "conflict" | "error";

export interface SyncLogEntry {
  id: string;
  time: string;
  kind: "capture" | "sync" | "offline" | "conflict" | "restore";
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

  const [outbox, setOutbox] = useState<StateDelta[]>([]);
  const [conflicts, setConflicts] = useState<FieldConflict[]>([]);
  const [browserOnline, setBrowserOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [simulatedOffline, setSimulatedOffline] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>("synced");
  const [resumeSummary, setResumeSummary] = useState<ResumeSummary | null>(null);
  const [logs, setLogs] = useState<SyncLogEntry[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);

  const isOnline = browserOnline && !simulatedOffline;
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;

  const flushTimerRef = useRef<number | null>(null);
  const isFlushingRef = useRef(false);

  const addLog = useCallback((kind: SyncLogEntry["kind"], text: string) => {
    setLogs((prev) => [
      { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, time: nowTime(), kind, text },
      ...prev.slice(0, 29),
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

  const applyServerRecord = useCallback(
    async (record: ServerWorkspaceRecord, pendingOutbox: StateDelta[]) => {
      let merged = structuredClone(record.state);
      for (const delta of pendingOutbox) {
        merged = setByFieldPath(merged, delta.fieldPath, delta.newValue);
      }
      stateRef.current = merged;
      setState(merged);
      baseVersionRef.current = record.version;
      setBaseVersion(record.version);
      setLastSyncedAt(record.lastUpdatedAt);

      await saveLocalSnapshot({
        workspaceId,
        baseVersion: record.version,
        state: merged,
        savedAt: Date.now(),
        lastDeviceLabel: record.lastDeviceLabel,
      });
    },
    [workspaceId]
  );

  const flushOutbox = useCallback(async () => {
    if (!isOnlineRef.current || isFlushingRef.current) return;
    const pending = await loadOutboxDeltas(workspaceId);
    setOutbox(pending);
    if (pending.length === 0) {
      setSyncStatus((prev) => (prev === "conflict" ? "conflict" : "synced"));
      return;
    }

    isFlushingRef.current = true;
    setSyncStatus("syncing");

    try {
      const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/sync`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          deviceId: identityRef.current.deviceId,
          deviceLabel: identityRef.current.deviceLabel,
          deltas: pending,
        }),
      });

      if (!res.ok) {
        throw new Error(`Sync HTTP ${res.status}`);
      }

      const data = (await res.json()) as SyncBatchResponse;

      const conflictedIds = data.conflicts.map((c) => c.conflictId.replace(/^cf-/, ""));
      const processedIds = [...data.acceptedOpIds, ...conflictedIds];
      await removeOutboxDeltas(workspaceId, processedIds);

      const remaining = await loadOutboxDeltas(workspaceId);
      setOutbox(remaining);

      if (data.conflicts.length > 0) {
        setConflicts((prev) => {
          const existingPaths = new Set(prev.map((c) => c.fieldPath));
          const fresh = data.conflicts.filter((c) => !existingPaths.has(c.fieldPath));
          return [...prev, ...fresh];
        });
        setSyncStatus("conflict");
        addLog(
          "conflict",
          `Detected ${data.conflicts.length} field conflict(s) during offline merge`
        );
      } else {
        setSyncStatus("synced");
      }

      await applyServerRecord(data.record, remaining);

      if (data.acceptedOpIds.length > 0) {
        addLog(
          "sync",
          `Synced ${data.acceptedOpIds.length} delta(s) → server v${data.record.version}`
        );
      }
    } catch (err) {
      setSyncStatus("error");
      addLog("offline", `Sync failed (${String(err)}); deltas safely kept in IndexedDB`);
    } finally {
      isFlushingRef.current = false;
    }
  }, [workspaceId, applyServerRecord, addLog]);

  useEffect(() => {
    let cancelled = false;

    async function hydrate() {
      const local = await loadLocalSnapshot(workspaceId);
      const pending = await loadOutboxDeltas(workspaceId);
      if (cancelled) return;

      setOutbox(pending);

      if (local) {
        stateRef.current = local.state;
        setState(local.state);
        baseVersionRef.current = local.baseVersion;
        setBaseVersion(local.baseVersion);

        requestAnimationFrame(() => {
          if (local.state.ui.scrollY > 0) {
            window.scrollTo({ top: local.state.ui.scrollY, behavior: "auto" });
          }
        });

        addLog(
          "restore",
          `Restored local IndexedDB snapshot (v${local.baseVersion}, ${pending.length} queued delta(s))`
        );
      }

      if (!isOnlineRef.current) {
        setSyncStatus("offline");
        return;
      }

      try {
        const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}`);
        if (!res.ok) return;
        const remote = (await res.json()) as ServerWorkspaceRecord;
        if (cancelled) return;

        if (
          remote.version > 1 &&
          remote.lastDeviceId !== identityRef.current.deviceId
        ) {
          setResumeSummary(buildResumeSummary(remote, pending));
        }

        await applyServerRecord(remote, pending);

        requestAnimationFrame(() => {
          if (remote.state.ui.scrollY > 0) {
            window.scrollTo({ top: remote.state.ui.scrollY, behavior: "auto" });
          }
        });

        if (pending.length > 0) {
          await flushOutbox();
        } else {
          setSyncStatus("synced");
        }
      } catch {
        setSyncStatus("offline");
      }
    }

    hydrate();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, applyServerRecord, flushOutbox, addLog]);

  useEffect(() => {
    if (!isOnline) {
      setSyncStatus("offline");
      return;
    }

    const es = new EventSource(`/api/workspaces/${encodeURIComponent(workspaceId)}/stream`);

    es.addEventListener("sync", async (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          sourceDeviceId: string;
          record: ServerWorkspaceRecord;
        };
        if (payload.sourceDeviceId === identityRef.current.deviceId) return;

        const pending = await loadOutboxDeltas(workspaceId);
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
        setOutbox([]);
        setConflicts([]);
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
  }, [workspaceId, isOnline, applyServerRecord, addLog]);

  useEffect(() => {
    const onOnline = () => {
      setBrowserOnline(true);
      addLog("sync", "Browser network restored — flushing IndexedDB outbox");
      setTimeout(() => void flushOutbox(), 80);
    };
    const onOffline = () => {
      setBrowserOnline(false);
      setSyncStatus("offline");
      addLog("offline", "Browser went offline — capturing deltas in IndexedDB");
    };
    const onPersistEmergency = () => {
      const snapshotWithScroll = setByFieldPath(
        stateRef.current,
        "ui.scrollY",
        Math.round(window.scrollY)
      );
      void saveLocalSnapshot({
        workspaceId,
        baseVersion: baseVersionRef.current,
        state: snapshotWithScroll,
        savedAt: Date.now(),
        lastDeviceLabel: identityRef.current.deviceLabel,
      });
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("pagehide", onPersistEmergency);
    document.addEventListener("visibilitychange", onPersistEmergency);

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("pagehide", onPersistEmergency);
      document.removeEventListener("visibilitychange", onPersistEmergency);
    };
  }, [workspaceId, flushOutbox, addLog]);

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
        void saveLocalSnapshot({
          workspaceId,
          baseVersion: baseVersionRef.current,
          state: next,
          savedAt: Date.now(),
          lastDeviceLabel: identityRef.current.deviceLabel,
        });
      }, 280);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (timer) window.clearTimeout(timer);
    };
  }, [workspaceId]);

  const updateField = useCallback(
    async (fieldPath: string, newValue: unknown, immediate = false) => {
      const prevState = stateRef.current;
      const oldValue = getByFieldPath(prevState, fieldPath);
      if (JSON.stringify(oldValue) === JSON.stringify(newValue)) return;

      const nextState = setByFieldPath(prevState, fieldPath, newValue);
      stateRef.current = nextState;
      setState(nextState);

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

      await saveLocalSnapshot({
        workspaceId,
        baseVersion: baseVersionRef.current,
        state: nextState,
        savedAt: Date.now(),
        lastDeviceLabel: identityRef.current.deviceLabel,
      });

      await enqueueOutboxDelta(delta);
      const updatedOutbox = await loadOutboxDeltas(workspaceId);
      setOutbox(updatedOutbox);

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
    [workspaceId, flushOutbox, addLog]
  );

  const toggleSimulatedOffline = useCallback(() => {
    setSimulatedOffline((prev) => {
      const next = !prev;
      if (next) {
        setSyncStatus("offline");
        addLog("offline", "Simulated offline mode enabled — edits stay safe in IndexedDB");
      } else {
        addLog("sync", "Connection restored — syncing queued offline deltas...");
        setTimeout(() => void flushOutbox(), 60);
      }
      return next;
    });
  }, [flushOutbox, addLog]);

  const resolveConflict = useCallback(
    async (conflict: FieldConflict, choice: "local" | "remote") => {
      const { nextState, resolutionDelta } = resolveConflictChoice(
        stateRef.current,
        conflict,
        choice,
        identityRef.current.deviceId,
        identityRef.current.deviceLabel
      );
      stateRef.current = nextState;
      setState(nextState);

      await saveLocalSnapshot({
        workspaceId,
        baseVersion: conflict.serverVersion,
        state: nextState,
        savedAt: Date.now(),
        lastDeviceLabel: identityRef.current.deviceLabel,
      });

      setConflicts((prev) => prev.filter((c) => c.conflictId !== conflict.conflictId));
      await enqueueOutboxDelta(resolutionDelta);
      addLog(
        "conflict",
        `Resolved conflict on ${conflict.fieldPath} using ${choice === "local" ? conflict.localDevice : conflict.remoteDevice}`
      );
      await flushOutbox();
    },
    [workspaceId, flushOutbox, addLog]
  );

  const resetWorkspace = useCallback(async () => {
    await clearOutboxForWorkspace(workspaceId);
    setOutbox([]);
    setConflicts([]);
    setResumeSummary(null);

    if (isOnlineRef.current) {
      const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}/reset`, {
        method: "POST",
      });
      if (res.ok) {
        const record = (await res.json()) as ServerWorkspaceRecord;
        await applyServerRecord(record, []);
      }
    } else {
      const fresh = createInitialWorkspaceState(workspaceId);
      stateRef.current = fresh;
      setState(fresh);
      await saveLocalSnapshot({
        workspaceId,
        baseVersion: 1,
        state: fresh,
        savedAt: Date.now(),
        lastDeviceLabel: identityRef.current.deviceLabel,
      });
    }
    addLog("restore", "Reset workspace to initial baseline");
  }, [workspaceId, applyServerRecord, addLog]);

  return {
    deviceId: identityRef.current.deviceId,
    deviceLabel,
    setDeviceLabel,
    state,
    baseVersion,
    outbox,
    conflicts,
    isOnline,
    simulatedOffline,
    toggleSimulatedOffline,
    syncStatus,
    resumeSummary,
    dismissResumeSummary: () => setResumeSummary(null),
    logs,
    lastSyncedAt,
    updateField,
    flushOutbox,
    resolveConflict,
    resetWorkspace,
  };
}
