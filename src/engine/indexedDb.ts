import type {
  FieldConflict,
  FieldVersionMeta,
  RecoveryAnalytics,
  SessionCheckpoint,
  StateDelta,
  WorkspaceState,
} from "../../shared/types.ts";

const DB_NAME = "statesync_web_db";
const DB_VERSION = 2;
const SNAPSHOT_STORE = "snapshots";
const OUTBOX_STORE = "outbox";
const CONFLICTS_STORE = "conflicts";
const CHECKPOINTS_STORE = "checkpoints";
const ANALYTICS_STORE = "analytics";

export interface LocalSnapshotRecord {
  workspaceId: string;
  baseVersion: number;
  state: WorkspaceState;
  fieldVersions?: Record<string, FieldVersionMeta>;
  savedAt: number;
  lastDeviceLabel: string;
}

export function createEmptyAnalytics(): RecoveryAnalytics {
  return {
    restorationLatencyMs: null,
    lastSyncLatencyMs: null,
    avgSyncLatencyMs: null,
    syncSamples: 0,
    totalSyncedDeltas: 0,
    deduplicatedDeltas: 0,
    resolvedConflicts: 0,
    retryAttempts: 0,
    lastRestoredAt: null,
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        db.createObjectStore(SNAPSHOT_STORE, { keyPath: "workspaceId" });
      }
      if (!db.objectStoreNames.contains(OUTBOX_STORE)) {
        const store = db.createObjectStore(OUTBOX_STORE, { keyPath: "opId" });
        store.createIndex("byWorkspace", "workspaceId", { unique: false });
      }
      if (!db.objectStoreNames.contains(CONFLICTS_STORE)) {
        db.createObjectStore(CONFLICTS_STORE, { keyPath: "workspaceId" });
      }
      if (!db.objectStoreNames.contains(CHECKPOINTS_STORE)) {
        const store = db.createObjectStore(CHECKPOINTS_STORE, {
          keyPath: "checkpointId",
        });
        store.createIndex("byWorkspace", "workspaceId", { unique: false });
      }
      if (!db.objectStoreNames.contains(ANALYTICS_STORE)) {
        db.createObjectStore(ANALYTICS_STORE, { keyPath: "workspaceId" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("Failed to open IndexedDB"));
  });
}

export async function saveLocalSnapshot(record: LocalSnapshotRecord): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, "readwrite");
      tx.objectStore(SNAPSHOT_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        `statesync:snapshot:${record.workspaceId}`,
        JSON.stringify(record)
      );
    }
  }
}

export async function loadLocalSnapshot(
  workspaceId: string
): Promise<LocalSnapshotRecord | null> {
  try {
    const db = await openDatabase();
    const result = await new Promise<LocalSnapshotRecord | null>((resolve, reject) => {
      const tx = db.transaction(SNAPSHOT_STORE, "readonly");
      const req = tx.objectStore(SNAPSHOT_STORE).get(workspaceId);
      req.onsuccess = () =>
        resolve((req.result as LocalSnapshotRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(`statesync:snapshot:${workspaceId}`);
    return raw ? (JSON.parse(raw) as LocalSnapshotRecord) : null;
  }
}

export async function enqueueOutboxDelta(delta: StateDelta): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, "readwrite");
      tx.objectStore(OUTBOX_STORE).put(delta);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    if (typeof localStorage === "undefined") return;
    const existing = await loadOutboxDeltas(delta.workspaceId);
    if (!existing.some((d) => d.opId === delta.opId)) {
      existing.push(delta);
      localStorage.setItem(
        `statesync:outbox:${delta.workspaceId}`,
        JSON.stringify(existing)
      );
    }
  }
}

export async function loadOutboxDeltas(workspaceId: string): Promise<StateDelta[]> {
  try {
    const db = await openDatabase();
    const items = await new Promise<StateDelta[]>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, "readonly");
      const index = tx.objectStore(OUTBOX_STORE).index("byWorkspace");
      const req = index.getAll(workspaceId);
      req.onsuccess = () => resolve((req.result as StateDelta[] | undefined) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => a.timestamp - b.timestamp);
  } catch {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(`statesync:outbox:${workspaceId}`);
    return raw ? (JSON.parse(raw) as StateDelta[]) : [];
  }
}

export async function removeOutboxDeltas(
  workspaceId: string,
  opIds: string[]
): Promise<void> {
  if (opIds.length === 0) return;
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(OUTBOX_STORE, "readwrite");
      const store = tx.objectStore(OUTBOX_STORE);
      for (const opId of opIds) {
        store.delete(opId);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    if (typeof localStorage === "undefined") return;
    const remaining = (await loadOutboxDeltas(workspaceId)).filter(
      (item) => !opIds.includes(item.opId)
    );
    localStorage.setItem(
      `statesync:outbox:${workspaceId}`,
      JSON.stringify(remaining)
    );
  }
}

export async function clearOutboxForWorkspace(workspaceId: string): Promise<void> {
  const deltas = await loadOutboxDeltas(workspaceId);
  await removeOutboxDeltas(
    workspaceId,
    deltas.map((d) => d.opId)
  );
}

export async function savePersistedConflicts(
  workspaceId: string,
  items: FieldConflict[]
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CONFLICTS_STORE, "readwrite");
      tx.objectStore(CONFLICTS_STORE).put({ workspaceId, items });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        `statesync:conflicts:${workspaceId}`,
        JSON.stringify(items)
      );
    }
  }
}

export async function loadPersistedConflicts(
  workspaceId: string
): Promise<FieldConflict[]> {
  try {
    const db = await openDatabase();
    const record = await new Promise<{ items: FieldConflict[] } | null>(
      (resolve, reject) => {
        const tx = db.transaction(CONFLICTS_STORE, "readonly");
        const req = tx.objectStore(CONFLICTS_STORE).get(workspaceId);
        req.onsuccess = () =>
          resolve((req.result as { items: FieldConflict[] } | undefined) ?? null);
        req.onerror = () => reject(req.error);
      }
    );
    db.close();
    return record?.items ?? [];
  } catch {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(`statesync:conflicts:${workspaceId}`);
    return raw ? (JSON.parse(raw) as FieldConflict[]) : [];
  }
}

export async function saveCheckpointRecord(
  checkpoint: SessionCheckpoint
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINTS_STORE, "readwrite");
      tx.objectStore(CHECKPOINTS_STORE).put(checkpoint);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    if (typeof localStorage === "undefined") return;
    const list = await loadCheckpoints(checkpoint.workspaceId);
    const next = [
      checkpoint,
      ...list.filter((c) => c.checkpointId !== checkpoint.checkpointId),
    ].slice(0, 25);
    localStorage.setItem(
      `statesync:checkpoints:${checkpoint.workspaceId}`,
      JSON.stringify(next)
    );
  }
}

export async function loadCheckpoints(
  workspaceId: string
): Promise<SessionCheckpoint[]> {
  try {
    const db = await openDatabase();
    const items = await new Promise<SessionCheckpoint[]>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINTS_STORE, "readonly");
      const index = tx.objectStore(CHECKPOINTS_STORE).index("byWorkspace");
      const req = index.getAll(workspaceId);
      req.onsuccess = () =>
        resolve((req.result as SessionCheckpoint[] | undefined) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items.sort((a, b) => b.createdAt - a.createdAt).slice(0, 25);
  } catch {
    if (typeof localStorage === "undefined") return [];
    const raw = localStorage.getItem(`statesync:checkpoints:${workspaceId}`);
    return raw ? (JSON.parse(raw) as SessionCheckpoint[]) : [];
  }
}

export async function deleteCheckpointRecord(
  workspaceId: string,
  checkpointId: string
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(CHECKPOINTS_STORE, "readwrite");
      tx.objectStore(CHECKPOINTS_STORE).delete(checkpointId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    if (typeof localStorage === "undefined") return;
    const list = (await loadCheckpoints(workspaceId)).filter(
      (c) => c.checkpointId !== checkpointId
    );
    localStorage.setItem(
      `statesync:checkpoints:${workspaceId}`,
      JSON.stringify(list)
    );
  }
}

export async function clearCheckpointsForWorkspace(
  workspaceId: string
): Promise<void> {
  const list = await loadCheckpoints(workspaceId);
  for (const cp of list) {
    await deleteCheckpointRecord(workspaceId, cp.checkpointId);
  }
}

export async function savePersistedAnalytics(
  workspaceId: string,
  analytics: RecoveryAnalytics
): Promise<void> {
  try {
    const db = await openDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(ANALYTICS_STORE, "readwrite");
      tx.objectStore(ANALYTICS_STORE).put({ workspaceId, ...analytics });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        `statesync:analytics:${workspaceId}`,
        JSON.stringify(analytics)
      );
    }
  }
}

export async function loadPersistedAnalytics(
  workspaceId: string
): Promise<RecoveryAnalytics> {
  try {
    const db = await openDatabase();
    const record = await new Promise<
      (RecoveryAnalytics & { workspaceId: string }) | null
    >((resolve, reject) => {
      const tx = db.transaction(ANALYTICS_STORE, "readonly");
      const req = tx.objectStore(ANALYTICS_STORE).get(workspaceId);
      req.onsuccess = () =>
        resolve(
          (req.result as (RecoveryAnalytics & { workspaceId: string }) | undefined) ??
            null
        );
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (!record) return createEmptyAnalytics();
    const { workspaceId: _ignored, ...analytics } = record;
    return analytics;
  } catch {
    if (typeof localStorage === "undefined") return createEmptyAnalytics();
    const raw = localStorage.getItem(`statesync:analytics:${workspaceId}`);
    return raw ? (JSON.parse(raw) as RecoveryAnalytics) : createEmptyAnalytics();
  }
}
