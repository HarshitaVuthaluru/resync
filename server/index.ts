import fs from "node:fs";
import path from "node:path";
import cors from "cors";
import express, { type Request, type Response } from "express";
import type { SyncBatchRequest, UserRole } from "../shared/types.ts";
import { PermissionError, WorkspaceStore } from "./store.ts";

export function createApp(persistToDisk = true) {
  const app = express();
  const store = new WorkspaceStore(persistToDisk);

  app.use(cors());
  app.use(express.json({ limit: "1mb" }));

  // Active Server-Sent Events subscribers keyed by workspaceId
  const sseClients = new Map<string, Set<Response>>();

  function broadcastWorkspaceEvent(
    workspaceId: string,
    eventName: "sync" | "reset",
    payload: unknown
  ): void {
    const clients = sseClients.get(workspaceId);
    if (!clients || clients.size === 0) return;

    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of clients) {
      res.write(frame);
    }
  }

  function parseHeaderRole(req: Request): UserRole | undefined {
    const raw = req.header("x-actor-role");
    if (raw === "admin" || raw === "editor" || raw === "viewer") {
      return raw;
    }
    return undefined;
  }

  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, service: "statesync-web-server", timestamp: Date.now() });
  });

  app.get("/api/workspaces/:workspaceId", (req, res) => {
    const record = store.getOrCreateWorkspace(req.params.workspaceId);
    res.json(record);
  });

  app.post("/api/workspaces/:workspaceId/sync", (req, res) => {
    const body = req.body as Partial<SyncBatchRequest>;
    if (!body || !Array.isArray(body.deltas) || !body.deviceId || !body.deviceLabel) {
      res.status(400).json({
        error: "Invalid sync payload: deltas, deviceId, and deviceLabel are required.",
      });
      return;
    }

    try {
      const actorRole = body.actorRole ?? parseHeaderRole(req);
      const response = store.applyDeltaBatch({
        workspaceId: req.params.workspaceId,
        deviceId: body.deviceId,
        deviceLabel: body.deviceLabel,
        actorRole,
        deltas: body.deltas,
      });

      const appliedNewOps =
        response.acceptedOpIds.length - response.deduplicatedOpIds.length;
      if (appliedNewOps > 0) {
        broadcastWorkspaceEvent(req.params.workspaceId, "sync", {
          sourceDeviceId: body.deviceId,
          record: response.record,
        });
      }

      res.json(response);
    } catch (err) {
      if (err instanceof PermissionError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      throw err;
    }
  });

  app.post("/api/workspaces/:workspaceId/role", (req, res) => {
    const body = req.body as {
      role?: UserRole;
      deviceId?: string;
      deviceLabel?: string;
    };
    if (
      !body?.role ||
      (body.role !== "admin" && body.role !== "editor" && body.role !== "viewer")
    ) {
      res.status(400).json({ error: "Valid role (admin, editor, viewer) is required." });
      return;
    }

    const record = store.setWorkspaceRole(
      req.params.workspaceId,
      body.role,
      body.deviceId ?? "role-controller",
      body.deviceLabel ?? "Role Switcher"
    );

    broadcastWorkspaceEvent(req.params.workspaceId, "sync", {
      sourceDeviceId: body.deviceId ?? "role-controller",
      record,
    });
    res.json(record);
  });

  app.post("/api/workspaces/:workspaceId/reset", (req, res) => {
    try {
      const actorRole = parseHeaderRole(req);
      const record = store.resetWorkspace(req.params.workspaceId, actorRole);
      broadcastWorkspaceEvent(req.params.workspaceId, "reset", { record });
      res.json(record);
    } catch (err) {
      if (err instanceof PermissionError) {
        res.status(err.statusCode).json({ error: err.message, code: err.code });
        return;
      }
      throw err;
    }
  });

  app.get("/api/workspaces/:workspaceId/stream", (req, res) => {
    const { workspaceId } = req.params;
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    let clients = sseClients.get(workspaceId);
    if (!clients) {
      clients = new Set();
      sseClients.set(workspaceId, clients);
    }
    clients.add(res);

    const initialRecord = store.getOrCreateWorkspace(workspaceId);
    res.write(`event: init\ndata: ${JSON.stringify({ record: initialRecord })}\n\n`);

    const keepAlive = setInterval(() => {
      res.write(": ping\n\n");
    }, 20_000);

    req.on("close", () => {
      clearInterval(keepAlive);
      clients?.delete(res);
    });
  });

  // Serve production Vite build when present
  const distDir = path.resolve(process.cwd(), "dist");
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }

  return { app, store };
}

// Start HTTP server only when executed directly (not imported in unit tests)
const isEntrypoint =
  process.argv[1] &&
  path.resolve(process.argv[1]).toLowerCase().endsWith(path.join("server", "index.ts").toLowerCase());

if (isEntrypoint) {
  const PORT = Number(process.env.PORT ?? 4000);
  const { app } = createApp(true);
  app.listen(PORT, () => {
    console.log(`StateSync server listening on http://localhost:${PORT}`);
  });
}
