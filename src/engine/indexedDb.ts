import type { StateDelta, WorkspaceState } from "../../shared/types.ts";

const DB_NAME = "statesync_web_db";
const DB_VERSION = 1;
const SNAPSHOT_STORE = "snapshots";
const OUTBOX_STORE = "outbox";

export interface LocalSnapshotRecord {
  workspaceId: string;
  baseVersion: number;
  state: WorkspaceState;
  savedAt: number;
  lastDeviceLabel: string;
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
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB"));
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
    localStorage.setItem(`statesync:snapshot:${record.workspaceId}`, JSON.stringify(record));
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
      req.onsuccess = () => resolve((req.result as LocalSnapshotRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch {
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
    const existing = await loadOutboxDeltas(delta.workspaceId);
    existing.push(delta);
    localStorage.setItem(`statesync:outbox:${delta.workspaceId}`, JSON.stringify(existing));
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
    const remaining = (await loadOutboxDeltas(workspaceId)).filter(
      (item) => !opIds.includes(item.opId)
    );
    localStorage.setItem(`statesync:outbox:${workspaceId}`, JSON.stringify(remaining));
  }
}

export async function clearOutboxForWorkspace(workspaceId: string): Promise<void> {
  const deltas = await loadOutboxDeltas(workspaceId);
  await removeOutboxDeltas(
    workspaceId,
    deltas.map((d) => d.opId)
  );
}
