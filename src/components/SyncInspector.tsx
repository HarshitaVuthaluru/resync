import { Activity, Database, Layers, Send } from "lucide-react";
import { formatFieldLabel } from "../../shared/statePath.ts";
import type { StateDelta, WorkspaceState } from "../../shared/types.ts";
import type { SyncLogEntry } from "../engine/useStateSync.ts";

interface SyncInspectorProps {
  state: WorkspaceState;
  outbox: StateDelta[];
  logs: SyncLogEntry[];
  baseVersion: number;
  deviceId: string;
  onFlushNow: () => void;
  isOnline: boolean;
}

export function SyncInspector({
  state,
  outbox,
  logs,
  baseVersion,
  deviceId,
  onFlushNow,
  isOnline,
}: SyncInspectorProps) {
  const unsavedCount = Object.values(state.unsavedDrafts).filter(
    (v) => v.trim().length > 0
  ).length;

  return (
    <aside className="space-y-4">
      {/* Live Operational State Snapshot */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-300">
            <Layers className="h-4 w-4" />
            Captured Operational State
          </div>
          <span className="font-mono text-[11px] text-slate-400">v{baseVersion}</span>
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
        <p className="mt-2.5 font-mono text-[10px] text-slate-500">Device ID: {deviceId}</p>
      </div>

      {/* Offline IndexedDB Delta Outbox */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-rose-300">
            <Database className="h-4 w-4" />
            IndexedDB Delta Outbox ({outbox.length})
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
          <ul className="custom-scrollbar mt-3 max-h-44 space-y-2 overflow-y-auto pr-1">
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
          Sync Engine Timeline
        </div>
        <ul className="custom-scrollbar mt-3 max-h-56 space-y-2 overflow-y-auto pr-1 text-xs">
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
    </aside>
  );
}
