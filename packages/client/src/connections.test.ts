import { expect, it } from "vite-plus/test";

import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import type { IntegrationRecord } from "@clanki/contracts/integrations/types";

import { getServerStatus, getServices, getSyncProblem, type ServiceItem } from "./connections.ts";

const gmail: IntegrationRecord = {
  id: 1,
  type: "gmail",
  status: "connected",
  address: "anna@example.com",
  lastSyncAt: null,
  lastSyncError: null,
  failedMessages: 0,
};
const linear: McpServerRecord = {
  id: "server-1",
  name: "Our Linear",
  host: "a.example",
  catalogId: "linear",
  status: "connected",
  lastError: null,
  tools: [],
};

function getName(item: ServiceItem) {
  switch (item.type) {
    case "synced":
      return item.service.name;
    case "server":
      return item.server.name;
    case "entry":
      return item.entry.name;
    case "custom":
      return "custom";
  }
}

it("puts each service in one group, and an address of your own last", () => {
  const services = getServices({ integrations: [gmail], servers: [linear], canConnect: true });
  expect(services.connected.map((item) => getName(item))).toStrictEqual(["Gmail", "Our Linear"]);
  const available = services.available.map((item) => getName(item));
  expect(available).toContain("iCloud Calendar");
  expect(available).toContain("Notion");
  expect(available).not.toContain("Gmail");
  expect(available).not.toContain("Linear");
  expect(available.at(-1)).toBe("custom");
});

it("offers a service again after it was disconnected", () => {
  const disconnected = { ...gmail, status: "disconnected" as const };
  const services = getServices({ integrations: [disconnected], servers: [], canConnect: true });
  expect(services.connected).toStrictEqual([]);
  expect(services.available.map((item) => getName(item))).toContain("Gmail");
});

it("offers no servers where they cannot be connected, or before it knows which are", () => {
  const facts = { integrations: [gmail], servers: [linear], canConnect: true };
  for (const other of [{ canConnect: false }, { servers: undefined }]) {
    const { available } = getServices({ ...facts, ...other });
    expect(available.map((item) => getName(item))).toStrictEqual(["iCloud Calendar"]);
  }
  expect(getServices({ ...facts, integrations: undefined, servers: undefined })).toStrictEqual({
    connected: [],
    available: [],
  });
});

it("asks to review a tool that changed since the user allowed it", () => {
  const tool = {
    name: "send",
    description: null,
    isReadOnly: false,
    approval: "ask",
    changedSinceAllowed: true,
  };
  const changed = { ...linear, tools: [{ ...tool, approval: "ask" as const }] };
  expect(getServerStatus(changed).label).toBe("Review changes");
  expect(getServerStatus({ ...changed, status: "expired" }).label).toBe("Sign in again");
});

it("does not call it a failure when an import worked but left something out", () => {
  const lastSyncError = "2 events could not be read.";
  expect(getSyncProblem({ ...gmail, lastSyncError }, null)?.type).toBe("note");
  expect(getSyncProblem({ ...gmail, status: "error", lastSyncError }, null)?.type).toBe("failed");
  expect(getSyncProblem(gmail, new Error("Offline"))?.type).toBe("failed");
  expect(getSyncProblem(gmail, null)).toBeNull();
});
