import { listRows } from "#/lib/ontology/rows.ts";

import { getRunContextValue, resolveTemplateString } from "./templates.ts";
import type { AgentContextItem, RunContext } from "@clanki/contracts/automations/types";

const DEFAULT_EXCLUDED_FIELDS = new Set(["body_html"]);
const DEFAULT_MAX_FIELD_LENGTH = 8_000;

const RUN_CONTEXT_PATH_PATTERN =
  /^(trigger(\.[a-zA-Z0-9_]+)*|steps\.[a-z][a-z0-9_-]*(\.[a-zA-Z0-9_]+)*)$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function selectRecordFields(
  record: Record<string, unknown>,
  options: { fields?: string[]; exclude?: string[] },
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
  options: { fields?: string[]; exclude?: string[] },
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

async function resolveEntityRowContextValue(
  item: Extract<AgentContextItem, { source: "entity_row" }>,
  context: RunContext,
): Promise<unknown> {
  const rowIdSource =
    typeof item.rowId === "number"
      ? item.rowId
      : Number.parseInt(resolveTemplateString(context, item.rowId), 10);

  if (!Number.isInteger(rowIdSource) || rowIdSource <= 0) {
    throw new Error(`Invalid row id for context entity_row "${item.entity}"`);
  }

  const rows = await listRows(item.entity, { filters: { id: rowIdSource }, limit: 1 });
  const row = rows.at(0);
  if (!row) {
    throw new Error(`Context entity_row "${item.entity}" #${rowIdSource} not found`);
  }

  return shapeContextValue(row, item);
}

export function validateAgentContextPath(path: string): void {
  if (!RUN_CONTEXT_PATH_PATTERN.test(path)) {
    throw new Error(`Invalid agent context path "${path}"`);
  }
}

export async function buildAgentContextPrompt(
  context: RunContext,
  items: AgentContextItem[],
): Promise<string> {
  if (items.length === 0) {
    return "";
  }

  const sections: string[] = [];

  for (const item of items) {
    if (item.source === "path") {
      validateAgentContextPath(item.path);
      const value = getRunContextValue(context, item.path);
      if (value === undefined) {
        continue;
      }

      const label = item.label ?? item.path;
      sections.push(formatContextSection(label, shapeContextValue(value, item)));
      continue;
    }

    const label = item.label ?? `${item.entity}#${item.rowId}`;
    const value = await resolveEntityRowContextValue(item, context);
    sections.push(formatContextSection(label, value));
  }

  if (sections.length === 0) {
    return "";
  }

  return `Context:\n\n${sections.join("\n\n")}`;
}
