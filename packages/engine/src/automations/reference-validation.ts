import * as Effect from "effect/Effect";

import { InvalidAutomation } from "./errors.ts";
import { resolvePropertyEntries } from "./output-schema.ts";
import { extractTemplatePaths } from "./templates.ts";
import type { AutomationDefinition, AutomationStep } from "@clanki/contracts/automations/types";

type Reference = { path: string; location: string };

type FieldKind = "leaf" | "record";

const ROW_TRIGGER_FIELDS: Record<string, FieldKind> = {
  rowId: "leaf",
  entity: "leaf",
  type: "leaf",
  id: "leaf",
  occurredAt: "leaf",
  row: "record",
  external: "record",
  source: "record",
};

const SCHEDULE_TRIGGER_FIELDS: Record<string, FieldKind> = {
  id: "leaf",
  type: "leaf",
  scheduledAt: "leaf",
  previousAt: "leaf",
};

const OUTPUT_FIELDS = {
  insert_row: ["row", "created", "skipped"],
  update_row: ["row", "updated", "skipped"],
  upsert_row: ["row", "created", "skipped"],
  webhook: ["status", "body", "skipped"],
  send_notification: ["phones", "skipped"],
};

const refuse = (message: string) => Effect.fail(new InvalidAutomation(message));

const validateTriggerPath = Effect.fnUntraced(function* (
  { type }: AutomationDefinition["trigger"],
  segments: string[],
  location: string,
) {
  const [first, ...rest] = segments;

  if (first === undefined) {
    return yield* refuse(`Trigger reference must include a field in ${location}`);
  }

  const fields = type === "schedule" ? SCHEDULE_TRIGGER_FIELDS : ROW_TRIGGER_FIELDS;
  const fieldKind = Object.hasOwn(fields, first) ? fields[first] : undefined;
  if (fieldKind === undefined) {
    return yield* refuse(`Unknown trigger field "${first}" in ${location}`);
  }

  if (fieldKind === "leaf" && rest.length > 0) {
    return yield* refuse(`Trigger field "${first}" is not an object in ${location}`);
  }
});

const validateStepOutputPath = Effect.fnUntraced(function* (
  step: AutomationStep,
  [first, ...rest]: string[],
  location: string,
) {
  if (first === undefined) {
    return;
  }

  const fields =
    step.type === "run_agent"
      ? Object.keys(resolvePropertyEntries(step.outputSchema ?? {}).properties)
      : OUTPUT_FIELDS[step.type];
  if (!fields.includes(first)) {
    return yield* refuse(`Unknown output field "${first}" on step "${step.key}" in ${location}`);
  }

  const isRow = step.type !== "run_agent" && first === "row";
  if (rest.length > (isRow ? 1 : 0)) {
    return yield* refuse(
      `Reference goes too deep into output field "${first}" of step "${step.key}" in ${location}`,
    );
  }
});

const validateReferencePath = Effect.fnUntraced(function* (
  path: string,
  currentStepIndex: number,
  { steps, trigger }: AutomationDefinition,
  location: string,
) {
  const segments = path.split(".").filter(Boolean);

  if (segments.length === 0) {
    return yield* refuse(`Reference path cannot be empty in ${location}`);
  }

  const [root, ...rest] = segments;

  if (root === "trigger") {
    yield* validateTriggerPath(trigger, rest, location);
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
    case "send_notification":
      collectTemplateReferences(step.title ?? "", `title on step "${step.key}"`, references);
      collectTemplateReferences(step.message, `message on step "${step.key}"`, references);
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
      yield* validateReferencePath(reference.path, stepIndex, definition, reference.location);
    }
  }
});
