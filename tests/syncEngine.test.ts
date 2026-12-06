import assert from "node:assert/strict";
import http from "node:http";
import { Duplex } from "node:stream";
import test from "node:test";
import { createApp } from "../server/index.ts";
import { PermissionError, WorkspaceStore } from "../server/store.ts";
import { createInitialWorkspaceState } from "../shared/defaults.ts";
import { getByFieldPath } from "../shared/statePath.ts";
import type { StateDelta, SyncBatchResponse } from "../shared/types.ts";
import { buildResumeSummary, resolveConflictChoice } from "../src/engine/conflictResolver.ts";
import {
  computeRetryDelayMs,
  deduplicateOutbox,
  reconcileServerWithLocal,
} from "../src/engine/syncClient.ts";

test("state recovery: reconciles remote state with local scroll, focus, and queued outbox deltas", () => {
  const store = new WorkspaceStore(false);
  const remote = store.getOrCreateWorkspace("ws-recover");

  const localState = createInitialWorkspaceState("ws-recover");
  localState.ui.scrollY = 640;
  localState.ui.focusedField = "title";

  const pendingOutbox: StateDelta[] = [
    {
      opId: "op-offline-1",
      workspaceId: "ws-recover",
      deviceId: "dev-laptop",
      deviceLabel: "Laptop A",
      fieldPath: "unsavedDrafts.executiveSummary",
      oldValue: "",
      newValue: "Recovered offline draft",
      baseVersion: 1,
      timestamp: remote.lastUpdatedAt + 200,
    },
    {
      opId: "op-offline-2",
      workspaceId: "ws-recover",
      deviceId: "dev-laptop",
      deviceLabel: "Laptop A",
      fieldPath: "partialAction.currentStep",
      oldValue: 0,
      newValue: 2,
      baseVersion: 1,
      timestamp: remote.lastUpdatedAt + 250,
    },
  ];

  const recovered = reconcileServerWithLocal(remote, pendingOutbox, {
    workspaceId: "ws-recover",
    baseVersion: 1,
    state: localState,
    savedAt: remote.lastUpdatedAt + 500,
    lastDeviceLabel: "Laptop A",
  });

  assert.equal(recovered.ui.scrollY, 640);
  assert.equal(recovered.ui.focusedField, "title");
  assert.equal(recovered.unsavedDrafts.executiveSummary, "Recovered offline draft");
  assert.equal(recovered.partialAction.currentStep, 2);

  const summary = buildResumeSummary(
    { ...remote, state: recovered, lastDeviceLabel: "Laptop A" },
    pendingOutbox
  );
  assert.match(summary.message, /Laptop A/);
  assert.match(summary.message, /unfinished publish workflow \(Step 2\/3\)/);
});

test("duplicate deltas: client deduplicates outbox and server applies opIds idempotently", () => {
  const store = new WorkspaceStore(false);
  const initial = store.getOrCreateWorkspace("ws-dedup");

  const deltaA: StateDelta = {
    opId: "op-dup-1",
    workspaceId: "ws-dedup",
    deviceId: "dev-laptop",
    deviceLabel: "Laptop A",
    fieldPath: "title",
    oldValue: initial.state.title,
    newValue: "Resilient Ops Dashboard",
    baseVersion: 1,
    timestamp: 2000,
  };
  const deltaB: StateDelta = {
    opId: "op-dup-2",
    workspaceId: "ws-dedup",
    deviceId: "dev-laptop",
    deviceLabel: "Laptop A",
    fieldPath: "workflowStage",
    oldValue: "layout",
    newValue: "rules",
    baseVersion: 1,
    timestamp: 1500,
  };

  // Client deduplication keeps chronological order and drops duplicate opId
  const clientUnique = deduplicateOutbox([deltaA, deltaB, { ...deltaA }]);
  assert.equal(clientUnique.length, 2);
  assert.equal(clientUnique[0].opId, "op-dup-2");
  assert.equal(clientUnique[1].opId, "op-dup-1");

  const firstRes = store.applyDeltaBatch({
    workspaceId: "ws-dedup",
    deviceId: "dev-laptop",
    deviceLabel: "Laptop A",
    deltas: clientUnique,
  });
  assert.equal(firstRes.acceptedOpIds.length, 2);
  assert.equal(firstRes.deduplicatedOpIds.length, 0);
  assert.equal(firstRes.record.version, 3);

  // Re-sending the exact same batch (simulating network retry after dropped ACK)
  const retryRes = store.applyDeltaBatch({
    workspaceId: "ws-dedup",
    deviceId: "dev-laptop",
    deviceLabel: "Laptop A",
    deltas: clientUnique,
  });
  assert.equal(retryRes.acceptedOpIds.length, 2);
  assert.equal(retryRes.deduplicatedOpIds.length, 2);
  assert.equal(retryRes.conflicts.length, 0);
  assert.equal(retryRes.record.version, 3);
});

test("concurrent updates: auto-merges non-conflicting offline edits from two devices", () => {
  const store = new WorkspaceStore(false);
  const initial = store.getOrCreateWorkspace("ws-merge");
  assert.equal(initial.version, 1);

  const laptopRes = store.applyDeltaBatch({
    workspaceId: "ws-merge",
    deviceId: "dev-laptop",
    deviceLabel: "Laptop A",
    deltas: [
      {
        opId: "op-1",
        workspaceId: "ws-merge",
        deviceId: "dev-laptop",
        deviceLabel: "Laptop A",
        fieldPath: "title",
        oldValue: initial.state.title,
        newValue: "Executive Q4 Board Deck",
        baseVersion: 1,
        timestamp: 1000,
      },
    ],
  });
  assert.equal(laptopRes.conflicts.length, 0);

  const tabletRes = store.applyDeltaBatch({
    workspaceId: "ws-merge",
    deviceId: "dev-tablet",
    deviceLabel: "Tablet B",
    deltas: [
      {
        opId: "op-2",
        workspaceId: "ws-merge",
        deviceId: "dev-tablet",
        deviceLabel: "Tablet B",
        fieldPath: "workflowStage",
        oldValue: "layout",
        newValue: "rules",
        baseVersion: 1,
        timestamp: 1005,
      },
      {
        opId: "op-3",
        workspaceId: "ws-merge",
        deviceId: "dev-tablet",
        deviceLabel: "Tablet B",
        fieldPath: "unsavedDrafts.executiveSummary",
        oldValue: "",
        newValue: "MRR grew 14% MoM.",
        baseVersion: 1,
        timestamp: 1006,
      },
    ],
  });

  assert.equal(tabletRes.conflicts.length, 0);
  assert.equal(tabletRes.acceptedOpIds.length, 2);
  assert.equal(tabletRes.record.state.title, "Executive Q4 Board Deck");
  assert.equal(tabletRes.record.state.workflowStage, "rules");
  assert.equal(
    tabletRes.record.state.unsavedDrafts.executiveSummary,
    "MRR grew 14% MoM."
  );
});

test("concurrent updates: auto-resolves ephemeral UI scroll updates without raising conflicts", () => {
  const store = new WorkspaceStore(false);
  store.getOrCreateWorkspace("ws-ui");

  store.applyDeltaBatch({
    workspaceId: "ws-ui",
    deviceId: "dev-laptop",
    deviceLabel: "Laptop A",
    deltas: [
      {
        opId: "op-scroll-1",
        workspaceId: "ws-ui",
        deviceId: "dev-laptop",
        deviceLabel: "Laptop A",
        fieldPath: "ui.scrollY",
        oldValue: 0,
        newValue: 240,
        baseVersion: 1,
        timestamp: 3000,
      },
    ],
  });

  const res = store.applyDeltaBatch({
    workspaceId: "ws-ui",
    deviceId: "dev-tablet",
    deviceLabel: "Tablet B",
    deltas: [
      {
        opId: "op-scroll-2",
        workspaceId: "ws-ui",
        deviceId: "dev-tablet",
        deviceLabel: "Tablet B",
        fieldPath: "ui.scrollY",
        oldValue: 0,
        newValue: 480,
        baseVersion: 1,
        timestamp: 3010,
      },
    ],
  });

  assert.equal(res.conflicts.length, 0);
  assert.equal(res.record.state.ui.scrollY, 480);
});

test("conflict resolution: detects same-field conflict and converges with custom merge value", () => {
  const store = new WorkspaceStore(false);
  store.getOrCreateWorkspace("ws-conflict");

  store.applyDeltaBatch({
    workspaceId: "ws-conflict",
    deviceId: "dev-laptop",
    deviceLabel: "Laptop A",
    deltas: [
      {
        opId: "op-a",
        workspaceId: "ws-conflict",
        deviceId: "dev-laptop",
        deviceLabel: "Laptop A",
        fieldPath: "widgets.w-mrr.title",
        oldValue: "Monthly Recurring Revenue",
        newValue: "Net MRR (USD)",
        baseVersion: 1,
        timestamp: 2000,
      },
    ],
  });

  const conflictRes = store.applyDeltaBatch({
    workspaceId: "ws-conflict",
    deviceId: "dev-tablet",
    deviceLabel: "Tablet B",
    deltas: [
      {
        opId: "op-b",
        workspaceId: "ws-conflict",
        deviceId: "dev-tablet",
        deviceLabel: "Tablet B",
        fieldPath: "widgets.w-mrr.title",
        oldValue: "Monthly Recurring Revenue",
        newValue: "Gross Recurring Revenue",
        baseVersion: 1,
        timestamp: 2010,
      },
    ],
  });

  assert.equal(conflictRes.conflicts.length, 1);
  const conflict = conflictRes.conflicts[0];
  assert.equal(conflict.localValue, "Gross Recurring Revenue");
  assert.equal(conflict.remoteValue, "Net MRR (USD)");

  const { nextState, resolutionDelta } = resolveConflictChoice(
    conflictRes.record.state,
    conflict,
    "custom",
    "dev-tablet",
    "Tablet B",
    "Net & Gross MRR (Merged)"
  );

  assert.equal(
    getByFieldPath(nextState, "widgets.w-mrr.title"),
    "Net & Gross MRR (Merged)"
  );

  const converged = store.applyDeltaBatch({
    workspaceId: "ws-conflict",
    deviceId: "dev-tablet",
    deviceLabel: "Tablet B",
    deltas: [resolutionDelta],
  });
  assert.equal(converged.conflicts.length, 0);
  assert.equal(
    getByFieldPath(converged.record.state, "widgets.w-mrr.title"),
    "Net & Gross MRR (Merged)"
  );
});

test("backend RBAC enforcement: viewer cannot sync mutations or reset, editor cannot escalate role", () => {
  const store = new WorkspaceStore(false);
  store.getOrCreateWorkspace("ws-rbac");
  store.setWorkspaceRole("ws-rbac", "viewer", "dev-admin", "Admin Console");

  assert.throws(
    () =>
      store.applyDeltaBatch({
        workspaceId: "ws-rbac",
        deviceId: "dev-viewer",
        deviceLabel: "Viewer Tab",
        actorRole: "admin", // Spoofed header cannot bypass server viewer policy
        deltas: [
          {
            opId: "op-v1",
            workspaceId: "ws-rbac",
            deviceId: "dev-viewer",
            deviceLabel: "Viewer Tab",
            fieldPath: "title",
            oldValue: "Q4 Revenue & Growth Ops Dashboard",
            newValue: "Unauthorized Edit",
            baseVersion: 2,
            timestamp: 5000,
          },
        ],
      }),
    (err: unknown) => err instanceof PermissionError && err.statusCode === 403
  );

  assert.throws(
    () => store.resetWorkspace("ws-rbac", "viewer"),
    (err: unknown) => err instanceof PermissionError && err.statusCode === 403
  );

  // Switch back to editor and ensure privilege escalation via /sync is rejected
  store.setWorkspaceRole("ws-rbac", "editor", "dev-admin", "Admin Console");
  const escRes = store.applyDeltaBatch({
    workspaceId: "ws-rbac",
    deviceId: "dev-editor",
    deviceLabel: "Editor Tab",
    actorRole: "editor",
    deltas: [
      {
        opId: "op-esc",
        workspaceId: "ws-rbac",
        deviceId: "dev-editor",
        deviceLabel: "Editor Tab",
        fieldPath: "role",
        oldValue: "editor",
        newValue: "admin",
        baseVersion: 3,
        timestamp: 5100,
      },
    ],
  });
  assert.equal(escRes.rejectedOps.length, 1);
  assert.equal(escRes.record.state.role, "editor");
});

function invokeAppJson<T>(
  app: ReturnType<typeof createApp>["app"],
  method: string,
  urlPath: string,
  body?: unknown,
  headers: Record<string, string> = {}
): Promise<{ status: number; data: T }> {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : "";
    const socket = new Duplex({
      read() {},
      write(_chunk, _enc, cb) {
        cb();
      },
    });
    const req = new http.IncomingMessage(socket as never);
    req.method = method;
    req.url = urlPath;
    req.headers = {
      ...(payload
        ? {
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(payload)),
          }
        : {}),
      ...Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
      ),
    };

    const res = new http.ServerResponse(req);
    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: unknown, ...rest: unknown[]) => {
      if (chunk) {
        chunks.push(
          Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
        );
      }
      return (origWrite as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof res.write;

    res.end = ((chunk?: unknown, ...rest: unknown[]) => {
      if (chunk && typeof chunk !== "function") {
        chunks.push(
          Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
        );
      }
      const raw = Buffer.concat(chunks).toString("utf-8");
      const jsonStart = raw.indexOf("{");
      const bodyStr = jsonStart >= 0 ? raw.slice(jsonStart) : "";
      resolve({
        status: res.statusCode,
        data: (bodyStr ? JSON.parse(bodyStr) : null) as T,
      });
      return (origEnd as (...a: unknown[]) => typeof res)(chunk, ...rest);
    }) as typeof res.end;

    res.on("error", reject);
    app(req, res);

    if (payload) {
      req.push(Buffer.from(payload, "utf-8"));
    }
    req.push(null);
  });
}

test("Express API integration: synchronization after reconnection and backend 403 enforcement", async () => {
  const { app } = createApp(false);

  // 1. Reconnection sync from Laptop A with multiple queued offline deltas
  const syncRes = await invokeAppJson<SyncBatchResponse>(
    app,
    "POST",
    "/api/workspaces/ws-http/sync",
    {
      workspaceId: "ws-http",
      deviceId: "dev-laptop",
      deviceLabel: "Laptop A",
      actorRole: "editor",
      deltas: [
        {
          opId: "http-op-1",
          workspaceId: "ws-http",
          deviceId: "dev-laptop",
          deviceLabel: "Laptop A",
          fieldPath: "tempCalc.growthRatePct",
          oldValue: 14,
          newValue: 28,
          baseVersion: 1,
          timestamp: 6000,
        },
        {
          opId: "http-op-2",
          workspaceId: "ws-http",
          deviceId: "dev-laptop",
          deviceLabel: "Laptop A",
          fieldPath: "partialAction.currentStep",
          oldValue: 0,
          newValue: 2,
          baseVersion: 1,
          timestamp: 6010,
        },
      ],
    },
    { "x-actor-role": "editor" }
  );
  assert.equal(syncRes.status, 200);
  assert.equal(syncRes.data.acceptedOpIds.length, 2);
  assert.equal(syncRes.data.record.state.tempCalc.growthRatePct, 28);
  assert.equal(syncRes.data.record.state.partialAction.currentStep, 2);

  // 2. Retry same batch -> deduplicated cleanly
  const retryRes = await invokeAppJson<SyncBatchResponse>(
    app,
    "POST",
    "/api/workspaces/ws-http/sync",
    {
      workspaceId: "ws-http",
      deviceId: "dev-laptop",
      deviceLabel: "Laptop A",
      actorRole: "editor",
      deltas: [
        {
          opId: "http-op-1",
          workspaceId: "ws-http",
          deviceId: "dev-laptop",
          deviceLabel: "Laptop A",
          fieldPath: "tempCalc.growthRatePct",
          oldValue: 14,
          newValue: 28,
          baseVersion: 1,
          timestamp: 6000,
        },
      ],
    },
    { "x-actor-role": "editor" }
  );
  assert.equal(retryRes.status, 200);
  assert.deepEqual(retryRes.data.deduplicatedOpIds, ["http-op-1"]);

  // 3. Switch role to viewer and verify HTTP 403 rejection on mutation
  const roleRes = await invokeAppJson(
    app,
    "POST",
    "/api/workspaces/ws-http/role",
    {
      role: "viewer",
      deviceId: "dev-admin",
      deviceLabel: "Admin",
    }
  );
  assert.equal(roleRes.status, 200);

  const blockedRes = await invokeAppJson(
    app,
    "POST",
    "/api/workspaces/ws-http/sync",
    {
      workspaceId: "ws-http",
      deviceId: "dev-laptop",
      deviceLabel: "Laptop A",
      deltas: [
        {
          opId: "http-op-blocked",
          workspaceId: "ws-http",
          deviceId: "dev-laptop",
          deviceLabel: "Laptop A",
          fieldPath: "title",
          oldValue: "Q4 Revenue & Growth Ops Dashboard",
          newValue: "Should Fail",
          baseVersion: 3,
          timestamp: 6200,
        },
      ],
    },
    { "x-actor-role": "editor" }
  );
  assert.equal(blockedRes.status, 403);
});

test("retry backoff schedule increases exponentially and caps at 30s", () => {
  assert.equal(computeRetryDelayMs(0), 1000);
  assert.equal(computeRetryDelayMs(1), 2000);
  assert.equal(computeRetryDelayMs(2), 4000);
  assert.equal(computeRetryDelayMs(3), 8000);
  assert.equal(computeRetryDelayMs(4), 16000);
  assert.equal(computeRetryDelayMs(5), 30000);
  assert.equal(computeRetryDelayMs(10), 30000);
});
