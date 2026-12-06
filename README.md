# ReSync — StateSync Web (`SNH-WD-01`)

Built for **SNH'26 (SpectoV National Hackathon) — Track: Web Development (`SNH-WD-01`: Websites That Resume Themselves)**.

## Problem Statement
Modern web applications lose working context whenever users switch devices, lose connectivity, close tabs, encounter crashes, or return days later. Saving finalized records is not enough—the platform must reconstruct the **exact operational working state**.

## Architecture

**ReSync (StateSync Web)** combines a React + TypeScript operational workspace with a custom **IndexedDB + Field-Level Delta Sync + SSE** engine and an **Express** synchronization server.

```text
[Browser: Laptop A (PWA + Service Worker)]         [Browser: Tablet B (PWA + Service Worker)]
  ├─ public/sw.js (Offline App Shell Cache)          ├─ public/sw.js (Offline App Shell Cache)
  ├─ React Workspace + Refactored Hooks:             ├─ ConflictModal (Diff + Preview + Custom Merge)
  │   ├─ useOfflineStatus (SW + online/offline)      └─ SyncInspector (State / JSON / Timeline / Metrics)
  │   ├─ useCheckpoints (IndexedDB timeline)                         ▲
  │   ├─ useRecoveryAnalytics (performance.now())                    │ SSE /api/workspaces/:id/stream
  │   └─ useStateSync (orchestrator + backoff retry)                 │ (auto-reconnects & flushes)
  └─ IndexedDB v2 (snapshots, outbox, conflicts, checkpoints, analytics)
          │
          ▼  POST /api/workspaces/:id/sync (deduplicated delta batch + actorRole)
     ┌─────────────────────────────────────────────────────────────────────────┐
     │        Express Sync Server (server/index.ts & server/store.ts)          │
     │  • Backend RBAC: enforces Viewer read-only (HTTP 403) & blocks role     │
     │    escalation via /sync                                                 │
     │  • Idempotent delta deduplication via bounded appliedOpIds              │
     │  • Field-level causal versioning (e.g. widgets.<id>.<prop>)             │
     │  • Auto-merges non-conflicting edits & ephemeral ui.* updates           │
     │  • Atomic JSON persistence (data/workspaces.json)                       │
     └─────────────────────────────────────────────────────────────────────────┘
```

### Key Implemented Modules
- **Offline App Shell & PWA** ([public/sw.js](public/sw.js), [public/manifest.webmanifest](public/manifest.webmanifest), [public/icon.svg](public/icon.svg)): Network-first HTML navigation with cached `/index.html` fallback and cache-first/revalidating static assets so the app boots even when completely offline (excluding `/api/*` endpoints).
- **Client Persistence & Sync Modules**:
  - [src/engine/indexedDb.ts](src/engine/indexedDb.ts): IndexedDB v2 stores (`snapshots`, `outbox`, `conflicts`, `checkpoints`, `analytics`) with `localStorage` fallback.
  - [src/engine/syncClient.ts](src/engine/syncClient.ts): Outbox `opId` deduplication, remote/local snapshot reconciliation (`reconcileServerWithLocal`), exponential backoff (`computeRetryDelayMs`, `1s` → `30s`), and typed HTTP error handling.
  - [src/engine/useOfflineStatus.ts](src/engine/useOfflineStatus.ts), [src/engine/useCheckpoints.ts](src/engine/useCheckpoints.ts), [src/engine/useRecoveryAnalytics.ts](src/engine/useRecoveryAnalytics.ts), [src/engine/useStateSync.ts](src/engine/useStateSync.ts): Modular React hooks managing Service Worker registration, persisted restorable checkpoints, real measured restoration/sync latencies (`performance.now()`), and SSE reconnect reconciliation.
- **Backend Sync & RBAC** ([server/store.ts](server/store.ts), [server/index.ts](server/index.ts)):
  - Enforces `viewer` read-only permissions on `/sync` and `/reset` (returning HTTP `403` even if client requests spoof headers) and blocks non-admin privilege escalation on `fieldPath === "role"` via `/sync`.
  - Deduplicates retried `opId`s via `appliedOpIds` (up to 500 per workspace) and detects true concurrent same-field conflicts.
- **Inspector, Timeline & Conflict UI**:
  - [src/components/SyncInspector.tsx](src/components/SyncInspector.tsx): 4-tab inspector (**State**, **JSON/Ver**, **Timeline** with restorable checkpoints, and **Metrics** showing real measured restoration/sync latencies, pending/synced/deduplicated deltas, resolved conflicts, and retry attempts).
  - [src/components/ConflictModal.tsx](src/components/ConflictModal.tsx): Baseline comparison, side-by-side local vs. server values with device labels and timestamps, custom merge editor, and live resolved-value preview.

## Setup & Run Instructions

### Prerequisites
- Node.js `18+` (verified on `v22.16.0`) and `npm`

### Development Mode (Frontend + Backend)
```bash
npm install
npm run dev
```
- Vite client: `http://localhost:5173` (proxies `/api/*` to port `4000`)
- Express sync server: `http://localhost:4000`

### Production Build & Single-Port Server
```bash
npm run build
npm start
```
Serves the built PWA (`dist/`) and `/api/*` endpoints together on `http://localhost:4000` (configurable via `PORT`).

### Typecheck & Tests
```bash
npm run typecheck
npm test
```

## Known Limitations
1. **Single-node JSON persistence:** Workspaces persist atomically to `data/workspaces.json` on local disk; multi-instance horizontal scaling would require swapping `WorkspaceStore` to Redis or PostgreSQL.
2. **Demo role-switching endpoint:** `POST /api/workspaces/:id/role` intentionally acts as an unauthenticated role-switcher for demonstrating RBAC enforcement in `/sync` and `/reset`; production deployments should bind roles to verified JWT/session identities.
3. **Browser-environment scope:** IndexedDB persistence, Service Worker offline app-shell caching, and `EventSource` SSE streams run in browser APIs and are verified via manual browser inspection rather than a headless Chromium test runner in `npm test`.
4. **Bounded op-ID history:** Server deduplication retains the most recent `500` `opId`s per workspace (`MAX_APPLIED_OP_IDS = 500`).

## Testing Results

Executed after final implementation changes (`npm run typecheck`, `npm test`, `npm run build`):

- **`npm run typecheck` (`tsc --noEmit`):** Passed with exit code `0`.
- **`npm test` (`tsx --test tests/syncEngine.test.ts`):** `8/8` tests passed (`0` failed, `0` skipped):
  1. `state recovery: reconciles remote state with local scroll, focus, and queued outbox deltas` — **ok**
  2. `duplicate deltas: client deduplicates outbox and server applies opIds idempotently` — **ok**
  3. `concurrent updates: auto-merges non-conflicting offline edits from two devices` — **ok**
  4. `concurrent updates: auto-resolves ephemeral UI scroll updates without raising conflicts` — **ok**
  5. `conflict resolution: detects same-field conflict and converges with custom merge value` — **ok**
  6. `backend RBAC enforcement: viewer cannot sync mutations or reset, editor cannot escalate role` — **ok**
  7. `Express API integration: synchronization after reconnection and backend 403 enforcement` — **ok**
  8. `retry backoff schedule increases exponentially and caps at 30s` — **ok**
- **`npm run build` (`vite build`):** Passed (`dist/index.html`, `dist/assets/index-ciCasUzA.css`, `dist/assets/index-TXjwfIPb.js` built in `2.93s`).

## Third-Party Libraries & AI Tools Disclosure (SNH'26 Rule 07)
- **Frameworks & Libraries:** React 18, TypeScript, Vite, Tailwind CSS v4, Express, `cors`, `lucide-react`, `concurrently`, `tsx`.
- **Browser APIs:** Service Worker (`public/sw.js`), Web App Manifest, IndexedDB, Server-Sent Events (`EventSource`), `performance.now()`, `sessionStorage`, `beforeunload` / `pagehide` / `visibilitychange`.
- **AI Tooling Disclosure:** AI coding assistance (Google Antigravity / Gemini) was used during the 1–6 December 2026 Build Phase to structure, review, refactor, and test the TypeScript codebase and documentation.
