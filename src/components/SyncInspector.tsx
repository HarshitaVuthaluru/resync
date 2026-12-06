import { useState } from "react";
import {
  Activity,
  BarChart2,
  BookmarkPlus,
  Check,
  Code2,
  Copy,
  Database,
  History,
  Layers,
  RotateCcw,
  Send,
  Trash2,
} from "lucide-react";
import { formatFieldLabel } from "../../shared/statePath.ts";
import type {
  FieldVersionMeta,
  RecoveryAnalytics,
  SessionCheckpoint,
  StateDelta,
  WorkspaceState,
} from "../../shared/types.ts";
import type { SyncLogEntry, SyncStatus } from "../engine/useStateSync.ts";

type InspectorTab = "overview" | "json" | "timeline" | "analytics";

interface SyncInspectorProps {
  state: WorkspaceState;
  outbox: StateDelta[];
  logs: SyncLogEntry[];
  fieldVersions: Record<string, FieldVersionMeta>;
  checkpoints: SessionCheckpoint[];
  analytics: RecoveryAnalytics;
  baseVersion: number;
  deviceId: string;
  syncStatus: SyncStatus;
  onFlushNow: () => void;
  onSaveCheckpoint: (label?: string) => void;
  onRestoreCheckpoint: (checkpoint: SessionCheckpoint) => void;
  onDeleteCheckpoint: (checkpointId: string) => void;
  isOnline: boolean;
}

export function SyncInspector({
  state,
  outbox,
  logs,
  fieldVersions,
  checkpoints,
  analytics,
  baseVersion,
  deviceId,
  syncStatus,
  onFlushNow,
  onSaveCheckpoint,
  onRestoreCheckpoint,
  onDeleteCheckpoint,
  isOnline,
}: SyncInspectorProps) {
  const [activeTab, setActiveTab] = useState<InspectorTab>("overview");
  const [checkpointLabel, setCheckpointLabel] = useState("");
  const [copiedJson, setCopiedJson] = useState(false);

  const unsavedCount = Object.values(state.unsavedDrafts).filter(
    (v) => v.trim().length > 0
  ).length;
  const fieldVersionEntries = Object.entries(fieldVersions).sort(
    (a, b) => b[1].version - a[1].version
  );

  const copyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(state, null, 2));
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1500);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <aside className="space-y-4">
      {/* Tab Switcher */}
      <div className="grid grid-cols-4 gap-1 rounded-xl border border-slate-800 bg-slate-900/90 p-1 text-[11px] font-semibold">
        <button
          type="button"
          onClick={() => setActiveTab("overview")}
          className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 transition ${
            activeTab === "overview"
              ? "bg-indigo-600 text-white"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Layers className="h-3.5 w-3.5" />
          State
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("json")}
          className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 transition ${
            activeTab === "json"
              ? "bg-indigo-600 text-white"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <Code2 className="h-3.5 w-3.5" />
          JSON/Ver
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("timeline")}
          className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 transition ${
            activeTab === "timeline"
              ? "bg-indigo-600 text-white"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <History className="h-3.5 w-3.5" />
          Timeline ({checkpoints.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("analytics")}
          className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 transition ${
            activeTab === "analytics"
              ? "bg-indigo-600 text-white"
              : "text-slate-400 hover:text-slate-200"
          }`}
        >
          <BarChart2 className="h-3.5 w-3.5" />
          Metrics
        </button>
      </div>

      {activeTab === "overview" && (
        <>
          {/* Live Operational State Snapshot */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-300">
                <Layers className="h-4 w-4" />
                Operational State
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                v{baseVersion} · {syncStatus}
              </span>
            </div>

            <dl className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <dt className="text-slate-400">Workflow Stage</dt>
                <dd className="font-mono font-semibold text-white">{state.workflowStage}</dd>
              </div>
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <dt className="text-slate-400">Selected Component</dt>
                <dd className="font-mono font-semibold text-indigo-300">
                  {state.selectedWidgetId ?? "none"}
                </dd>
              </div>
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <dt className="text-slate-400">UI Scroll Y</dt>
                <dd className="font-mono text-slate-200">{state.ui.scrollY}px</dd>
              </div>
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <dt className="text-slate-400">Navigation Tab</dt>
                <dd className="font-mono text-slate-200">{state.ui.activeTab}</dd>
              </div>
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <dt className="text-slate-400">Permission Role</dt>
                <dd className="font-mono text-emerald-300">{state.role}</dd>
              </div>
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <dt className="text-slate-400">Unsaved Drafts</dt>
                <dd className="font-mono text-amber-300">{unsavedCount} active</dd>
              </div>
              <div className="flex justify-between rounded-lg bg-slate-950/70 px-3 py-2">
                <dt className="text-slate-400">Partial Publish</dt>
                <dd className="font-mono text-sky-300">
                  Step {state.partialAction.currentStep}/{state.partialAction.totalSteps}
                </dd>
              </div>
            </dl>
            <p className="mt-2.5 font-mono text-[10px] text-slate-500">
              Device ID: {deviceId}
            </p>
          </div>

          {/* Pending Deltas (IndexedDB Outbox) */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-300">
                <Database className="h-4 w-4" />
                Pending Deltas ({outbox.length})
              </div>
              {outbox.length > 0 && isOnline && (
                <button
                  type="button"
                  onClick={onFlushNow}
                  className="flex items-center gap-1 rounded bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-500"
                >
                  <Send className="h-3 w-3" />
                  Flush
                </button>
              )}
            </div>

            {outbox.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-slate-800 p-3 text-center text-xs text-slate-500">
                Outbox empty — all deltas synced to server.
              </p>
            ) : (
              <ul className="custom-scrollbar mt-3 max-h-40 space-y-2 overflow-y-auto pr-1">
                {outbox.map((delta) => (
                  <li
                    key={delta.opId}
                    className="rounded-lg border border-rose-500/30 bg-slate-950/80 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-rose-200">
                        {formatFieldLabel(delta.fieldPath)}
                      </span>
                      <span className="font-mono text-[10px] text-slate-500">
                        base v{delta.baseVersion}
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-[11px] text-slate-400">
                      → {JSON.stringify(delta.newValue)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Live Sync Engine Event Feed */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
              <Activity className="h-4 w-4" />
              Sync Engine Log
            </div>
            <ul className="custom-scrollbar mt-3 max-h-48 space-y-2 overflow-y-auto pr-1 text-xs">
              {logs.length === 0 ? (
                <li className="text-slate-500">Waiting for state changes...</li>
              ) : (
                logs.map((entry) => (
                  <li
                    key={entry.id}
                    className="flex gap-2 rounded-lg bg-slate-950/60 px-2.5 py-1.5"
                  >
                    <span className="shrink-0 font-mono text-[10px] text-slate-500">
                      {entry.time}
                    </span>
                    <span
                      className={
                        entry.kind === "conflict"
                          ? "text-amber-300"
                          : entry.kind === "error"
                          ? "text-red-300"
                          : entry.kind === "offline"
                          ? "text-rose-300"
                          : entry.kind === "sync"
                          ? "text-emerald-300"
                          : entry.kind === "restore"
                          ? "text-sky-300"
                          : "text-slate-300"
                      }
                    >
                      {entry.text}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </div>
        </>
      )}

      {activeTab === "json" && (
        <div className="space-y-4">
          {/* Field Versions Table */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-sky-300">
                Field Versions ({fieldVersionEntries.length})
              </h3>
              <span className="font-mono text-[10px] text-slate-400">
                Server v{baseVersion}
              </span>
            </div>
            {fieldVersionEntries.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-slate-800 p-3 text-center text-xs text-slate-500">
                No field-level mutations synced yet.
              </p>
            ) : (
              <ul className="custom-scrollbar mt-3 max-h-52 space-y-1.5 overflow-y-auto pr-1 text-xs">
                {fieldVersionEntries.map(([path, meta]) => (
                  <li
                    key={path}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-950/75 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-[11px] text-slate-200">
                        {path}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        {meta.deviceLabel} ·{" "}
                        {new Date(meta.timestamp).toLocaleTimeString()}
                      </p>
                    </div>
                    <span className="shrink-0 rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                      v{meta.version}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Live JSON State Inspector */}
          <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                Live JSON State
              </h3>
              <button
                type="button"
                onClick={() => void copyJson()}
                className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-1 text-[11px] text-slate-300 hover:text-white"
              >
                {copiedJson ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
            </div>
            <pre className="custom-scrollbar mt-3 max-h-80 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-[11px] leading-relaxed text-emerald-200">
              {JSON.stringify(state, null, 2)}
            </pre>
          </div>
        </div>
      )}

      {activeTab === "timeline" && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-sky-300">
            <History className="h-4 w-4" />
            Session Recovery Timeline
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Persisted in IndexedDB across refreshes & closures. Restore any checkpoint to
            rewind operational state across devices.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onSaveCheckpoint(checkpointLabel);
              setCheckpointLabel("");
            }}
            className="mt-3 flex gap-2"
          >
            <input
              type="text"
              value={checkpointLabel}
              onChange={(e) => setCheckpointLabel(e.target.value)}
              placeholder="Checkpoint label (optional)..."
              className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              <BookmarkPlus className="h-3.5 w-3.5" />
              Save
            </button>
          </form>

          {checkpoints.length === 0 ? (
            <p className="mt-4 rounded-lg border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
              No checkpoints yet. Change workflow stage, go offline, or click Save above.
            </p>
          ) : (
            <ul className="custom-scrollbar mt-4 max-h-96 space-y-2.5 overflow-y-auto pr-1">
              {checkpoints.map((cp) => (
                <li
                  key={cp.checkpointId}
                  className="rounded-xl border border-slate-800 bg-slate-950/75 p-3 text-xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">{cp.label}</p>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                        {cp.deviceLabel} · v{cp.baseVersion} ·{" "}
                        {new Date(cp.createdAt).toLocaleTimeString()}
                      </p>
                    </div>
                    <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                      {cp.reason}
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400">
                      Stage: <strong className="text-slate-200">{cp.state.workflowStage}</strong>
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={state.role === "viewer"}
                        onClick={() => onRestoreCheckpoint(cp)}
                        className="inline-flex items-center gap-1 rounded-md bg-sky-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-sky-500 disabled:opacity-40"
                      >
                        <RotateCcw className="h-3 w-3" />
                        Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteCheckpoint(cp.checkpointId)}
                        className="rounded-md p-1 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                        aria-label="Delete checkpoint"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {activeTab === "analytics" && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-300">
            <BarChart2 className="h-4 w-4" />
            Measured Recovery Analytics
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Real timings measured via <code className="text-slate-300">performance.now()</code>{" "}
            and persisted in IndexedDB.
          </p>

          <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
              <p className="text-[11px] text-slate-400">Restoration Latency</p>
              <p className="mt-1 font-mono text-base font-bold text-sky-300">
                {analytics.restorationLatencyMs !== null
                  ? `${analytics.restorationLatencyMs} ms`
                  : "—"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
              <p className="text-[11px] text-slate-400">Last Sync Latency</p>
              <p className="mt-1 font-mono text-base font-bold text-emerald-300">
                {analytics.lastSyncLatencyMs !== null
                  ? `${analytics.lastSyncLatencyMs} ms`
                  : "—"}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
              <p className="text-[11px] text-slate-400">Avg Sync Latency</p>
              <p className="mt-1 font-mono text-base font-bold text-white">
                {analytics.avgSyncLatencyMs !== null
                  ? `${analytics.avgSyncLatencyMs} ms`
                  : "—"}
              </p>
              <p className="text-[10px] text-slate-500">{analytics.syncSamples} batch(es)</p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
              <p className="text-[11px] text-slate-400">Pending Deltas</p>
              <p className="mt-1 font-mono text-base font-bold text-rose-300">
                {outbox.length}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
              <p className="text-[11px] text-slate-400">Synced Deltas</p>
              <p className="mt-1 font-mono text-base font-bold text-indigo-300">
                {analytics.totalSyncedDeltas}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
              <p className="text-[11px] text-slate-400">Deduplicated Ops</p>
              <p className="mt-1 font-mono text-base font-bold text-amber-300">
                {analytics.deduplicatedDeltas}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
              <p className="text-[11px] text-slate-400">Resolved Conflicts</p>
              <p className="mt-1 font-mono text-base font-bold text-emerald-300">
                {analytics.resolvedConflicts}
              </p>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3">
              <p className="text-[11px] text-slate-400">Retry Attempts</p>
              <p className="mt-1 font-mono text-base font-bold text-orange-300">
                {analytics.retryAttempts}
              </p>
            </div>
          </div>

          {analytics.lastRestoredAt && (
            <p className="mt-3 font-mono text-[10px] text-slate-500">
              Last restored: {new Date(analytics.lastRestoredAt).toLocaleString()}
            </p>
          )}
        </div>
      )}
    </aside>
  );
}
