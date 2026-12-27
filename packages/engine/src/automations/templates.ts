import { isObject } from "effect/Predicate";

import type { RowValues } from "@clanki/contracts/ontology/types";

import type { RunContext } from "@clanki/contracts/automations/types";

const TEMPLATE_PATTERN = /\{\{([^}]+)\}\}/g;
const ONLY_TEMPLATE_PATTERN = /^\{\{([^}]+)\}\}$/;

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
    if (!isObject(current)) {
      return undefined;
    }
    current = current[segment];
  }

  return current;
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

/** A template that is the whole value keeps its type. Inside a longer text it becomes text. */
function resolveTemplateValue(context: RunContext, raw: string): unknown {
  const path = ONLY_TEMPLATE_PATTERN.exec(raw.trim())?.[1];
  return path === undefined
    ? resolveTemplateString(context, raw)
    : getRunContextValue(context, path.trim());
}

/** Null when the template does not lead to a row id. */
export function resolveRowId(context: RunContext, rowId: number | string): number | null {
  const id =
    typeof rowId === "number" ? rowId : Number.parseInt(resolveTemplateString(context, rowId), 10);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export function resolveRowValues(context: RunContext, values: RowValues): RowValues {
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
      } else {
        resolved[key] = JSON.stringify(resolvedValue);
      }
      continue;
    }

    resolved[key] = value;
  }

  return resolved;
}

const isEmpty = (value: unknown) => value === undefined || value === null || value === "";

/** Whether a value, or a template inside it, leads to nothing. */
export function isMissingValue(context: RunContext, value: RowValues[string]): boolean {
  return (
    isEmpty(value) ||
    (typeof value === "string" &&
      extractTemplatePaths(value).some((path) => isEmpty(getRunContextValue(context, path))))
  );
}
