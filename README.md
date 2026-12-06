# StateSync Web — Websites That Resume Themselves

Built for **SNH'26 (SpectoV National Hackathon) — Track: Web Development (`SNH-WD-01`)**.

## Problem Statement
Modern web applications lose user context whenever users switch devices, lose connectivity, close tabs, encounter crashes, or return days later. Simply saving finalized records to a database is not enough—the application should reconstruct the **exact operational working state**.

## Solution Overview
**StateSync Web** is a lightweight, custom-built **Operational State Capture + Field-Level Delta Sync** engine wrapped inside a multi-stage **Dashboard & Workflow Studio**. Instead of relying on heavy black-box database replication (such as CouchDB/PouchDB), StateSync Web captures both workspace data and ephemeral UI context into browser **IndexedDB** and synchronizes fine-grained field-path deltas over REST + Server-Sent Events (SSE).

### Reconstructed Operational State Includes:
- **UI Position & Navigation:** Scroll Y position, active navigation tab, search query, focused field.
- **Unsaved Work:** Executive summary & alert policy drafts persisted locally on every keystroke without a manual Save button.
- **Workflow Stage:** Active step (`1. Data & Metrics` → `2. Layout & Widgets` → `3. Rules & Thresholds` → `4. Review & Publish`).
- **Selected Components & Filters:** Selected widget ID and active filter tags.
- **Temporary Calculations:** Live "What-If" financial growth/burn/runway scratchpad values.
- **Permissions:** Active role (`Admin`, `Editor`, `Viewer`) preserved and enforced across devices.
- **Partially Completed Actions:** A 3-substep *Publish Dashboard Snapshot* workflow that can be paused mid-way on one device and resumed at the exact step on another.

## Architecture

```text
[Browser: Laptop A]                                 [Browser: Tablet B]
  ├─ React Workspace UI                               ├─ React Workspace UI
  ├─ IndexedDB (snapshots + delta outbox)             ├─ IndexedDB (snapshots + delta outbox)
  └─ Emergency capture (visibilitychange/pagehide)    └─ Conflict Resolver Modal
          │                                                   ▲
          ▼  POST /api/workspaces/:id/sync (delta batch)      │  SSE /stream
     ┌────────────────────────────────────────────────────────┴───┐
     │        Express Sync Server (server/index.ts & store.ts)    │
     │  • Field-level causal versioning (widgets.<id>.<prop>)     │
     │  • Auto-merges non-conflicting offline edits               │
     │  • Flags concurrent same-field edits for user resolution   │
     │  • Atomic JSON persistence (data/workspaces.json)          │
     └────────────────────────────────────────────────────────────┘
```

## Quick Start

```bash
npm install
npm run dev
```
- Frontend runs at `http://localhost:5173`
- Sync API & SSE server runs at `http://localhost:4000`

### Production Build & Single-Port Run
```bash
npm run build
npm start
```

### Run Tests & Typecheck
```bash
npm run typecheck
npm test
```

## 60-Second Demo Walkthrough (Laptop A → Offline → Tablet B)
1. Open `http://localhost:5173` (defaults to **Laptop A**).
2. Click **Simulate Offline** in the top bar.
3. Change the **Workflow Stage**, select a widget, edit its title/notes, type in **Unsaved Work Drafts**, adjust the **Temporary What-If Calculator**, and advance **Publish Dashboard Snapshot** to **Substep 1/3**.
4. Watch the **IndexedDB Delta Outbox** queue every change locally. Click **Test Crash Reload** to verify the entire operational state (including scroll position and unfinished work) reconstructs immediately from IndexedDB.
5. Click **Go Online & Sync** to flush deltas to the server.
6. Click **Open 2nd Device** (opens **Tablet B** in a new tab) to see the **Cross-Device Operational State Reconstructed** banner:
   > *"You were editing 'Q4 Revenue & Growth Ops Dashboard' on Laptop A, at Stage ..., focused on ..., with unsaved change(s) and an unfinished publish workflow."*
7. To demo **Conflict Resolution**: click **Simulate Offline** on *both* Laptop A and Tablet B, edit the **exact same widget title** on both, then click **Go Online & Sync** on both—the side-by-side Conflict Resolver pops up for only that field while non-conflicting edits auto-merge.

## Third-Party Libraries & AI Tools Disclosure (SNH'26 Rule 07)
- **Frameworks & Libraries:** React 18, TypeScript, Vite, Tailwind CSS v4, Express, `cors`, `lucide-react`, `concurrently`, `tsx`.
- **Browser APIs:** IndexedDB (custom zero-dependency wrapper in `src/engine/indexedDb.ts`), Server-Sent Events (`EventSource`), `sessionStorage`, `visibilitychange` / `pagehide`.
- **AI Tooling Disclosure:** AI coding assistance (Google Antigravity / Gemini) was used during the 1–6 December 2026 Build Phase to help structure, implement, and test the TypeScript application and documentation. All architecture decisions, state paths, conflict resolution logic, and live tests were reviewed and verified.
