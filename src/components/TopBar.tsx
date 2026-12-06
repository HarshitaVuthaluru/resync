import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  HardDriveDownload,
  Laptop,
  PanelRight,
  Radio,
  RefreshCw,
  RotateCcw,
  Shield,
  Tablet,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import type { UserRole } from "../../shared/types.ts";
import type { ServiceWorkerStatus } from "../engine/useOfflineStatus.ts";
import type { SseStatus, SyncStatus } from "../engine/useStateSync.ts";

interface TopBarProps {
  workspaceId: string;
  deviceLabel: string;
  onChangeDeviceLabel: (label: string) => void;
  role: UserRole;
  onChangeRole: (role: UserRole) => void;
  isOnline: boolean;
  simulatedOffline: boolean;
  swStatus: ServiceWorkerStatus;
  sseStatus: SseStatus;
  onToggleOffline: () => void;
  syncStatus: SyncStatus;
  baseVersion: number;
  outboxCount: number;
  conflictCount: number;
  onResetWorkspace: () => void;
  mobileInspectorOpen: boolean;
  onToggleMobileInspector: () => void;
}

export function TopBar({
  workspaceId,
  deviceLabel,
  onChangeDeviceLabel,
  role,
  onChangeRole,
  isOnline,
  simulatedOffline,
  swStatus,
  sseStatus,
  onToggleOffline,
  syncStatus,
  baseVersion,
  outboxCount,
  conflictCount,
  onResetWorkspace,
  mobileInspectorOpen,
  onToggleMobileInspector,
}: TopBarProps) {
  const openSecondDeviceTab = () => {
    const url = new URL(window.location.href);
    url.searchParams.set("ws", workspaceId);
    url.searchParams.set("device", deviceLabel === "Laptop A" ? "tablet" : "laptop");
    window.open(url.toString(), "_blank", "noopener");
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-3 py-3 sm:px-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-400 ring-1 ring-indigo-500/40">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-1.5">
                <h1 className="text-sm font-bold tracking-tight text-white sm:text-base">
                  ReSync · StateSync Web
                </h1>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
                  ws:{workspaceId}
                </span>
                {swStatus === "ready" && (
                  <span
                    className="hidden items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300 sm:inline-flex"
                    title="Service Worker active: app shell loads even when completely offline"
                  >
                    <HardDriveDownload className="h-3 w-3" />
                    PWA Offline Ready
                  </span>
                )}
                <span
                  className={`hidden items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] sm:inline-flex ${
                    sseStatus === "connected"
                      ? "bg-sky-500/15 text-sky-300"
                      : sseStatus === "reconnecting"
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-slate-800 text-slate-400"
                  }`}
                >
                  <Radio className="h-3 w-3" />
                  SSE: {sseStatus}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 sm:text-xs">
                Operational state capture · Delta sync · Cross-device recovery
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleMobileInspector}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold lg:hidden ${
              mobileInspectorOpen
                ? "border-indigo-500 bg-indigo-600 text-white"
                : "border-slate-700 bg-slate-900 text-slate-200"
            }`}
          >
            <PanelRight className="h-3.5 w-3.5" />
            Inspector
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Device Identity Switcher */}
          <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onChangeDeviceLabel("Laptop A")}
              className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                deviceLabel === "Laptop A"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Laptop className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Laptop A</span>
              <span className="sm:hidden">A</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeDeviceLabel("Tablet B")}
              className={`flex items-center gap-1 rounded-md px-2 py-1 font-medium transition ${
                deviceLabel === "Tablet B"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Tablet className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Tablet B</span>
              <span className="sm:hidden">B</span>
            </button>
          </div>

          {/* Permission Role Switcher */}
          <label className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs text-slate-300">
            <Shield className="h-3.5 w-3.5 text-emerald-400" />
            <select
              aria-label="Permission role"
              value={role}
              onChange={(e) => onChangeRole(e.target.value as UserRole)}
              className="bg-transparent font-medium text-slate-200 focus:outline-none"
            >
              <option value="admin" className="bg-slate-900">
                Admin
              </option>
              <option value="editor" className="bg-slate-900">
                Editor
              </option>
              <option value="viewer" className="bg-slate-900">
                Viewer (Read-only)
              </option>
            </select>
          </label>

          {/* Status Pill */}
          <div
            className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${
              conflictCount > 0 || syncStatus === "conflict"
                ? "bg-amber-500/15 text-amber-300 ring-amber-500/40"
                : !isOnline
                ? "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                : syncStatus === "syncing"
                ? "bg-sky-500/15 text-sky-300 ring-sky-500/40"
                : syncStatus === "error"
                ? "bg-orange-500/15 text-orange-300 ring-orange-500/40"
                : "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
            }`}
          >
            {conflictCount > 0 ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" />
                {conflictCount} Conflict(s)
              </>
            ) : !isOnline ? (
              <>
                <WifiOff className="h-3.5 w-3.5" />
                Offline · {outboxCount} queued
              </>
            ) : syncStatus === "syncing" ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                Syncing...
              </>
            ) : syncStatus === "error" ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" />
                Retry pending
              </>
            ) : (
              <>
                <CheckCircle2 className="h-3.5 w-3.5" />
                Synced v{baseVersion}
              </>
            )}
          </div>

          {/* Offline Simulator */}
          <button
            type="button"
            onClick={onToggleOffline}
            className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
              simulatedOffline
                ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border-rose-500/40 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
            }`}
          >
            {simulatedOffline ? (
              <>
                <Wifi className="h-3.5 w-3.5" />
                Go Online & Sync
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5" />
                Simulate Offline
              </>
            )}
          </button>

          {/* Open 2nd Device Tab */}
          <button
            type="button"
            onClick={openSecondDeviceTab}
            className="flex items-center gap-1 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-semibold text-indigo-300 transition hover:bg-indigo-500/20"
            title="Open Tablet B in another tab to test live cross-device sync & conflict resolution"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">2nd Device</span>
          </button>

          {/* Simulate Crash / Reload */}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
            title="Reload browser tab to test IndexedDB + Service Worker recovery"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Crash Reload</span>
          </button>

          {/* Reset Demo */}
          <button
            type="button"
            onClick={onResetWorkspace}
            className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1.5 text-xs text-slate-400 transition hover:text-white"
            title="Reset workspace to clean initial state"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
}
