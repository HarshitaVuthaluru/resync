import { WORKFLOW_STAGES } from "../../shared/defaults.ts";
import { setByFieldPath } from "../../shared/statePath.ts";
import type {
  FieldConflict,
  ResumeSummary,
  ServerWorkspaceRecord,
  StateDelta,
  WorkspaceState,
} from "../../shared/types.ts";

/**
 * Generates a human-readable reconstruction summary matching SNH-WD-01's core requirement:
 * "You were editing this dashboard, at this exact workflow stage, with these unsaved changes."
 */
export function buildResumeSummary(
  record: ServerWorkspaceRecord,
  pendingOutbox: StateDelta[]
): ResumeSummary {
  const { state, lastDeviceLabel, lastUpdatedAt } = record;
  const stageMeta =
    WORKFLOW_STAGES.find((s) => s.id === state.workflowStage) ?? WORKFLOW_STAGES[0];

  const nonEmptyDrafts = Object.values(state.unsavedDrafts).filter(
    (v) => v.trim().length > 0
  ).length;
  const unsavedDraftCount = nonEmptyDrafts + pendingOutbox.length;

  const selectedWidget =
    state.widgets.find((w) => w.id === state.selectedWidgetId)?.title ?? null;

  const hasPartialAction =
    state.partialAction.active ||
    state.partialAction.currentStep > 0 ||
    state.partialAction.completedSubsteps.length > 0;
  const partialActionStep = `${state.partialAction.currentStep}/${state.partialAction.totalSteps}`;

  const parts: string[] = [
    `You were editing "${state.title}" on ${lastDeviceLabel}`,
    `at Stage ${stageMeta.label}`,
  ];
  if (selectedWidget) {
    parts.push(`focused on "${selectedWidget}"`);
  }
  if (unsavedDraftCount > 0) {
    parts.push(`with ${unsavedDraftCount} unsaved draft/queued change(s)`);
  }
  if (hasPartialAction) {
    parts.push(`and an unfinished publish workflow (Step ${partialActionStep})`);
  }

  return {
    hasRemoteState: true,
    fromDeviceLabel: lastDeviceLabel,
    lastUpdatedAt,
    workflowStage: state.workflowStage,
    unsavedDraftCount,
    selectedWidgetTitle: selectedWidget,
    hasPartialAction,
    partialActionStep,
    message: `${parts.join(", ")}.`,
  };
}

/**
 * Applies a chosen conflict resolution ("local", "remote", or "custom") and returns
 * the updated state plus a forced-version delta to converge both devices.
 */
export function resolveConflictChoice(
  currentState: WorkspaceState,
  conflict: FieldConflict,
  choice: "local" | "remote" | "custom",
  deviceId: string,
  deviceLabel: string,
  customValue?: unknown
): { nextState: WorkspaceState; resolutionDelta: StateDelta } {
  const chosenValue =
    choice === "local"
      ? conflict.localValue
      : choice === "remote"
      ? conflict.remoteValue
      : customValue;

  const nextState = setByFieldPath(currentState, conflict.fieldPath, chosenValue);

  const resolutionDelta: StateDelta = {
    opId: `resolve-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    workspaceId: currentState.workspaceId,
    deviceId,
    deviceLabel,
    fieldPath: conflict.fieldPath,
    oldValue: conflict.remoteValue,
    newValue: chosenValue,
    baseVersion: conflict.serverVersion,
    timestamp: Date.now(),
  };

  return { nextState, resolutionDelta };
}
