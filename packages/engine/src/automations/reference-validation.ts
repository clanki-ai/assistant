import * as Effect from "effect/Effect";

import type { StepTools } from "./connected-tools.ts";
import { InvalidAutomation } from "./errors.ts";
import { readJsonSchema } from "./json-schema.ts";
import { resolvePropertyEntries } from "./output-schema.ts";
import { extractTemplatePaths } from "./templates.ts";
import { listInputValues } from "@clanki/contracts/automations/tool-input";
import type {
  AutomationDefinition,
  AutomationStep,
  ForEach,
} from "@clanki/contracts/automations/types";
import type { RowValues } from "@clanki/contracts/ontology/types";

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

const EACH_FIELDS: Record<string, FieldKind> = { entity: "leaf", rowId: "leaf", row: "record" };

const OUTPUT_FIELDS = {
  start_task: ["taskId", "skipped"],
  insert_row: ["row", "created", "skipped"],
  update_row: ["row", "updated", "skipped"],
  upsert_row: ["row", "created", "skipped"],
  webhook: ["status", "body", "skipped"],
  send_notification: ["phones", "skipped"],
  call_tool: ["output", "text", "skipped"],
  use_website: ["isFound", "problem", "address", "title", "text", "skipped"],
};

const refuse = (message: string) => Effect.fail(new InvalidAutomation(message));

const validateFieldPath = Effect.fnUntraced(function* (
  root: "trigger" | "each",
  fields: Record<string, FieldKind>,
  [first, ...rest]: string[],
  location: string,
) {
  if (first === undefined) {
    return yield* refuse(`Reference to ${root} must include a field in ${location}`);
  }

  const fieldKind = Object.hasOwn(fields, first) ? fields[first] : undefined;
  if (fieldKind === undefined) {
    return yield* refuse(`Unknown ${root} field "${first}" in ${location}`);
  }

  if (fieldKind === "leaf" && rest.length > 0) {
    return yield* refuse(`Field "${first}" of ${root} is not an object in ${location}`);
  }
});

const validateEachPath = Effect.fnUntraced(function* (
  forEach: ForEach | undefined,
  columns: readonly string[],
  segments: string[],
  location: string,
) {
  if (!forEach) {
    return yield* refuse(`There is no each without forEach, in ${location}`);
  }
  yield* validateFieldPath("each", EACH_FIELDS, segments, location);
  const [, column] = segments;
  if (column !== undefined && columns.length > 0 && !columns.includes(column)) {
    return yield* refuse(`Unknown column "${column}" of "${forEach.entity}" in ${location}`);
  }
});

const validateStepOutputPath = Effect.fnUntraced(function* (
  step: AutomationStep,
  [first, ...rest]: string[],
  location: string,
  tools: StepTools,
) {
  if (first === undefined) {
    return;
  }

  const fields =
    step.type === "run_agent"
      ? Object.keys(resolvePropertyEntries(step.outputSchema).properties)
      : OUTPUT_FIELDS[step.type];
  if (!fields.includes(first)) {
    return yield* refuse(`Unknown output field "${first}" on step "${step.key}" in ${location}`);
  }

  if (step.type === "call_tool" && first === "output") {
    const schema = tools.get(step.key)?.output ?? {};
    return readJsonSchema(schema).findTypes(rest) === "nothing"
      ? yield* refuse(
          `The tool of step "${step.key}" does not answer with "${rest.join(".")}" in ${location}`,
        )
      : undefined;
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
  { steps, trigger, forEach }: AutomationDefinition,
  location: string,
  tools: StepTools,
  eachColumns: readonly string[],
) {
  const segments = path.split(".").filter(Boolean);

  if (segments.length === 0) {
    return yield* refuse(`Reference path cannot be empty in ${location}`);
  }

  const [root, ...rest] = segments;

  if (root === "trigger") {
    const fields = trigger.type === "schedule" ? SCHEDULE_TRIGGER_FIELDS : ROW_TRIGGER_FIELDS;
    yield* validateFieldPath(root, fields, rest, location);
    return;
  }

  if (root === "each") {
    yield* validateEachPath(forEach, eachColumns, rest, location);
    return;
  }

  if (root !== "steps") {
    return yield* refuse(`Reference path must start with trigger., each. or steps. in ${location}`);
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

  yield* validateStepOutputPath(referencedStep, rest.slice(1), location, tools);
});

function collectTemplateReferences(value: string, location: string, references: Reference[]): void {
  for (const path of extractTemplatePaths(value)) {
    references.push({ path, location });
  }
}

function collectRecordTemplateReferences(
  record: RowValues,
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
    case "start_task":
      collectTemplateReferences(step.brief, `brief on step "${step.key}"`, references);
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
    case "call_tool":
      for (const { name, value } of listInputValues(step.input)) {
        if (typeof value === "string") {
          collectTemplateReferences(value, `input "${name}" on step "${step.key}"`, references);
        }
      }
      break;
    case "use_website":
      collectTemplateReferences(step.address, `address on step "${step.key}"`, references);
      collectRecordTemplateReferences(step.values, `values on step "${step.key}"`, references);
      break;
    case "webhook":
      break;
  }
}

export const validateAutomationReferences = Effect.fnUntraced(function* (
  definition: AutomationDefinition,
  tools: StepTools,
  eachColumns: readonly string[],
) {
  for (const [stepIndex, step] of definition.steps.entries()) {
    const references: Reference[] = [];
    collectStepReferences(step, references);

    for (const reference of references) {
      yield* validateReferencePath(
        reference.path,
        stepIndex,
        definition,
        reference.location,
        tools,
        eachColumns,
      );
    }
  }
});
