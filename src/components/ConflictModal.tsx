import { AlertTriangle, Check } from "lucide-react";
import { formatFieldLabel } from "../../shared/statePath.ts";
import type { FieldConflict } from "../../shared/types.ts";

interface ConflictModalProps {
  conflicts: FieldConflict[];
  onResolve: (conflict: FieldConflict, choice: "local" | "remote") => void;
}

function renderVal(val: unknown): string {
  if (val === null || val === undefined || val === "") return "(empty)";
  if (typeof val === "object") return JSON.stringify(val);
  return String(val);
}

export function ConflictModal({ conflicts, onResolve }: ConflictModalProps) {
  if (conflicts.length === 0) return null;

  const active = conflicts[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl rounded-2xl border border-amber-500/40 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="font-mono text-xs uppercase tracking-wider text-amber-400">
                Field-Level Conflict ({conflicts.length} remaining)
              </p>
              <h2 className="text-lg font-bold text-white">
                {formatFieldLabel(active.fieldPath)}
              </h2>
            </div>
          </div>
        </div>

        <p className="mt-3 text-sm text-slate-300">
          Two devices modified this exact field while offline. Non-conflicting fields already
          merged automatically. Choose which value to keep:
        </p>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col justify-between rounded-xl border border-indigo-500/40 bg-slate-950/70 p-4">
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-indigo-300">
                  Your Edit ({active.localDevice})
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {new Date(active.localTimestamp).toLocaleTimeString()}
                </span>
              </div>
              <p className="mt-2 break-words rounded-lg bg-slate-900 p-2.5 font-mono text-xs text-slate-100">
                {renderVal(active.localValue)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onResolve(active, "local")}
              className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-500"
            >
              <Check className="h-3.5 w-3.5" />
              Keep {active.localDevice}
            </button>
          </div>

          <div className="flex flex-col justify-between rounded-xl border border-emerald-500/40 bg-slate-950/70 p-4">
            <div>
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-emerald-300">
                  Server State ({active.remoteDevice})
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {new Date(active.remoteTimestamp).toLocaleTimeString()}
                </span>
              </div>
              <p className="mt-2 break-words rounded-lg bg-slate-900 p-2.5 font-mono text-xs text-slate-100">
                {renderVal(active.remoteValue)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onResolve(active, "remote")}
              className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition hover:bg-emerald-500"
            >
              <Check className="h-3.5 w-3.5" />
              Use {active.remoteDevice}
            </button>
          </div>
        </div>

        <p className="mt-4 text-xs text-slate-500">
          Prior baseline value: <span className="font-mono text-slate-400">{renderVal(active.baseValue)}</span>
        </p>
      </div>
    </div>
  );
}
