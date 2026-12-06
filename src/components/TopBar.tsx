import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Laptop,
  RefreshCw,
  RotateCcw,
  Shield,
  Tablet,
  Wifi,
  WifiOff,
  Zap,
} from "lucide-react";
import type { UserRole } from "../../shared/types.ts";
import type { SyncStatus } from "../engine/useStateSync.ts";

interface TopBarProps {
  workspaceId: string;
  deviceLabel: string;
  onChangeDeviceLabel: (label: string) => void;
  role: UserRole;
  onChangeRole: (role: UserRole) => void;
  isOnline: boolean;
  simulatedOffline: boolean;
  onToggleOffline: () => void;
  syncStatus: SyncStatus;
  baseVersion: number;
  outboxCount: number;
  conflictCount: number;
  onResetWorkspace: () => void;
}

export function TopBar({
  workspaceId,
  deviceLabel,
  onChangeDeviceLabel,
  role,
  onChangeRole,
  isOnline,
  simulatedOffline,
  onToggleOffline,
  syncStatus,
  baseVersion,
  outboxCount,
  conflictCount,
  onResetWorkspace,
}: TopBarProps) {
  const openSecondDeviceTab = () => {
    const url = new URL(window.location.href);
    url.searchParams.set("ws", workspaceId);
    url.searchParams.set("device", deviceLabel === "Laptop A" ? "tablet" : "laptop");
    window.open(url.toString(), "_blank", "noopener");
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-500/20 text-indigo-400 ring-1 ring-indigo-500/40">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-bold tracking-tight text-white">StateSync Web</h1>
              <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[11px] text-slate-300">
                ws:{workspaceId}
              </span>
            </div>
            <p className="text-xs text-slate-400">
              Operational state capture · Delta sync · Cross-device recovery
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Device Identity Switcher */}
          <div className="flex items-center rounded-lg border border-slate-800 bg-slate-900 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => onChangeDeviceLabel("Laptop A")}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                deviceLabel === "Laptop A"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Laptop className="h-3.5 w-3.5" />
              Laptop A
            </button>
            <button
              type="button"
              onClick={() => onChangeDeviceLabel("Tablet B")}
              className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition ${
                deviceLabel === "Tablet B"
                  ? "bg-indigo-600 text-white"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Tablet className="h-3.5 w-3.5" />
              Tablet B
            </button>
          </div>

          {/* Permission Role Switcher */}
          <label className="flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-300">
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
            className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ${
              conflictCount > 0 || syncStatus === "conflict"
                ? "bg-amber-500/15 text-amber-300 ring-amber-500/40"
                : !isOnline
                ? "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                : syncStatus === "syncing"
                ? "bg-sky-500/15 text-sky-300 ring-sky-500/40"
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
            className="flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-2.5 py-1.5 text-xs font-semibold text-indigo-300 transition hover:bg-indigo-500/20"
            title="Open Tablet B in another tab to watch live cross-device sync & conflict resolution"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            Open 2nd Device
          </button>

          {/* Simulate Crash / Reload */}
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition hover:bg-slate-800"
            title="Reload browser tab to test IndexedDB operational crash recovery"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Test Crash Reload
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
