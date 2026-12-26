import * as Effect from "effect/Effect";

import { listRows } from "@clanki/ontology/rows";

import { StepFailed } from "./errors.ts";
import { isRecord } from "./is-record.ts";
import { getRunContextValue, resolveRowId } from "./templates.ts";
import type { AgentContextItem, RunContext } from "@clanki/contracts/automations/types";

const DEFAULT_EXCLUDED_FIELDS = new Set(["body_html"]);
const DEFAULT_MAX_FIELD_LENGTH = 8_000;

function selectRecordFields(
  record: Record<string, unknown>,
  options: { fields?: readonly string[]; exclude?: readonly string[] },
): Record<string, unknown> {
  const excluded = new Set([...DEFAULT_EXCLUDED_FIELDS, ...(options.exclude ?? [])]);
  const keys = options.fields ?? Object.keys(record);
  const selected: Record<string, unknown> = {};

  for (const key of keys) {
    if (excluded.has(key)) {
      continue;
    }

    const value = record[key];
    if (typeof value === "string" && value.length > DEFAULT_MAX_FIELD_LENGTH) {
      selected[key] = `${value.slice(0, DEFAULT_MAX_FIELD_LENGTH)}…`;
      continue;
    }

    selected[key] = value;
  }

  return selected;
}

function shapeContextValue(
  value: unknown,
  options: { fields?: readonly string[]; exclude?: readonly string[] },
): unknown {
  if (isRecord(value)) {
    return selectRecordFields(value, options);
  }

  return value;
}

function formatContextSection(label: string, value: unknown): string {
  const serialized = typeof value === "string" ? value : JSON.stringify(value, null, 2);

  return `## ${label}\n${serialized}`;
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
  const row = rows.at(0);
  if (!row) {
    return yield* Effect.fail(
      new StepFailed(`Context entity_row "${item.entity}" #${rowId} not found`),
    );
  }

  return shapeContextValue(row, item);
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

      const label = item.label ?? item.path;
      sections.push(formatContextSection(label, shapeContextValue(value, item)));
      continue;
    }

    const label = item.label ?? `${item.entity}#${item.rowId}`;
    const value = yield* resolveEntityRowContextValue(item, context);
    sections.push(formatContextSection(label, value));
  }

  if (sections.length === 0) {
    return "";
  }

  return `Context:\n\n${sections.join("\n\n")}`;
});
