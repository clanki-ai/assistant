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

const getOffers = (facts: Parameters<typeof getServices>[0]) =>
  getServices(facts).available.flatMap(({ items }) => items.map((item) => getName(item)));

it("puts each service in one group, and an address of your own last", () => {
  const facts = { integrations: [gmail], servers: [linear], canConnect: true };
  const services = getServices(facts);
  expect(services.connected.map((item) => getName(item))).toStrictEqual(["Gmail", "Our Linear"]);
  const available = getOffers(facts);
  expect(available).toContain("iCloud Calendar");
  expect(available).toContain("Notion");
  expect(available).not.toContain("Gmail");
  expect(available).not.toContain("Linear");
  expect(available.at(-1)).toBe("custom");
  expect(new Set(available).size).toBe(available.length);
});

it("finds a service by its name or by what it does", () => {
  const facts = { integrations: [gmail], servers: [linear], canConnect: true };
  expect(getOffers({ ...facts, search: " NOTION " })).toStrictEqual(["Notion", "custom"]);
  expect(getOffers({ ...facts, search: "jira" })).toStrictEqual(["Atlassian", "custom"]);
  expect(getOffers({ ...facts, search: "calendar" })).toStrictEqual(["iCloud Calendar", "custom"]);
  const { connected } = getServices({ ...facts, search: "linear" });
  expect(connected.map((item) => getName(item))).toStrictEqual(["Our Linear"]);
});

it("offers to add an address of your own when nothing matches", () => {
  const facts = { integrations: [gmail], servers: [linear], canConnect: true, search: "xyz" };
  expect(getServices(facts).connected).toStrictEqual([]);
  expect(getOffers(facts)).toStrictEqual(["custom"]);
});

it("offers a service again after it was disconnected", () => {
  const disconnected = { ...gmail, status: "disconnected" as const };
  const facts = { integrations: [disconnected], servers: [], canConnect: true };
  expect(getServices(facts).connected).toStrictEqual([]);
  expect(getOffers(facts)).toContain("Gmail");
});

it("offers no servers where they cannot be connected, or before it knows which are", () => {
  const facts = { integrations: [gmail], servers: [linear], canConnect: true };
  for (const other of [{ canConnect: false }, { servers: undefined }]) {
    expect(getOffers({ ...facts, ...other })).toStrictEqual(["iCloud Calendar"]);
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
