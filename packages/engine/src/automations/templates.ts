import type { RowValues } from "@clanki/contracts/ontology/types";

import type { RunContext } from "@clanki/contracts/automations/types";

import { isRecord } from "./is-record.ts";

const TEMPLATE_PATTERN = /\{\{([^}]+)\}\}/g;

export function extractTemplatePaths(value: string): string[] {
  const paths: string[] = [];

  for (const [, path] of value.matchAll(TEMPLATE_PATTERN)) {
    if (path !== undefined) {
      paths.push(path.trim());
    }
  }

  return paths;
}

export function getRunContextValue(context: RunContext, path: string): unknown {
  const segments = path.split(".").filter(Boolean);
  let current: unknown = context;

  for (const segment of segments) {
    if (!isRecord(current)) {
      return undefined;
    }
    current = current[segment];
  }

  return current;
}

function resolveTemplateValue(context: RunContext, raw: string): unknown {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("{{") || !trimmed.endsWith("}}")) {
    return raw;
  }

  const path = trimmed.slice(2, -2).trim();
  return getRunContextValue(context, path);
}

function resolveTemplateString(context: RunContext, template: string): string {
  return template.replaceAll(TEMPLATE_PATTERN, (_match, path: string) => {
    const value = getRunContextValue(context, path.trim());
    if (value === null || value === undefined) {
      return "";
    }
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      return String(value);
    }
    return JSON.stringify(value);
  });
}

/** Null when the template does not lead to a row id. */
export function resolveRowId(context: RunContext, rowId: number | string): number | null {
  const id =
    typeof rowId === "number" ? rowId : Number.parseInt(resolveTemplateString(context, rowId), 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function resolveRowValues(
  context: RunContext,
  values: Record<string, string | RowValues[string]>,
): RowValues {
  const resolved: RowValues = {};

  for (const [key, value] of Object.entries(values)) {
    if (typeof value === "string") {
      const resolvedValue = resolveTemplateValue(context, value);
      if (resolvedValue === undefined) {
        continue;
      }
      if (
        typeof resolvedValue === "string" ||
        typeof resolvedValue === "number" ||
        typeof resolvedValue === "boolean" ||
        resolvedValue === null
      ) {
        resolved[key] = resolvedValue;
      } else if (typeof resolvedValue === "object") {
        resolved[key] = JSON.stringify(resolvedValue);
      }
      continue;
    }

    resolved[key] = value;
  }

  return resolved;
}
