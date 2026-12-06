import { setByFieldPath } from "../../shared/statePath.ts";
import type {
  ServerWorkspaceRecord,
  StateDelta,
  SyncBatchResponse,
  UserRole,
  WorkspaceState,
} from "../../shared/types.ts";
import type { LocalSnapshotRecord } from "./indexedDb.ts";

export class SyncHttpError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "SyncHttpError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Exponential backoff delay for failed sync attempts (1s -> 2s -> 4s -> 8s -> max 30s).
 */
export function computeRetryDelayMs(attempt: number): number {
  const clamped = Math.max(0, Math.min(attempt, 5));
  return Math.min(30_000, 1000 * Math.pow(2, clamped));
}

/**
 * Deduplicates pending deltas by opId while preserving chronological timestamp order.
 */
export function deduplicateOutbox(deltas: StateDelta[]): StateDelta[] {
  const seen = new Set<string>();
  const unique: StateDelta[] = [];
  const ordered = [...deltas].sort((a, b) => a.timestamp - b.timestamp);

  for (const delta of ordered) {
    if (seen.has(delta.opId)) continue;
    seen.add(delta.opId);
    unique.push(delta);
  }
  return unique;
}

/**
 * Reconciles a remote server record with local IndexedDB snapshot and pending outbox deltas.
 * Preserves local ephemeral UI scroll/focus context if the local snapshot is at least as fresh
 * as the remote state and originated from this session.
 */
export function reconcileServerWithLocal(
  remote: ServerWorkspaceRecord,
  pendingOutbox: StateDelta[],
  localSnapshot: LocalSnapshotRecord | null
): WorkspaceState {
  let merged = structuredClone(remote.state);

  if (
    localSnapshot &&
    localSnapshot.baseVersion >= remote.version &&
    localSnapshot.savedAt > remote.lastUpdatedAt
  ) {
    merged = setByFieldPath(merged, "ui.scrollY", localSnapshot.state.ui.scrollY);
    merged = setByFieldPath(
      merged,
      "ui.focusedField",
      localSnapshot.state.ui.focusedField
    );
  }

  for (const delta of deduplicateOutbox(pendingOutbox)) {
    merged = setByFieldPath(merged, delta.fieldPath, delta.newValue);
  }

  return merged;
}

export async function fetchWorkspaceRecord(
  workspaceId: string
): Promise<ServerWorkspaceRecord> {
  const res = await fetch(`/api/workspaces/${encodeURIComponent(workspaceId)}`);
  if (!res.ok) {
    throw new SyncHttpError(`Failed to load workspace (${res.status})`, res.status);
  }
  return (await res.json()) as ServerWorkspaceRecord;
}

export async function postSyncBatch(params: {
  workspaceId: string;
  deviceId: string;
  deviceLabel: string;
  actorRole: UserRole;
  deltas: StateDelta[];
}): Promise<SyncBatchResponse> {
  const uniqueDeltas = deduplicateOutbox(params.deltas);
  const res = await fetch(
    `/api/workspaces/${encodeURIComponent(params.workspaceId)}/sync`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-actor-role": params.actorRole,
      },
      body: JSON.stringify({
        workspaceId: params.workspaceId,
        deviceId: params.deviceId,
        deviceLabel: params.deviceLabel,
        actorRole: params.actorRole,
        deltas: uniqueDeltas,
      }),
    }
  );

  if (!res.ok) {
    let message = `Sync HTTP ${res.status}`;
    let code: string | undefined;
    try {
      const errBody = (await res.json()) as { error?: string; code?: string };
      if (errBody.error) message = errBody.error;
      code = errBody.code;
    } catch {
      // Non-JSON error body
    }
    throw new SyncHttpError(message, res.status, code);
  }

  return (await res.json()) as SyncBatchResponse;
}

export async function postWorkspaceRole(params: {
  workspaceId: string;
  role: UserRole;
  deviceId: string;
  deviceLabel: string;
}): Promise<ServerWorkspaceRecord> {
  const res = await fetch(
    `/api/workspaces/${encodeURIComponent(params.workspaceId)}/role`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        role: params.role,
        deviceId: params.deviceId,
        deviceLabel: params.deviceLabel,
      }),
    }
  );
  if (!res.ok) {
    throw new SyncHttpError(`Failed to update role (${res.status})`, res.status);
  }
  return (await res.json()) as ServerWorkspaceRecord;
}

export async function postWorkspaceReset(
  workspaceId: string,
  actorRole: UserRole
): Promise<ServerWorkspaceRecord> {
  const res = await fetch(
    `/api/workspaces/${encodeURIComponent(workspaceId)}/reset`,
    {
      method: "POST",
      headers: { "x-actor-role": actorRole },
    }
  );
  if (!res.ok) {
    let message = `Reset HTTP ${res.status}`;
    let code: string | undefined;
    try {
      const errBody = (await res.json()) as { error?: string; code?: string };
      if (errBody.error) message = errBody.error;
      code = errBody.code;
    } catch {
      // Ignore
    }
    throw new SyncHttpError(message, res.status, code);
  }
  return (await res.json()) as ServerWorkspaceRecord;
}
