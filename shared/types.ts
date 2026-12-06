export type WorkflowStage = "data" | "layout" | "rules" | "publish";

export type UserRole = "admin" | "editor" | "viewer";

export interface DashboardWidget {
  id: string;
  title: string;
  metric: string;
  value: number;
  chartType: "bar" | "line" | "kpi";
  threshold: number;
  notes: string;
}

export interface PartialActionState {
  actionName: string;
  active: boolean;
  currentStep: number;
  totalSteps: number;
  completedSubsteps: string[];
  targetWidgetIds: string[];
}

export interface TemporaryCalculations {
  growthRatePct: number;
  monthlyBurn: number;
  targetRunwayMonths: number;
}

export interface UiContextState {
  scrollY: number;
  activeTab: string;
  openPanel: "none" | "inspector" | "calculator" | "publish";
  focusedField: string | null;
  searchQuery: string;
}

export interface WorkspaceState {
  workspaceId: string;
  title: string;
  workflowStage: WorkflowStage;
  role: UserRole;
  selectedWidgetId: string | null;
  selectedFilterTags: string[];
  widgets: DashboardWidget[];
  unsavedDrafts: Record<string, string>;
  tempCalc: TemporaryCalculations;
  partialAction: PartialActionState;
  ui: UiContextState;
}

export interface StateDelta {
  opId: string;
  workspaceId: string;
  deviceId: string;
  deviceLabel: string;
  fieldPath: string;
  oldValue: unknown;
  newValue: unknown;
  baseVersion: number;
  timestamp: number;
}

export interface FieldVersionMeta {
  version: number;
  deviceId: string;
  deviceLabel: string;
  timestamp: number;
}

export interface FieldConflict {
  conflictId: string;
  fieldPath: string;
  baseValue: unknown;
  localValue: unknown;
  remoteValue: unknown;
  localDevice: string;
  remoteDevice: string;
  localTimestamp: number;
  remoteTimestamp: number;
  serverVersion: number;
}

export interface ServerWorkspaceRecord {
  workspaceId: string;
  version: number;
  state: WorkspaceState;
  fieldVersions: Record<string, FieldVersionMeta>;
  appliedOpIds: string[];
  lastDeviceId: string;
  lastDeviceLabel: string;
  lastUpdatedAt: number;
  recentDeltas: StateDelta[];
}

export interface RejectedDeltaInfo {
  opId: string;
  fieldPath: string;
  reason: string;
}

export interface SyncBatchRequest {
  workspaceId: string;
  deviceId: string;
  deviceLabel: string;
  actorRole?: UserRole;
  deltas: StateDelta[];
}

export interface SyncBatchResponse {
  acceptedOpIds: string[];
  deduplicatedOpIds: string[];
  rejectedOps: RejectedDeltaInfo[];
  conflicts: FieldConflict[];
  record: ServerWorkspaceRecord;
}

export interface ResumeSummary {
  hasRemoteState: boolean;
  fromDeviceLabel: string;
  lastUpdatedAt: number;
  workflowStage: WorkflowStage;
  unsavedDraftCount: number;
  selectedWidgetTitle: string | null;
  hasPartialAction: boolean;
  partialActionStep: string;
  message: string;
}

export interface SessionCheckpoint {
  checkpointId: string;
  workspaceId: string;
  label: string;
  reason: "manual" | "stage-change" | "conflict-resolved" | "reconnect" | "crash-guard";
  createdAt: number;
  deviceLabel: string;
  baseVersion: number;
  state: WorkspaceState;
}

export interface RecoveryAnalytics {
  restorationLatencyMs: number | null;
  lastSyncLatencyMs: number | null;
  avgSyncLatencyMs: number | null;
  syncSamples: number;
  totalSyncedDeltas: number;
  deduplicatedDeltas: number;
  resolvedConflicts: number;
  retryAttempts: number;
  lastRestoredAt: number | null;
}
