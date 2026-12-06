import fs from "node:fs";
import path from "node:path";
import { createInitialWorkspaceState } from "../shared/defaults.ts";
import { getByFieldPath, setByFieldPath } from "../shared/statePath.ts";
import type {
  FieldConflict,
  RejectedDeltaInfo,
  ServerWorkspaceRecord,
  StateDelta,
  SyncBatchRequest,
  SyncBatchResponse,
  UserRole,
} from "../shared/types.ts";

const DATA_DIR = path.resolve(process.cwd(), "data");
const STORE_FILE = path.join(DATA_DIR, "workspaces.json");

const AUTO_RESOLVE_PREFIXES = ["ui."];
const MAX_APPLIED_OP_IDS = 500;
const VALID_ROLES: UserRole[] = ["admin", "editor", "viewer"];

export class PermissionError extends Error {
  readonly statusCode = 403;
  readonly code: string;

  constructor(message: string, code = "FORBIDDEN") {
    super(message);
    this.name = "PermissionError";
    this.code = code;
  }
}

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
        // Backfill appliedOpIds if reading an older persisted file
        if (!Array.isArray(record.appliedOpIds)) {
          record.appliedOpIds = [];
        }
        this.workspaces.set(id, record);
      }
    } catch (err) {
      console.warn("Could not load persisted workspaces, starting fresh:", err);
    }
  }

  private saveToDisk(): void {
    if (!this.persistToDisk) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const serialized = JSON.stringify(
      Object.fromEntries(this.workspaces.entries()),
      null,
      2
    );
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
      appliedOpIds: [],
      lastDeviceId: "server-init",
      lastDeviceLabel: "Cloud Seed",
      lastUpdatedAt: Date.now(),
      recentDeltas: [],
    };
    this.workspaces.set(workspaceId, initial);
    this.saveToDisk();
    return initial;
  }

  /**
   * Resolves effective actor role while ensuring a client header cannot bypass
   * a stricter workspace policy (e.g. when workspace role is locked to "viewer").
   */
  private resolveEffectiveRole(
    record: ServerWorkspaceRecord,
    claimedRole?: UserRole
  ): UserRole {
    const workspaceRole = record.state.role;
    if (workspaceRole === "viewer" || claimedRole === "viewer") {
      return "viewer";
    }
    if (workspaceRole === "editor" && claimedRole === "admin") {
      return "editor";
    }
    if (claimedRole && VALID_ROLES.includes(claimedRole)) {
      return claimedRole;
    }
    return workspaceRole;
  }

  /**
   * Dedicated role switching endpoint for the demo/session policy controller.
   */
  setWorkspaceRole(
    workspaceId: string,
    role: UserRole,
    deviceId: string,
    deviceLabel: string
  ): ServerWorkspaceRecord {
    if (!VALID_ROLES.includes(role)) {
      throw new Error(`Invalid role: ${String(role)}`);
    }
    const record = this.getOrCreateWorkspace(workspaceId);
    if (record.state.role === role) {
      return record;
    }

    const oldRole = record.state.role;
    record.state = setByFieldPath(record.state, "role", role);
    record.version += 1;
    record.fieldVersions.role = {
      version: record.version,
      deviceId,
      deviceLabel,
      timestamp: Date.now(),
    };
    record.lastDeviceId = deviceId;
    record.lastDeviceLabel = deviceLabel;
    record.lastUpdatedAt = Date.now();
    record.recentDeltas = [
      ...record.recentDeltas.slice(-24),
      {
        opId: `role-${Date.now()}`,
        workspaceId,
        deviceId,
        deviceLabel,
        fieldPath: "role",
        oldValue: oldRole,
        newValue: role,
        baseVersion: record.version - 1,
        timestamp: Date.now(),
      },
    ];
    this.saveToDisk();
    return record;
  }

  resetWorkspace(workspaceId: string, claimedRole?: UserRole): ServerWorkspaceRecord {
    const existing = this.workspaces.get(workspaceId);
    if (existing) {
      const effectiveRole = this.resolveEffectiveRole(existing, claimedRole);
      if (effectiveRole === "viewer") {
        throw new PermissionError(
          "Permission denied: Viewer role cannot reset workspace.",
          "FORBIDDEN_VIEWER_RESET"
        );
      }
    }

    const fresh: ServerWorkspaceRecord = {
      workspaceId,
      version: 1,
      state: createInitialWorkspaceState(workspaceId),
      fieldVersions: {},
      appliedOpIds: [],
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
   * Applies field-level deltas with:
   * 1) Backend RBAC enforcement (viewer cannot mutate, non-admins cannot escalate role)
   * 2) Idempotent delta deduplication via appliedOpIds
   * 3) Causal field-level conflict detection
   */
  applyDeltaBatch(req: SyncBatchRequest): SyncBatchResponse {
    const record = this.getOrCreateWorkspace(req.workspaceId);
    const effectiveRole = this.resolveEffectiveRole(record, req.actorRole);

    if (effectiveRole === "viewer") {
      throw new PermissionError(
        "Permission denied: Viewer role is read-only and cannot sync state mutations.",
        "FORBIDDEN_VIEWER_SYNC"
      );
    }

    const acceptedOpIds: string[] = [];
    const deduplicatedOpIds: string[] = [];
    const rejectedOps: RejectedDeltaInfo[] = [];
    const conflicts: FieldConflict[] = [];

    const ordered = [...req.deltas].sort((a, b) => a.timestamp - b.timestamp);
    let mutatedState = false;

    for (const delta of ordered) {
      // Prevent privilege escalation via /sync from non-admin actors
      if (delta.fieldPath === "role" && effectiveRole !== "admin") {
        rejectedOps.push({
          opId: delta.opId,
          fieldPath: delta.fieldPath,
          reason: "Only Admin role can modify workspace role policy via sync.",
        });
        continue;
      }

      const result = this.applySingleDelta(record, delta);
      if (result.deduplicated) {
        acceptedOpIds.push(delta.opId);
        deduplicatedOpIds.push(delta.opId);
      } else if (result.accepted) {
        acceptedOpIds.push(delta.opId);
        mutatedState = true;
      } else if (result.conflict) {
        conflicts.push(result.conflict);
      }
    }

    if (mutatedState) {
      record.lastDeviceId = req.deviceId;
      record.lastDeviceLabel = req.deviceLabel;
      record.lastUpdatedAt = Date.now();
      this.saveToDisk();
    }

    return {
      acceptedOpIds,
      deduplicatedOpIds,
      rejectedOps,
      conflicts,
      record,
    };
  }

  private applySingleDelta(
    record: ServerWorkspaceRecord,
    delta: StateDelta
  ): { accepted: boolean; deduplicated?: boolean; conflict?: FieldConflict } {
    if (record.appliedOpIds.includes(delta.opId)) {
      return { accepted: true, deduplicated: true };
    }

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
    record.appliedOpIds = [
      ...record.appliedOpIds.slice(-(MAX_APPLIED_OP_IDS - 1)),
      delta.opId,
    ];
    record.recentDeltas = [...record.recentDeltas.slice(-24), delta];

    return { accepted: true };
  }
}
