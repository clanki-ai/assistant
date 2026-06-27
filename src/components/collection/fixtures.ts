import type { AutomationDefinition, AutomationRunStatus } from "#/lib/automations/types.ts";
import type { IntegrationRecord } from "#/lib/integrations/types.ts";
import type { entityRecordSchema, linkRecordSchema, rowRecordSchema } from "#/lib/entities/api.ts";
import type { z } from "zod";

const fixtureDate = new Date("2025-06-01T12:00:00.000Z");

export type EntityRecord = z.infer<typeof entityRecordSchema>;
export type LinkRecord = z.infer<typeof linkRecordSchema>;
export type RowRecord = z.infer<typeof rowRecordSchema>;

export const fixtureEntities: EntityRecord[] = [
  {
    id: 1,
    name: "contacts",
    managedBy: null,
    contractVersion: null,
    createdAt: fixtureDate,
    columns: [
      { name: "id", type: "integer", required: true },
      { name: "name", type: "text", required: true },
      { name: "email", type: "text", required: false },
    ],
  },
  {
    id: 2,
    name: "projects",
    managedBy: null,
    contractVersion: null,
    createdAt: fixtureDate,
    columns: [
      { name: "id", type: "integer", required: true },
      { name: "title", type: "text", required: true },
      { name: "status", type: "text", required: false },
    ],
  },
];

export const fixtureLinks: LinkRecord[] = [
  {
    id: 1,
    source: "projects",
    target: "contacts",
    linkName: "owner",
    columnName: "owner_id",
    createdAt: fixtureDate,
  },
];

export const fixtureRows: RowRecord[] = [
  { id: 1, name: "Ada Lovelace", email: "ada@example.com" },
  { id: 2, name: "Grace Hopper", email: "grace@example.com" },
  { id: 3, name: "Alan Turing", email: "alan@example.com" },
];

export const fixtureEntity: EntityRecord = {
  id: 1,
  name: "contacts",
  managedBy: null,
  contractVersion: null,
  createdAt: fixtureDate,
  columns: [
    { name: "id", type: "integer", required: true },
    { name: "name", type: "text", required: true },
    { name: "email", type: "text", required: false },
  ],
};

export const fixtureRow: RowRecord = { id: 1, name: "Ada Lovelace", email: "ada@example.com" };

export const fixtureAutomationDefinition: AutomationDefinition = {
  version: 1,
  trigger: {
    type: "row.created",
    entity: "contacts",
    filter: {
      all: [{ field: "email", op: "is_not_null" }],
    },
  },
  steps: [
    {
      key: "notify",
      type: "webhook",
      url: "https://example.com/hooks/new-contact",
      method: "POST",
    },
    {
      key: "summarize",
      type: "run_agent",
      prompt: "Summarize the new contact for the team.",
      context: [{ source: "path", path: "trigger.name", label: "Name" }],
      tools: ["read_entity"],
    },
  ],
};

export const fixtureAutomation = {
  id: 1,
  userId: "fixture-user",
  name: "New contact webhook",
  description: "Notify the team when a contact is created with an email address.",
  enabled: true,
  definition: fixtureAutomationDefinition,
  createdAt: fixtureDate,
  updatedAt: fixtureDate,
};

export const fixtureAutomationRuns: Array<{
  id: number;
  automationId: number;
  eventId: string;
  workflowInstanceId: string | null;
  status: AutomationRunStatus;
  definitionSnapshot: unknown;
  triggerSnapshot: {
    id: string;
    type: "row.created";
    entity: string;
    rowId: number;
    row: Record<string, string | number | boolean | null>;
    source: { type: "system" };
    occurredAt: string;
  };
  stepResults: unknown;
  error: string | null;
  startedAt: Date;
  finishedAt: Date | null;
}> = [
  {
    id: 1,
    automationId: 1,
    eventId: "evt-1",
    workflowInstanceId: "wf-1",
    status: "success",
    definitionSnapshot: fixtureAutomationDefinition,
    triggerSnapshot: {
      id: "evt-1",
      type: "row.created",
      entity: "contacts",
      rowId: 42,
      row: { name: "Ada Lovelace", email: "ada@example.com" },
      source: { type: "system" },
      occurredAt: fixtureDate.toISOString(),
    },
    stepResults: {},
    error: null,
    startedAt: fixtureDate,
    finishedAt: fixtureDate,
  },
  {
    id: 2,
    automationId: 1,
    eventId: "evt-2",
    workflowInstanceId: "wf-2",
    status: "failed",
    definitionSnapshot: fixtureAutomationDefinition,
    triggerSnapshot: {
      id: "evt-2",
      type: "row.created",
      entity: "contacts",
      rowId: 43,
      row: { name: "Grace Hopper", email: "grace@example.com" },
      source: { type: "system" },
      occurredAt: fixtureDate.toISOString(),
    },
    stepResults: {},
    error: "Webhook returned 503",
    startedAt: fixtureDate,
    finishedAt: fixtureDate,
  },
];

export const fixtureGmailIntegration: IntegrationRecord = {
  id: 1,
  userId: "fixture-user",
  type: "gmail",
  displayName: "Gmail",
  status: "connected",
  config: {},
  credentialRef: "gmail-1",
  contractVersion: 1,
  lastSyncAt: fixtureDate,
  lastSyncError: null,
  gmailAddress: "ada@example.com",
  watchExpiration: fixtureDate,
  createdAt: fixtureDate,
};

export const fixtureIntegrationType = {
  type: "gmail" as const,
  displayName: "Gmail",
  description: "Import email messages and contacts into the ontology.",
};
