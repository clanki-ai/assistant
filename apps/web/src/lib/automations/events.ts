import type { RowRecord } from "#/lib/ontology/row-validation.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { dispatchOntologyEvent } from "./dispatch.ts";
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

/**
 * Triggers automations for a row that was just written. The write has already
 * happened, so a failure here is reported instead of failing the caller.
 */
export async function publishOntologyEvent(
  type: AutomationTriggerType,
  entity: string,
  row: RowRecord,
  options: { previousRow?: RowRecord; external?: OntologyEventExternal } = {},
): Promise<void> {
  try {
    await dispatchOntologyEvent(buildOntologyEvent(type, entity, row, options));
  } catch (error) {
    captureUnexpectedError(error, { source: "automation_dispatch", type, entity });
  }
}
