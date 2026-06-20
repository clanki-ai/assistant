import { waitUntil } from "cloudflare:workers";

import type { RowRecord } from "#/lib/ontology/row-validation.ts";

import { dispatchOntologyEvents } from "./dispatch.ts";
import type {
  AutomationTriggerType,
  OntologyEvent,
  OntologyEventExternal,
  OntologyEventSource,
} from "./types.ts";
import { getRowWriteContext } from "./write-context.ts";

function requireRowId(row: RowRecord): number {
  const { id } = row;
  if (typeof id !== "number") {
    throw new Error("Row id must be a number");
  }
  return id;
}

function resolveEventSource(): OntologyEventSource {
  const context = getRowWriteContext();
  return context?.source ?? { type: "system" };
}

function toEventRow(row: RowRecord): Record<string, unknown> {
  return { ...row };
}

function resolveExternal(
  options: { external?: OntologyEventExternal },
  context: ReturnType<typeof getRowWriteContext>,
): OntologyEventExternal | undefined {
  return options.external ?? context?.external;
}

function buildOntologyEvent(
  type: AutomationTriggerType,
  entity: string,
  row: RowRecord,
  options: { previousRow?: RowRecord; external?: OntologyEventExternal } = {},
): OntologyEvent {
  const context = getRowWriteContext();
  const external = resolveExternal(options, context);

  return {
    id: crypto.randomUUID(),
    type,
    entity,
    rowId: requireRowId(row),
    row: toEventRow(row),
    ...(options.previousRow ? { previousRow: toEventRow(options.previousRow) } : {}),
    ...(external ? { external } : {}),
    source: resolveEventSource(),
    occurredAt: new Date().toISOString(),
  };
}

export function scheduleOntologyEventDispatch(
  type: AutomationTriggerType,
  entity: string,
  row: RowRecord,
  options: { previousRow?: RowRecord; external?: OntologyEventExternal } = {},
): void {
  const event = buildOntologyEvent(type, entity, row, options);
  waitUntil(dispatchOntologyEvents([event]));
}

export function scheduleOntologyEventsDispatch(events: OntologyEvent[]): void {
  if (events.length === 0) {
    return;
  }
  waitUntil(dispatchOntologyEvents(events));
}
