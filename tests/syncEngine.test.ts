import assert from "node:assert/strict";
import test from "node:test";
import { WorkspaceStore } from "../server/store.ts";
import { getByFieldPath } from "../shared/statePath.ts";

test("auto-merges non-conflicting offline edits from two devices", () => {
  const store = new WorkspaceStore(false);
  const initial = store.getOrCreateWorkspace("ws-merge");
  assert.equal(initial.version, 1);

  // Laptop A edits dashboard title offline (based on v1)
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
  assert.equal(laptopRes.acceptedOpIds.length, 1);

  // Tablet B (also starting offline from v1) changes workflowStage & adds unsaved draft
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

test("detects field-level conflict when two offline devices edit the exact same field", () => {
  const store = new WorkspaceStore(false);
  store.getOrCreateWorkspace("ws-conflict");

  // Laptop A edits MRR widget title offline (baseVersion 1)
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

  // Tablet B also edited the same widget title offline from baseVersion 1
  const res = store.applyDeltaBatch({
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

  assert.equal(res.acceptedOpIds.length, 0);
  assert.equal(res.conflicts.length, 1);
  assert.equal(res.conflicts[0].fieldPath, "widgets.w-mrr.title");
  assert.equal(res.conflicts[0].localValue, "Gross Recurring Revenue");
  assert.equal(res.conflicts[0].remoteValue, "Net MRR (USD)");
  assert.equal(
    getByFieldPath(res.record.state, "widgets.w-mrr.title"),
    "Net MRR (USD)"
  );
});

test("auto-resolves ephemeral UI scroll updates without raising conflicts", () => {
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
