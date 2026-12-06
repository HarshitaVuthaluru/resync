import fs from "node:fs";
import path from "node:path";
import { createInitialWorkspaceState } from "../shared/defaults.ts";
import { getByFieldPath, setByFieldPath } from "../shared/statePath.ts";
import type {
  FieldConflict,
  ServerWorkspaceRecord,
  StateDelta,
  SyncBatchRequest,
  SyncBatchResponse,
} from "../shared/types.ts";

const DATA_DIR = path.resolve(process.cwd(), "data");
const STORE_FILE = path.join(DATA_DIR, "workspaces.json");

// Ephemeral UI fields auto-resolve by latest timestamp instead of interrupting the user.
const AUTO_RESOLVE_PREFIXES = ["ui."];

export class WorkspaceStore {
  private workspaces = new Map<string, ServerWorkspaceRecord>();

  constructor(private persistToDisk = true) {
    if (this.persistToDisk) {
      this.loadFromDisk();
    }
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(STORE_FILE)) return;
      const raw = fs.readFileSync(STORE_FILE, "utf-8");
      const parsed = JSON.parse(raw) as Record<string, ServerWorkspaceRecord>;
      for (const [id, record] of Object.entries(parsed)) {
        this.workspaces.set(id, record);
      }
    } catch (err) {
      console.warn("Could not load persisted workspaces, starting fresh:", err);
    }
  }

  private saveToDisk(): void {
    if (!this.persistToDisk) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const serialized = JSON.stringify(Object.fromEntries(this.workspaces.entries()), null, 2);
    const tmpFile = `${STORE_FILE}.tmp`;
    fs.writeFileSync(tmpFile, serialized, "utf-8");
    fs.renameSync(tmpFile, STORE_FILE);
  }

  getOrCreateWorkspace(workspaceId: string): ServerWorkspaceRecord {
    const existing = this.workspaces.get(workspaceId);
    if (existing) return existing;

    const initial: ServerWorkspaceRecord = {
      workspaceId,
      version: 1,
      state: createInitialWorkspaceState(workspaceId),
      fieldVersions: {},
      lastDeviceId: "server-init",
      lastDeviceLabel: "Cloud Seed",
      lastUpdatedAt: Date.now(),
      recentDeltas: [],
    };
    this.workspaces.set(workspaceId, initial);
    this.saveToDisk();
    return initial;
  }

  resetWorkspace(workspaceId: string): ServerWorkspaceRecord {
    const fresh: ServerWorkspaceRecord = {
      workspaceId,
      version: 1,
      state: createInitialWorkspaceState(workspaceId),
      fieldVersions: {},
      lastDeviceId: "server-reset",
      lastDeviceLabel: "Workspace Reset",
      lastUpdatedAt: Date.now(),
      recentDeltas: [],
    };
    this.workspaces.set(workspaceId, fresh);
    this.saveToDisk();
    return fresh;
  }

  /**
   * Applies field-level deltas with causal conflict detection.
   * Non-conflicting edits on different fields merge automatically; only true
   * concurrent edits to the exact same fieldPath from different devices raise a conflict.
   */
  applyDeltaBatch(req: SyncBatchRequest): SyncBatchResponse {
    const record = this.getOrCreateWorkspace(req.workspaceId);
    const acceptedOpIds: string[] = [];
    const conflicts: FieldConflict[] = [];

    const ordered = [...req.deltas].sort((a, b) => a.timestamp - b.timestamp);

    for (const delta of ordered) {
      const result = this.applySingleDelta(record, delta);
      if (result.accepted) {
        acceptedOpIds.push(delta.opId);
      } else if (result.conflict) {
        conflicts.push(result.conflict);
      }
    }

    if (acceptedOpIds.length > 0) {
      record.lastDeviceId = req.deviceId;
      record.lastDeviceLabel = req.deviceLabel;
      record.lastUpdatedAt = Date.now();
      this.saveToDisk();
    }

    return {
      acceptedOpIds,
      conflicts,
      record,
    };
  }

  private applySingleDelta(
    record: ServerWorkspaceRecord,
    delta: StateDelta
  ): { accepted: boolean; conflict?: FieldConflict } {
    const fieldMeta = record.fieldVersions[delta.fieldPath];
    const currentServerValue = getByFieldPath(record.state, delta.fieldPath);
    const isAutoResolve = AUTO_RESOLVE_PREFIXES.some((p) =>
      delta.fieldPath.startsWith(p)
    );

    const hasConcurrentWrite =
      fieldMeta !== undefined &&
      fieldMeta.version > delta.baseVersion &&
      fieldMeta.deviceId !== delta.deviceId;

    if (hasConcurrentWrite && !isAutoResolve) {
      const sameValue =
        JSON.stringify(currentServerValue) === JSON.stringify(delta.newValue);
      if (!sameValue) {
        return {
          accepted: false,
          conflict: {
            conflictId: `cf-${delta.opId}`,
            fieldPath: delta.fieldPath,
            baseValue: delta.oldValue,
            localValue: delta.newValue,
            remoteValue: currentServerValue,
            localDevice: delta.deviceLabel,
            remoteDevice: fieldMeta.deviceLabel,
            localTimestamp: delta.timestamp,
            remoteTimestamp: fieldMeta.timestamp,
            serverVersion: record.version,
          },
        };
      }
    }

    record.state = setByFieldPath(record.state, delta.fieldPath, delta.newValue);
    record.version += 1;
    record.fieldVersions[delta.fieldPath] = {
      version: record.version,
      deviceId: delta.deviceId,
      deviceLabel: delta.deviceLabel,
      timestamp: delta.timestamp,
    };
    record.recentDeltas = [...record.recentDeltas.slice(-24), delta];

    return { accepted: true };
  }
}
