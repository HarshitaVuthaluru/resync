import type { DashboardWidget, WorkspaceState } from "./types.ts";

/**
 * Reads a value from WorkspaceState using a stable dot-path.
 * Supports widget ID addressing such as "widgets.w-mrr.title".
 */
export function getByFieldPath(state: WorkspaceState, fieldPath: string): unknown {
  const parts = fieldPath.split(".");
  if (parts[0] === "widgets" && parts.length >= 2) {
    const widgetId = parts[1];
    const widget = state.widgets.find((w) => w.id === widgetId);
    if (!widget) return undefined;
    if (parts.length === 2) return widget;
    return (widget as unknown as Record<string, unknown>)[parts[2]];
  }

  let current: unknown = state;
  for (const part of parts) {
    if (current == null || typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

/**
 * Returns a new cloned WorkspaceState with `value` applied at `fieldPath`.
 * Uses immutable updates so React and snapshot diffs remain predictable.
 */
export function setByFieldPath(
  state: WorkspaceState,
  fieldPath: string,
  value: unknown
): WorkspaceState {
  const next: WorkspaceState = structuredClone(state);
  const parts = fieldPath.split(".");

  if (parts[0] === "widgets" && parts.length >= 2) {
    const widgetId = parts[1];
    const idx = next.widgets.findIndex((w) => w.id === widgetId);

    if (parts.length === 2) {
      if (value == null && idx !== -1) {
        next.widgets.splice(idx, 1);
      } else if (value && typeof value === "object") {
        const widget = value as DashboardWidget;
        if (idx === -1) {
          next.widgets.push(widget);
        } else {
          next.widgets[idx] = widget;
        }
      }
      return next;
    }

    if (idx !== -1 && parts.length === 3) {
      (next.widgets[idx] as unknown as Record<string, unknown>)[parts[2]] = value;
    }
    return next;
  }

  let current: Record<string, unknown> = next as unknown as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    if (current[key] == null || typeof current[key] !== "object") {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }

  const leaf = parts[parts.length - 1];
  current[leaf] = value;
  return next;
}

/**
 * Formats a technical fieldPath into a friendly label for the Conflict Resolver and Resume banner.
 */
export function formatFieldLabel(fieldPath: string): string {
  if (fieldPath.startsWith("widgets.")) {
    const [, widgetId, prop] = fieldPath.split(".");
    const propLabel = prop ? ` (${prop})` : "";
    return `Widget "${widgetId}"${propLabel}`;
  }

  const map: Record<string, string> = {
    title: "Dashboard Title",
    workflowStage: "Workflow Stage",
    role: "Active Permission Role",
    selectedWidgetId: "Selected Component",
    selectedFilterTags: "Active Filters",
    "unsavedDrafts.executiveSummary": "Unsaved Executive Summary Draft",
    "unsavedDrafts.alertPolicyNote": "Unsaved Alert Policy Draft",
    "tempCalc.growthRatePct": "Temporary Calc: Growth Rate (%)",
    "tempCalc.monthlyBurn": "Temporary Calc: Monthly Burn ($)",
    "tempCalc.targetRunwayMonths": "Temporary Calc: Target Runway (mo)",
    "partialAction.active": "Partial Publish State",
    "partialAction.currentStep": "Partial Publish Step",
    "partialAction.completedSubsteps": "Partial Publish Completed Substeps",
    "ui.scrollY": "UI Scroll Position",
    "ui.activeTab": "Active Navigation Tab",
    "ui.openPanel": "Open Side Panel",
    "ui.focusedField": "Focused Input Field",
    "ui.searchQuery": "Search Query",
  };

  return map[fieldPath] ?? fieldPath;
}
