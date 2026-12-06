import { useCallback, useEffect, useState } from "react";
import type { SessionCheckpoint, WorkspaceState } from "../../shared/types.ts";
import {
  clearCheckpointsForWorkspace,
  deleteCheckpointRecord,
  loadCheckpoints,
  saveCheckpointRecord,
} from "./indexedDb.ts";

export function useCheckpoints(workspaceId: string) {
  const [checkpoints, setCheckpoints] = useState<SessionCheckpoint[]>([]);

  const reloadCheckpoints = useCallback(async () => {
    const loaded = await loadCheckpoints(workspaceId);
    setCheckpoints(loaded);
  }, [workspaceId]);

  useEffect(() => {
    void reloadCheckpoints();
  }, [reloadCheckpoints]);

  const recordCheckpoint = useCallback(
    async (params: {
      state: WorkspaceState;
      baseVersion: number;
      deviceLabel: string;
      reason: SessionCheckpoint["reason"];
      label: string;
    }) => {
      const serialized = JSON.stringify(params.state);
      // Avoid creating duplicate back-to-back checkpoints with identical state
      const latest = checkpoints[0];
      if (
        latest &&
        params.reason !== "manual" &&
        JSON.stringify(latest.state) === serialized
      ) {
        return latest;
      }

      const checkpoint: SessionCheckpoint = {
        checkpointId: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        workspaceId,
        label: params.label,
        reason: params.reason,
        createdAt: Date.now(),
        deviceLabel: params.deviceLabel,
        baseVersion: params.baseVersion,
        state: structuredClone(params.state),
      };

      await saveCheckpointRecord(checkpoint);
      const updated = await loadCheckpoints(workspaceId);
      setCheckpoints(updated);
      return checkpoint;
    },
    [workspaceId, checkpoints]
  );

  const removeCheckpoint = useCallback(
    async (checkpointId: string) => {
      await deleteCheckpointRecord(workspaceId, checkpointId);
      const updated = await loadCheckpoints(workspaceId);
      setCheckpoints(updated);
    },
    [workspaceId]
  );

  const resetCheckpoints = useCallback(async () => {
    await clearCheckpointsForWorkspace(workspaceId);
    setCheckpoints([]);
  }, [workspaceId]);

  return {
    checkpoints,
    recordCheckpoint,
    removeCheckpoint,
    resetCheckpoints,
  };
}
