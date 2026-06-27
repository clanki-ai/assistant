import { AutomationError } from "./errors.ts";
import { extractTemplatePaths } from "./templates.ts";
import type { AutomationDefinition, AutomationStep } from "./types.ts";

type ReferenceLocation = string;

const TRIGGER_FIELDS = {
  rowId: "leaf",
  entity: "leaf",
  type: "leaf",
  id: "leaf",
  occurredAt: "leaf",
  row: "record",
  previousRow: "record",
  external: "record",
  source: "record",
} as const;

const ROW_MUTATION_META_FIELDS = {
  insert_row: new Set(["row", "created", "skipped"]),
  update_row: new Set(["row", "updated", "skipped"]),
  upsert_row: new Set(["row", "created", "skipped"]),
} as const;

const WEBHOOK_OUTPUT_FIELDS = new Set(["status", "body", "skipped"]);

function validationError(message: string): never {
  throw new AutomationError(message, "validation_error", 400);
}

function isTriggerField(field: string): field is keyof typeof TRIGGER_FIELDS {
  return field in TRIGGER_FIELDS;
}

function validateTriggerPath(segments: string[], location: ReferenceLocation): void {
  if (segments.length === 0) {
    validationError(`Trigger reference must include a field in ${location}`);
  }

  const [first, ...rest] = segments;

  if (!isTriggerField(first)) {
    validationError(`Unknown trigger field "${first}" in ${location}`);
  }

  const fieldKind = TRIGGER_FIELDS[first];

  if (fieldKind === "leaf" && rest.length > 0) {
    validationError(`Trigger field "${first}" is not an object in ${location}`);
  }
}

function validateRunAgentOutputPath(
  step: Extract<AutomationStep, { type: "run_agent" }>,
  segments: string[],
  location: ReferenceLocation,
): void {
  if (!step.outputSchema) {
    validationError(
      `Step "${step.key}" does not define outputSchema, so its output fields cannot be referenced in ${location}`,
    );
  }

  const [first, ...rest] = segments;

  if (!(first in step.outputSchema)) {
    validationError(`Unknown output field "${first}" on step "${step.key}" in ${location}`);
  }

  if (rest.length > 0) {
    validationError(
      `Output field "${first}" on step "${step.key}" is not an object in ${location}`,
    );
  }
}

function validateRowMutationOutputPath(
  step: Extract<AutomationStep, { type: "insert_row" | "update_row" | "upsert_row" }>,
  segments: string[],
  location: ReferenceLocation,
): void {
  const [first, ...rest] = segments;
  const allowedFields = ROW_MUTATION_META_FIELDS[step.type];

  if (!allowedFields.has(first)) {
    validationError(`Unknown output field "${first}" on step "${step.key}" in ${location}`);
  }

  if (first === "row") {
    if (rest.length === 0) {
      return;
    }

    if (rest.length === 1) {
      return;
    }

    validationError(`Row field path is too deep in ${location}`);
  }

  if (rest.length > 0) {
    validationError(
      `Output field "${first}" on step "${step.key}" is not an object in ${location}`,
    );
  }
}

function validateStepOutputPath(
  step: AutomationStep,
  segments: string[],
  location: ReferenceLocation,
): void {
  if (segments.length === 0) {
    return;
  }

  switch (step.type) {
    case "run_agent":
      validateRunAgentOutputPath(step, segments, location);
      return;
    case "insert_row":
    case "update_row":
    case "upsert_row":
      validateRowMutationOutputPath(step, segments, location);
      return;
    case "webhook": {
      const [first, ...rest] = segments;
      if (!WEBHOOK_OUTPUT_FIELDS.has(first)) {
        validationError(`Unknown output field "${first}" on step "${step.key}" in ${location}`);
      }
      if (rest.length > 0) {
        validationError(
          `Output field "${first}" on step "${step.key}" is not an object in ${location}`,
        );
      }
      return;
    }
    default:
      validationError(`Unsupported step type in ${location}`);
  }
}

function validateReferencePath(
  path: string,
  currentStepIndex: number,
  steps: AutomationStep[],
  location: ReferenceLocation,
): void {
  const segments = path.split(".").filter(Boolean);

  if (segments.length === 0) {
    validationError(`Reference path cannot be empty in ${location}`);
  }

  const [root, ...rest] = segments;

  if (root === "trigger") {
    validateTriggerPath(rest, location);
    return;
  }

  if (root !== "steps") {
    validationError(`Reference path must start with trigger. or steps. in ${location}`);
  }

  const stepKey = rest[0];
  if (!stepKey) {
    validationError(`Step reference must include a step key in ${location}`);
  }

  const referencedStepIndex = steps.findIndex((step) => step.key === stepKey);
  if (referencedStepIndex === -1) {
    validationError(`Unknown step key "${stepKey}" in ${location}`);
  }

  if (referencedStepIndex >= currentStepIndex) {
    validationError(`Step "${stepKey}" is referenced before it runs in ${location}`);
  }

  const referencedStep = steps[referencedStepIndex];
  validateStepOutputPath(referencedStep, rest.slice(1), location);
}

function collectTemplateReferences(
  value: string,
  location: ReferenceLocation,
  references: Array<{ path: string; location: ReferenceLocation }>,
): void {
  for (const path of extractTemplatePaths(value)) {
    references.push({ path, location });
  }
}

function collectRecordTemplateReferences(
  record: Record<string, string | number | boolean | null>,
  locationPrefix: ReferenceLocation,
  references: Array<{ path: string; location: ReferenceLocation }>,
): void {
  for (const [field, value] of Object.entries(record)) {
    if (typeof value === "string") {
      collectTemplateReferences(value, `${locationPrefix} field "${field}"`, references);
    }
  }
}

function collectStepReferences(
  step: AutomationStep,
  references: Array<{ path: string; location: ReferenceLocation }>,
): void {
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
      return;
    case "insert_row":
      collectRecordTemplateReferences(step.values, `values on step "${step.key}"`, references);
      return;
    case "update_row":
      if (typeof step.rowId === "string") {
        collectTemplateReferences(step.rowId, `rowId on step "${step.key}"`, references);
      }
      collectRecordTemplateReferences(step.values, `values on step "${step.key}"`, references);
      return;
    case "upsert_row":
      collectRecordTemplateReferences(step.matchOn, `matchOn on step "${step.key}"`, references);
      collectRecordTemplateReferences(step.values, `values on step "${step.key}"`, references);
      return;
    case "webhook":
      return;
    default:
      return;
  }
}

export function validateAutomationReferences(definition: AutomationDefinition): void {
  for (const [stepIndex, step] of definition.steps.entries()) {
    const references: Array<{ path: string; location: ReferenceLocation }> = [];
    collectStepReferences(step, references);

    for (const reference of references) {
      validateReferencePath(reference.path, stepIndex, definition.steps, reference.location);
    }
  }
}
