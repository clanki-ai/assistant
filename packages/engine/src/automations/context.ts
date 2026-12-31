import * as Effect from "effect/Effect";
import { isObject } from "effect/Predicate";

import { listRows, readStoredRows } from "@clanki/ontology/rows";

import { StepFailed } from "./errors.ts";
import { getRunContextValue, resolveRowId } from "./templates.ts";
import type { AgentContextItem, RunContext } from "@clanki/contracts/automations/types";

const DEFAULT_EXCLUDED_FIELDS = new Set(["body_html"]);
const DEFAULT_MAX_FIELD_LENGTH = 8_000;

function selectRecordFields(
  record: Record<string, unknown>,
  options: Pick<AgentContextItem, "fields" | "exclude">,
): Record<string, unknown> {
  const excluded = new Set([
    ...(options.fields ? [] : DEFAULT_EXCLUDED_FIELDS),
    ...(options.exclude ?? []),
  ]);
  const keys = options.fields ?? Object.keys(record);
  const selected: Record<string, unknown> = {};

  for (const key of keys) {
    if (excluded.has(key)) {
      continue;
    }

    const value = record[key];
    if (typeof value === "string" && value.length > DEFAULT_MAX_FIELD_LENGTH) {
      const missing = value.length - DEFAULT_MAX_FIELD_LENGTH;
      selected[key] =
        `${value.slice(0, DEFAULT_MAX_FIELD_LENGTH)}… [Cut off here: ${missing} more characters are not shown]`;
      continue;
    }

    selected[key] = value;
  }

  return selected;
}

/** The value is always JSON, so that text from outside cannot look like a section or the end of the context. */
function formatContextSection(source: string, label: string | undefined, value: unknown): string {
  const heading = label === undefined ? source : `${label} (from ${source})`;

  return `## ${heading}\n${JSON.stringify(value, null, 2)}`;
}

const resolveEntityRowContextValue = Effect.fnUntraced(function* (
  item: Extract<AgentContextItem, { source: "entity_row" }>,
  context: RunContext,
) {
  const rowId = resolveRowId(context, item.rowId);
  if (rowId === null) {
    return yield* Effect.fail(
      new StepFailed(`Invalid row id for context entity_row "${item.entity}"`),
    );
  }

  const rows = yield* listRows(item.entity, { filters: { id: rowId }, limit: 1 });
  const [row] = yield* readStoredRows(item.entity, rows);
  if (!row) {
    return yield* Effect.fail(
      new StepFailed(`Context entity_row "${item.entity}" #${rowId} not found`),
    );
  }

  return selectRecordFields(row, item);
});

export const buildAgentContextPrompt = Effect.fnUntraced(function* (
  context: RunContext,
  items: readonly AgentContextItem[],
) {
  const sections: string[] = [];

  for (const item of items) {
    if (item.source === "path") {
      const value = getRunContextValue(context, item.path);
      if (value === undefined) {
        continue;
      }

      const selected = isObject(value) ? selectRecordFields(value, item) : value;
      sections.push(formatContextSection(item.path, item.label, selected));
      continue;
    }

    const value = yield* resolveEntityRowContextValue(item, context);
    sections.push(formatContextSection(`${item.entity}#${item.rowId}`, item.label, value));
  }

  if (sections.length === 0) {
    return "";
  }

  return `Context:\n\n${sections.join("\n\n")}`;
});
