import * as Effect from "effect/Effect";

import { InvalidAutomation } from "./errors.ts";
import { resolvePropertyEntries } from "./output-schema.ts";
import { extractTemplatePaths } from "./templates.ts";
import type { AutomationDefinition, AutomationStep } from "@clanki/contracts/automations/types";

type Reference = { path: string; location: string };

const TRIGGER_FIELDS = {
  rowId: "leaf",
  entity: "leaf",
  type: "leaf",
  id: "leaf",
  occurredAt: "leaf",
  row: "record",
  external: "record",
  source: "record",
} as const;

const ROW_MUTATION_META_FIELDS = {
  insert_row: new Set(["row", "created", "skipped"]),
  update_row: new Set(["row", "updated", "skipped"]),
  upsert_row: new Set(["row", "created", "skipped"]),
} as const;

const WEBHOOK_OUTPUT_FIELDS = new Set(["status", "body", "skipped"]);

const refuse = (message: string) => Effect.fail(new InvalidAutomation(message));

function isTriggerField(field: string): field is keyof typeof TRIGGER_FIELDS {
  return field in TRIGGER_FIELDS;
}

const validateTriggerPath = Effect.fnUntraced(function* (segments: string[], location: string) {
  const [first, ...rest] = segments;

  if (first === undefined) {
    return yield* refuse(`Trigger reference must include a field in ${location}`);
  }

  if (!isTriggerField(first)) {
    return yield* refuse(`Unknown trigger field "${first}" in ${location}`);
  }

  const fieldKind = TRIGGER_FIELDS[first];

  if (fieldKind === "leaf" && rest.length > 0) {
    return yield* refuse(`Trigger field "${first}" is not an object in ${location}`);
  }
});

const validateRunAgentOutputPath = Effect.fnUntraced(function* (
  step: Extract<AutomationStep, { type: "run_agent" }>,
  [first, ...rest]: [string, ...string[]],
  location: string,
) {
  if (!step.outputSchema) {
    return yield* refuse(
      `Step "${step.key}" does not define outputSchema, so its output fields cannot be referenced in ${location}`,
    );
  }

  if (!Object.hasOwn(resolvePropertyEntries(step.outputSchema).properties, first)) {
    return yield* refuse(`Unknown output field "${first}" on step "${step.key}" in ${location}`);
  }

  if (rest.length > 0) {
    return yield* refuse(
      `Output field "${first}" on step "${step.key}" is not an object in ${location}`,
    );
  }
});

const validateRowMutationOutputPath = Effect.fnUntraced(function* (
  step: Extract<AutomationStep, { type: "insert_row" | "update_row" | "upsert_row" }>,
  [first, ...rest]: [string, ...string[]],
  location: string,
) {
  const allowedFields = ROW_MUTATION_META_FIELDS[step.type];

  if (!allowedFields.has(first)) {
    return yield* refuse(`Unknown output field "${first}" on step "${step.key}" in ${location}`);
  }

  if (first === "row") {
    if (rest.length <= 1) {
      return;
    }

    return yield* refuse(`Row field path is too deep in ${location}`);
  }

  if (rest.length > 0) {
    return yield* refuse(
      `Output field "${first}" on step "${step.key}" is not an object in ${location}`,
    );
  }
});

const validateStepOutputPath = Effect.fnUntraced(function* (
  step: AutomationStep,
  segments: string[],
  location: string,
) {
  const [first, ...rest] = segments;
  if (first === undefined) {
    return;
  }

  switch (step.type) {
    case "run_agent":
      yield* validateRunAgentOutputPath(step, [first, ...rest], location);
      break;
    case "insert_row":
    case "update_row":
    case "upsert_row":
      yield* validateRowMutationOutputPath(step, [first, ...rest], location);
      break;
    case "webhook": {
      if (!WEBHOOK_OUTPUT_FIELDS.has(first)) {
        return yield* refuse(
          `Unknown output field "${first}" on step "${step.key}" in ${location}`,
        );
      }
      if (rest.length > 0) {
        return yield* refuse(
          `Output field "${first}" on step "${step.key}" is not an object in ${location}`,
        );
      }
    }
  }
});

const validateReferencePath = Effect.fnUntraced(function* (
  path: string,
  currentStepIndex: number,
  steps: readonly AutomationStep[],
  location: string,
) {
  const segments = path.split(".").filter(Boolean);

  if (segments.length === 0) {
    return yield* refuse(`Reference path cannot be empty in ${location}`);
  }

  const [root, ...rest] = segments;

  if (root === "trigger") {
    yield* validateTriggerPath(rest, location);
    return;
  }

  if (root !== "steps") {
    return yield* refuse(`Reference path must start with trigger. or steps. in ${location}`);
  }

  const stepKey = rest[0];
  if (!stepKey) {
    return yield* refuse(`Step reference must include a step key in ${location}`);
  }

  const referencedStepIndex = steps.findIndex((step) => step.key === stepKey);
  const referencedStep = steps[referencedStepIndex];
  if (!referencedStep) {
    return yield* refuse(`Unknown step key "${stepKey}" in ${location}`);
  }

  if (referencedStepIndex >= currentStepIndex) {
    return yield* refuse(`Step "${stepKey}" is referenced before it runs in ${location}`);
  }

  yield* validateStepOutputPath(referencedStep, rest.slice(1), location);
});

function collectTemplateReferences(value: string, location: string, references: Reference[]): void {
  for (const path of extractTemplatePaths(value)) {
    references.push({ path, location });
  }
}

function collectRecordTemplateReferences(
  record: Record<string, string | number | boolean | null>,
  locationPrefix: string,
  references: Reference[],
): void {
  for (const [field, value] of Object.entries(record)) {
    if (typeof value === "string") {
      collectTemplateReferences(value, `${locationPrefix} field "${field}"`, references);
    }
  }
}

function collectStepReferences(step: AutomationStep, references: Reference[]): void {
  if (step.when) {
    references.push({
      path: step.when.path,
      location: `when condition on step "${step.key}"`,
    });
  }

  switch (step.type) {
    case "run_agent":
      for (const [index, item] of step.context.entries()) {
        if (item.source === "path") {
          references.push({
            path: item.path,
            location: `context[${index}] on step "${step.key}"`,
          });
          continue;
        }

        if (typeof item.rowId === "string") {
          collectTemplateReferences(
            item.rowId,
            `context[${index}].rowId on step "${step.key}"`,
            references,
          );
        }
      }
      break;
    case "insert_row":
      collectRecordTemplateReferences(step.values, `values on step "${step.key}"`, references);
      break;
    case "update_row":
      if (typeof step.rowId === "string") {
        collectTemplateReferences(step.rowId, `rowId on step "${step.key}"`, references);
      }
      collectRecordTemplateReferences(step.values, `values on step "${step.key}"`, references);
      break;
    case "upsert_row":
      collectRecordTemplateReferences(step.matchOn, `matchOn on step "${step.key}"`, references);
      collectRecordTemplateReferences(step.values, `values on step "${step.key}"`, references);
      break;
    case "webhook":
      break;
  }
}

export const validateAutomationReferences = Effect.fnUntraced(function* (
  definition: AutomationDefinition,
) {
  for (const [stepIndex, step] of definition.steps.entries()) {
    const references: Reference[] = [];
    collectStepReferences(step, references);

    for (const reference of references) {
      yield* validateReferencePath(reference.path, stepIndex, definition.steps, reference.location);
    }
  }
});
