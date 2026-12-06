import { useEffect, useState } from "react";
import { AlertTriangle, ArrowRight, Check, Clock, Edit3, Laptop, Server } from "lucide-react";
import { formatFieldLabel } from "../../shared/statePath.ts";
import type { FieldConflict } from "../../shared/types.ts";

interface ConflictModalProps {
  conflicts: FieldConflict[];
  onResolve: (
    conflict: FieldConflict,
    choice: "local" | "remote" | "custom",
    customValue?: unknown
  ) => void;
}

function renderVal(val: unknown): string {
  if (val === null || val === undefined || val === "") return "(empty)";
  if (typeof val === "object") return JSON.stringify(val, null, 2);
  return String(val);
}

export function ConflictModal({ conflicts, onResolve }: ConflictModalProps) {
  const active = conflicts[0] ?? null;
  const [selectedMode, setSelectedMode] = useState<"local" | "remote" | "custom">("local");
  const [customDraft, setCustomDraft] = useState("");

  const canCustomMerge =
    active !== null &&
    (typeof active.localValue === "string" || typeof active.localValue === "number") &&
    (typeof active.remoteValue === "string" || typeof active.remoteValue === "number");

  useEffect(() => {
    if (!active) return;
    setSelectedMode("local");
    setCustomDraft(
      typeof active.localValue === "string" || typeof active.localValue === "number"
        ? String(active.localValue)
        : JSON.stringify(active.localValue)
    );
  }, [active]);

  if (!active) return null;

  const parsedCustomValue =
    typeof active.localValue === "number" && !Number.isNaN(Number(customDraft))
      ? Number(customDraft)
      : customDraft;

  const previewValue =
    selectedMode === "local"
      ? active.localValue
      : selectedMode === "remote"
      ? active.remoteValue
      : parsedCustomValue;

  const handleConfirm = () => {
    if (selectedMode === "custom") {
      onResolve(active, "custom", parsedCustomValue);
    } else {
      onResolve(active, selectedMode);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-amber-500/40 bg-slate-900 p-5 shadow-2xl sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <p className="font-mono text-xs uppercase tracking-wider text-amber-400">
                Field-Level Conflict ({conflicts.length} pending)
              </p>
              <h2 className="text-lg font-bold text-white">
                {formatFieldLabel(active.fieldPath)}
              </h2>
            </div>
          </div>
          <span className="rounded-lg bg-slate-800 px-2.5 py-1 font-mono text-[11px] text-slate-300">
            fieldPath: {active.fieldPath} · server v{active.serverVersion}
          </span>
        </div>

        <p className="mt-3 text-sm text-slate-300">
          Two devices modified this field concurrently while offline. Non-conflicting fields
          already auto-merged. Inspect the side-by-side differences and resolved-value preview
          below:
        </p>

        {/* Baseline Reference */}
        <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 px-3.5 py-2.5 text-xs">
          <span className="font-mono uppercase tracking-wider text-slate-500">
            Common Baseline Value:
          </span>
          <p className="mt-1 break-words font-mono text-slate-300">
            {renderVal(active.baseValue)}
          </p>
        </div>

        {/* Side-by-Side Comparison */}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setSelectedMode("local")}
            className={`flex flex-col justify-between rounded-xl border p-4 text-left transition ${
              selectedMode === "local"
                ? "border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/50"
                : "border-slate-800 bg-slate-950/70 hover:border-slate-700"
            }`}
          >
            <div className="w-full">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-indigo-300">
                  <Laptop className="h-3.5 w-3.5" />
                  Local ({active.localDevice})
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400">
                  <Clock className="h-3 w-3" />
                  {new Date(active.localTimestamp).toLocaleTimeString()}
                </span>
              </div>
              <pre className="mt-2.5 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-2.5 font-mono text-xs text-indigo-100">
                {renderVal(active.localValue)}
              </pre>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-300">
              {selectedMode === "local" ? "✓ Selected for preview" : "Click to select local"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSelectedMode("remote")}
            className={`flex flex-col justify-between rounded-xl border p-4 text-left transition ${
              selectedMode === "remote"
                ? "border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/50"
                : "border-slate-800 bg-slate-950/70 hover:border-slate-700"
            }`}
          >
            <div className="w-full">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                  <Server className="h-3.5 w-3.5" />
                  Server ({active.remoteDevice})
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-400">
                  <Clock className="h-3 w-3" />
                  {new Date(active.remoteTimestamp).toLocaleTimeString()}
                </span>
              </div>
              <pre className="mt-2.5 max-h-32 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-900 p-2.5 font-mono text-xs text-emerald-100">
                {renderVal(active.remoteValue)}
              </pre>
            </div>
            <span className="mt-3 inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
              {selectedMode === "remote" ? "✓ Selected for preview" : "Click to select server"}
            </span>
          </button>
        </div>

        {/* Optional Custom Merge */}
        {canCustomMerge && (
          <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                <Edit3 className="h-3.5 w-3.5" />
                Custom Merged Value
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedMode("custom");
                  if (typeof active.localValue === "string") {
                    setCustomDraft(`${String(active.localValue)} / ${String(active.remoteValue)}`);
                  }
                }}
                className="text-[11px] font-medium text-sky-400 hover:underline"
              >
                Combine both values
              </button>
            </div>
            <input
              type={typeof active.localValue === "number" ? "number" : "text"}
              value={customDraft}
              onFocus={() => setSelectedMode("custom")}
              onChange={(e) => {
                setSelectedMode("custom");
                setCustomDraft(e.target.value);
              }}
              className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 font-mono text-xs text-white focus:border-sky-500 focus:outline-none"
            />
          </div>
        )}

        {/* Resolved-Value Preview */}
        <div className="mt-4 rounded-xl border border-sky-500/30 bg-sky-950/30 p-3.5">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-sky-300">
            <ArrowRight className="h-3.5 w-3.5" />
            Resolved-Value Preview (Will Commit to v{active.serverVersion + 1})
          </div>
          <pre className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-slate-950/80 p-2.5 font-mono text-xs text-white">
            {renderVal(previewValue)}
          </pre>
        </div>

        {/* Actions */}
        <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => onResolve(active, "remote")}
            className="rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/25"
          >
            Quick: Use {active.remoteDevice}
          </button>
          <button
            type="button"
            onClick={() => onResolve(active, "local")}
            className="rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-2 text-xs font-semibold text-indigo-200 transition hover:bg-indigo-500/25"
          >
            Quick: Keep {active.localDevice}
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-sky-500"
          >
            <Check className="h-3.5 w-3.5" />
            Apply Previewed Resolution
          </button>
        </div>
      </div>
    </div>
  );
}
