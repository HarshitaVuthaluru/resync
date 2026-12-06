import { useMemo, useState } from "react";
import {
  AlertCircle,
  BarChart3,
  Calculator,
  CheckCircle2,
  FileEdit,
  Filter,
  Lock,
  Play,
  Plus,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import { WORKFLOW_STAGES } from "../shared/defaults.ts";
import type { DashboardWidget, WorkflowStage } from "../shared/types.ts";
import { ConflictModal } from "./components/ConflictModal.tsx";
import { SyncInspector } from "./components/SyncInspector.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { useStateSync } from "./engine/useStateSync.ts";

const FILTER_OPTIONS = ["Revenue", "SaaS", "Growth", "Latency", "Enterprise"];
const PUBLISH_SUBSTEPS = [
  "Validate widget metrics & schemas",
  "Verify alert thresholds & temporary projections",
  "Sign & publish snapshot to stakeholders",
];

function getWorkspaceIdFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  return params.get("ws") || "q4-revenue-ops";
}

function WidgetSpark({ widget }: { widget: DashboardWidget }) {
  if (widget.chartType === "kpi") {
    return (
      <div className="mt-3 flex items-baseline gap-2">
        <span className="text-2xl font-bold text-white">{widget.value}</span>
        <span className="text-xs text-slate-400">{widget.metric}</span>
      </div>
    );
  }
  if (widget.chartType === "bar") {
    const bars = [42, 58, 51, 74, Math.min(100, Math.max(20, widget.value * 12))];
    return (
      <div className="mt-3 flex h-12 items-end gap-1.5">
        {bars.map((h, i) => (
          <div
            key={i}
            style={{ height: `${Math.min(100, h)}%` }}
            className={`flex-1 rounded-t ${
              i === bars.length - 1 ? "bg-indigo-400" : "bg-slate-700"
            }`}
          />
        ))}
      </div>
    );
  }
  return (
    <svg viewBox="0 0 120 36" className="mt-3 h-10 w-full overflow-visible">
      <polyline
        fill="none"
        stroke="#818cf8"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={`0,28 24,22 48,25 72,14 96,17 120,${Math.max(4, 32 - (widget.value % 25))}`}
      />
    </svg>
  );
}

export function App() {
  const workspaceId = useMemo(() => getWorkspaceIdFromUrl(), []);
  const [mobileInspectorOpen, setMobileInspectorOpen] = useState(false);

  const {
    deviceId,
    deviceLabel,
    setDeviceLabel,
    state,
    baseVersion,
    fieldVersions,
    outbox,
    conflicts,
    isOnline,
    simulatedOffline,
    swStatus,
    sseStatus,
    toggleSimulatedOffline,
    syncStatus,
    permissionError,
    clearPermissionError,
    resumeSummary,
    dismissResumeSummary,
    logs,
    checkpoints,
    analytics,
    updateField,
    changeRole,
    flushOutbox,
    resolveConflict,
    saveManualCheckpoint,
    restoreCheckpoint,
    removeCheckpoint,
    resetWorkspace,
  } = useStateSync(workspaceId);

  const isReadOnly = state.role === "viewer";

  const selectedWidget =
    state.widgets.find((w) => w.id === state.selectedWidgetId) ?? state.widgets[0] ?? null;

  const filteredWidgets = state.widgets.filter((w) => {
    const q = state.ui.searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      w.title.toLowerCase().includes(q) ||
      w.metric.toLowerCase().includes(q) ||
      w.notes.toLowerCase().includes(q)
    );
  });

  const baseMrr = state.widgets.find((w) => w.id === "w-mrr")?.value ?? 148;
  const projectedArr = Math.round(
    baseMrr * 1000 * 12 * (1 + state.tempCalc.growthRatePct / 100)
  );
  const netCashNeeded = state.tempCalc.monthlyBurn * state.tempCalc.targetRunwayMonths;

  const toggleFilterTag = (tag: string) => {
    if (isReadOnly) return;
    const exists = state.selectedFilterTags.includes(tag);
    const next = exists
      ? state.selectedFilterTags.filter((t) => t !== tag)
      : [...state.selectedFilterTags, tag];
    void updateField("selectedFilterTags", next, true);
  };

  const addNewWidget = () => {
    if (isReadOnly) return;
    const id = `w-${Date.now().toString(36).slice(-4)}`;
    const newWidget: DashboardWidget = {
      id,
      title: "New Custom KPI",
      metric: "Score",
      value: 76,
      chartType: "bar",
      threshold: 60,
      notes: "Draft metric added mid-session.",
    };
    void updateField(`widgets.${id}`, newWidget, true);
    void updateField("selectedWidgetId", id, true);
  };

  const advancePartialPublish = () => {
    if (isReadOnly) return;
    const nextStep = Math.min(
      state.partialAction.totalSteps,
      state.partialAction.currentStep + 1
    );
    const completed = PUBLISH_SUBSTEPS.slice(0, nextStep);
    void updateField("partialAction.active", nextStep < state.partialAction.totalSteps, true);
    void updateField("partialAction.currentStep", nextStep, true);
    void updateField("partialAction.completedSubsteps", completed, true);
  };

  const resetPartialPublish = () => {
    if (isReadOnly) return;
    void updateField("partialAction.active", false, true);
    void updateField("partialAction.currentStep", 0, true);
    void updateField("partialAction.completedSubsteps", [], true);
  };

  const setStage = (stage: WorkflowStage) => {
    void updateField("workflowStage", stage, true);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TopBar
        workspaceId={workspaceId}
        deviceLabel={deviceLabel}
        onChangeDeviceLabel={setDeviceLabel}
        role={state.role}
        onChangeRole={(role) => void changeRole(role)}
        isOnline={isOnline}
        simulatedOffline={simulatedOffline}
        swStatus={swStatus}
        sseStatus={sseStatus}
        onToggleOffline={() => void toggleSimulatedOffline()}
        syncStatus={syncStatus}
        baseVersion={baseVersion}
        outboxCount={outbox.length}
        conflictCount={conflicts.length}
        onResetWorkspace={() => void resetWorkspace()}
        mobileInspectorOpen={mobileInspectorOpen}
        onToggleMobileInspector={() => setMobileInspectorOpen((prev) => !prev)}
      />

      <ConflictModal
        conflicts={conflicts}
        onResolve={(c, choice, customValue) =>
          void resolveConflict(c, choice, customValue)
        }
      />

      <main className="mx-auto max-w-7xl px-3 py-5 sm:px-4 sm:py-6">
        {/* Backend RBAC / Permission Rejection Banner */}
        {permissionError && (
          <div className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-rose-500/40 bg-rose-950/60 px-4 py-3 text-xs text-rose-200">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-400" />
              <span>{permissionError}</span>
            </div>
            <button
              type="button"
              onClick={clearPermissionError}
              className="rounded p-1 text-rose-300 hover:bg-rose-900/50"
              aria-label="Dismiss permission alert"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Cross-Device Reconstruction Banner */}
        {resumeSummary && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-indigo-500/40 bg-indigo-950/50 px-4 py-3.5 shadow-lg sm:px-5 sm:py-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <p className="font-mono text-xs font-semibold uppercase tracking-wider text-indigo-300">
                  Cross-Device Operational State Reconstructed
                </p>
                <p className="mt-1 text-sm text-slate-100">{resumeSummary.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={dismissResumeSummary}
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-white"
              aria-label="Dismiss reconstruction banner"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {/* Read-only permission notice */}
        {isReadOnly && (
          <div className="mb-5 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              <strong>Viewer permission active (enforced on server & UI):</strong> Mutations
              are rejected by the Express API with HTTP 403. Switch to{" "}
              <strong>Editor</strong> or <strong>Admin</strong> in the top bar to edit.
            </span>
          </div>
        )}

        {/* Workflow Stage Stepper */}
        <section className="mb-6 rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <span className="font-mono text-xs uppercase tracking-wider text-slate-400">
              Workflow Stage (Captured & Resumed Across Devices)
            </span>
            <span className="text-xs text-slate-400">
              Active device: <strong className="text-indigo-300">{deviceLabel}</strong>
            </span>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {WORKFLOW_STAGES.map((stage) => {
              const active = state.workflowStage === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => setStage(stage.id)}
                  className={`rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-70 ${
                    active
                      ? "border-indigo-500 bg-indigo-500/15 shadow-sm"
                      : "border-slate-800 bg-slate-950/60 hover:border-slate-700"
                  }`}
                >
                  <p
                    className={`text-xs font-bold ${
                      active ? "text-indigo-300" : "text-slate-300"
                    }`}
                  >
                    {stage.label}
                  </p>
                  <p className="mt-1 text-[11px] leading-snug text-slate-400">
                    {stage.description}
                  </p>
                </button>
              );
            })}
          </div>
        </section>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_390px]">
          {/* Mobile Collapsible Inspector */}
          {mobileInspectorOpen && (
            <div className="lg:hidden">
              <SyncInspector
                state={state}
                outbox={outbox}
                logs={logs}
                fieldVersions={fieldVersions}
                checkpoints={checkpoints}
                analytics={analytics}
                baseVersion={baseVersion}
                deviceId={deviceId}
                syncStatus={syncStatus}
                onFlushNow={() => void flushOutbox()}
                onSaveCheckpoint={(label) => void saveManualCheckpoint(label)}
                onRestoreCheckpoint={(cp) => void restoreCheckpoint(cp.state, cp.label)}
                onDeleteCheckpoint={(id) => void removeCheckpoint(id)}
                isOnline={isOnline}
              />
            </div>
          )}

          {/* Left Workspace Area */}
          <div className="space-y-6">
            {/* Dashboard Metadata & Navigation Filters */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="min-w-[220px] flex-1">
                  <label className="block font-mono text-[11px] uppercase tracking-wider text-slate-400">
                    Dashboard Title (Live Operational State)
                  </label>
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={state.title}
                    onFocus={() => {
                      if (!isReadOnly) void updateField("ui.focusedField", "title", true);
                    }}
                    onChange={(e) => void updateField("title", e.target.value)}
                    className="mt-1.5 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-sm font-semibold text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60 sm:text-base"
                  />
                </div>

                {/* Navigation Tabs */}
                <div className="flex items-center rounded-xl border border-slate-800 bg-slate-950 p-1 text-xs">
                  {["canvas", "drafts", "calculator"].map((tab) => (
                    <button
                      key={tab}
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => void updateField("ui.activeTab", tab, true)}
                      className={`rounded-lg px-3 py-1.5 font-medium capitalize transition disabled:opacity-60 ${
                        state.ui.activeTab === tab
                          ? "bg-indigo-600 text-white"
                          : "text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {tab}
                    </button>
                  ))}
                </div>
              </div>

              {/* Search & Filter Tags */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <div className="relative min-w-[200px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={state.ui.searchQuery}
                    placeholder="Filter widgets (search query syncs too)..."
                    onChange={(e) => void updateField("ui.searchQuery", e.target.value)}
                    className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-200 placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <Filter className="mr-1 h-3.5 w-3.5 text-slate-500" />
                  {FILTER_OPTIONS.map((tag) => {
                    const active = state.selectedFilterTags.includes(tag);
                    return (
                      <button
                        key={tag}
                        type="button"
                        disabled={isReadOnly}
                        onClick={() => toggleFilterTag(tag)}
                        className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:opacity-60 ${
                          active
                            ? "border-indigo-500 bg-indigo-500/20 text-indigo-200"
                            : "border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700"
                        }`}
                      >
                        {tag}
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Widgets Canvas + Selected Component Editor */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-indigo-400" />
                  <h2 className="text-sm font-bold text-white">
                    Dashboard Widgets ({filteredWidgets.length})
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={isReadOnly}
                  onClick={addNewWidget}
                  className="flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/15 px-3 py-1.5 text-xs font-semibold text-indigo-300 transition hover:bg-indigo-500/25 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Widget
                </button>
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {filteredWidgets.map((widget) => {
                  const selected = widget.id === state.selectedWidgetId;
                  return (
                    <button
                      key={widget.id}
                      type="button"
                      disabled={isReadOnly}
                      onClick={() => void updateField("selectedWidgetId", widget.id, true)}
                      className={`rounded-xl border p-4 text-left transition disabled:cursor-default ${
                        selected
                          ? "border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/40"
                          : "border-slate-800 bg-slate-950/70 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-white">{widget.title}</p>
                          <p className="text-[11px] text-slate-400">
                            {widget.metric} · Alert @ {widget.threshold}
                          </p>
                        </div>
                        <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-slate-300">
                          {widget.chartType}
                        </span>
                      </div>
                      <WidgetSpark widget={widget} />
                      <p className="mt-2 truncate text-[11px] text-slate-400">{widget.notes}</p>
                    </button>
                  );
                })}
              </div>

              {selectedWidget && (
                <div className="mt-5 rounded-xl border border-slate-800 bg-slate-950/80 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-mono text-xs uppercase tracking-wider text-indigo-300">
                      Editing Selected Component: {selectedWidget.id}
                    </p>
                    <span className="text-[11px] text-slate-500">
                      Auto-captured on every keystroke
                    </span>
                  </div>
                  <div className="mt-3 grid gap-3 sm:grid-cols-3">
                    <div>
                      <label className="text-[11px] text-slate-400">Widget Title</label>
                      <input
                        type="text"
                        disabled={isReadOnly}
                        value={selectedWidget.title}
                        onChange={(e) =>
                          void updateField(
                            `widgets.${selectedWidget.id}.title`,
                            e.target.value
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400">Current Value</label>
                      <input
                        type="number"
                        step="0.1"
                        disabled={isReadOnly}
                        value={selectedWidget.value}
                        onChange={(e) =>
                          void updateField(
                            `widgets.${selectedWidget.id}.value`,
                            Number(e.target.value) || 0
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400">Chart Style</label>
                      <select
                        disabled={isReadOnly}
                        value={selectedWidget.chartType}
                        onChange={(e) =>
                          void updateField(
                            `widgets.${selectedWidget.id}.chartType`,
                            e.target.value,
                            true
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                      >
                        <option value="line">Line Trend</option>
                        <option value="bar">Bar Distribution</option>
                        <option value="kpi">KPI Stat</option>
                      </select>
                    </div>
                  </div>
                  <div className="mt-3">
                    <label className="text-[11px] text-slate-400">Widget Notes</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={selectedWidget.notes}
                      onChange={(e) =>
                        void updateField(
                          `widgets.${selectedWidget.id}.notes`,
                          e.target.value
                        )
                      }
                      className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-900 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>
              )}
            </section>

            {/* Temporary Calculations & Unsaved Work Drafts */}
            <section className="grid gap-5 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <Calculator className="h-4 w-4 text-emerald-400" />
                  Temporary What-If Calculations
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Transient scratchpad values — survive crashes & offline switches without a
                  manual Save button.
                </p>

                <div className="mt-4 space-y-3 text-xs">
                  <div>
                    <div className="flex justify-between">
                      <span className="text-slate-300">Projected Growth (%)</span>
                      <span className="font-mono text-emerald-300">
                        {state.tempCalc.growthRatePct}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-10}
                      max={60}
                      disabled={isReadOnly}
                      value={state.tempCalc.growthRatePct}
                      onChange={(e) =>
                        void updateField("tempCalc.growthRatePct", Number(e.target.value))
                      }
                      className="mt-1 w-full accent-indigo-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-slate-400">Monthly Burn ($)</label>
                      <input
                        type="number"
                        disabled={isReadOnly}
                        value={state.tempCalc.monthlyBurn}
                        onChange={(e) =>
                          void updateField(
                            "tempCalc.monthlyBurn",
                            Number(e.target.value) || 0
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-slate-400">Runway Target (mo)</label>
                      <input
                        type="number"
                        disabled={isReadOnly}
                        value={state.tempCalc.targetRunwayMonths}
                        onChange={(e) =>
                          void updateField(
                            "tempCalc.targetRunwayMonths",
                            Number(e.target.value) || 0
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-white focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-300">Projected ARR</span>
                      <span className="font-mono text-sm font-bold text-emerald-300">
                        ${projectedArr.toLocaleString()}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center justify-between">
                      <span className="text-slate-400">Runway Capital Buffer</span>
                      <span className="font-mono text-xs text-slate-200">
                        ${netCashNeeded.toLocaleString()}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-white">
                  <FileEdit className="h-4 w-4 text-amber-400" />
                  Unsaved Work Drafts
                </div>
                <p className="mt-1 text-xs text-slate-400">
                  Type notes below, go offline or close tab, and resume the exact unfinished
                  text on another device.
                </p>
                <div className="mt-4 space-y-3">
                  <div>
                    <label className="text-[11px] text-slate-400">
                      Executive Summary (Unsaved Draft)
                    </label>
                    <textarea
                      rows={3}
                      disabled={isReadOnly}
                      value={state.unsavedDrafts.executiveSummary}
                      placeholder="Write half a sentence here, then reload or open Tablet B..."
                      onChange={(e) =>
                        void updateField("unsavedDrafts.executiveSummary", e.target.value)
                      }
                      className="mt-1 w-full rounded-xl border border-slate-800 bg-slate-950 p-2.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400">
                      Alert Policy Note (Unsaved Draft)
                    </label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      value={state.unsavedDrafts.alertPolicyNote}
                      placeholder="e.g., Escalate churn > 3.2% to VP Ops..."
                      onChange={(e) =>
                        void updateField("unsavedDrafts.alertPolicyNote", e.target.value)
                      }
                      className="mt-1 w-full rounded-xl border border-slate-800 bg-slate-950 px-3 py-2 text-xs text-slate-100 placeholder:text-slate-600 focus:border-indigo-500 focus:outline-none disabled:opacity-60"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Partially Completed Action */}
            <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <TrendingUp className="h-4 w-4 text-sky-400" />
                    Partially Completed Action: {state.partialAction.actionName}
                  </div>
                  <p className="mt-1 text-xs text-slate-400">
                    Start this 3-step action on Laptop A, pause at Step 1 or 2, and finish it
                    seamlessly on Tablet B.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  {state.partialAction.currentStep > 0 && (
                    <button
                      type="button"
                      disabled={isReadOnly}
                      onClick={resetPartialPublish}
                      className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                    >
                      Reset Action
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={
                      isReadOnly ||
                      state.partialAction.currentStep >= state.partialAction.totalSteps
                    }
                    onClick={advancePartialPublish}
                    className="flex items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-500 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {state.partialAction.currentStep === 0
                      ? "Start Publish (Step 1)"
                      : state.partialAction.currentStep >= state.partialAction.totalSteps
                      ? "Published!"
                      : `Complete Step ${state.partialAction.currentStep + 1} of ${state.partialAction.totalSteps}`}
                  </button>
                </div>
              </div>

              <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
                {PUBLISH_SUBSTEPS.map((label, idx) => {
                  const done = idx < state.partialAction.currentStep;
                  const current = idx === state.partialAction.currentStep;
                  return (
                    <div
                      key={label}
                      className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
                        done
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                          : current
                          ? "border-sky-500/40 bg-sky-500/10 text-sky-200"
                          : "border-slate-800 bg-slate-950/60 text-slate-500"
                      }`}
                    >
                      <CheckCircle2
                        className={`mt-0.5 h-4 w-4 shrink-0 ${
                          done ? "text-emerald-400" : "text-slate-600"
                        }`}
                      />
                      <span>
                        <strong className="block">Substep {idx + 1}</strong>
                        {label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* Desktop Right Live Inspector */}
          <div className="hidden lg:block">
            <SyncInspector
              state={state}
              outbox={outbox}
              logs={logs}
              fieldVersions={fieldVersions}
              checkpoints={checkpoints}
              analytics={analytics}
              baseVersion={baseVersion}
              deviceId={deviceId}
              syncStatus={syncStatus}
              onFlushNow={() => void flushOutbox()}
              onSaveCheckpoint={(label) => void saveManualCheckpoint(label)}
              onRestoreCheckpoint={(cp) => void restoreCheckpoint(cp.state, cp.label)}
              onDeleteCheckpoint={(id) => void removeCheckpoint(id)}
              isOnline={isOnline}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
export default App;
