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

/** The path, when the text is nothing but one template. The value then keeps its type. */
export const readOnlyTemplate = (text: string): string | null =>
  ONLY_TEMPLATE_PATTERN.exec(text.trim())?.[1]?.trim() ?? null;

export function getRunContextValue(context: RunContext, path: string): unknown {
  const segments = path.split(".").filter(Boolean);
  let current: unknown = context;

  for (const segment of segments) {
    if (Array.isArray(current)) {
      const items: unknown[] = current;
      current = items[Number(segment)];
    } else if (isObject(current)) {
      current = current[segment];
    } else {
      return undefined;
    }
  }

  return current;
}

export function resolveTemplateString(context: RunContext, template: string): string {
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

function resolveTemplateValue(context: RunContext, raw: string): unknown {
  const path = readOnlyTemplate(raw);
  return path === null ? resolveTemplateString(context, raw) : getRunContextValue(context, path);
}

function resolveInputValue(context: RunContext, value: unknown): unknown {
  if (typeof value === "string") {
    // Most tools refuse null for a field that they do not require.
    return resolveTemplateValue(context, value) ?? undefined;
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => resolveInputValue(context, item))
      .filter((item) => item !== undefined);
  }
  return isObject(value) ? resolveToolInput(context, value) : value;
}

/** Leaves out what refers to nothing or to an empty value, so that the tool can use its default. */
export const resolveToolInput = (context: RunContext, input: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(input)
      .map(([key, value]) => [key, resolveInputValue(context, value)] as const)
      .filter(([, value]) => value !== undefined),
  );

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

export function isMissingValue(context: RunContext, value: RowValues[string]): boolean {
  return (
    isEmpty(value) ||
    (typeof value === "string" &&
      extractTemplatePaths(value).some((path) => isEmpty(getRunContextValue(context, path))))
  );
}
