import * as Effect from "effect/Effect";
import { isObject } from "effect/Predicate";

import type {
  AutomationDefinition,
  AutomationStep,
  CallToolStep,
} from "@clanki/contracts/automations/types";
import type { ColumnType } from "@clanki/contracts/ontology/types";
import type { Db } from "@clanki/db/service";
import { getEntityColumns } from "@clanki/ontology/introspect";

import type { StepTools } from "./connected-tools.ts";
import { InvalidAutomation } from "./errors.ts";
import { type FoundTypes, type JsonType, LaterValue, readJsonSchema } from "./json-schema.ts";
import { toStructuredOutputJsonSchema } from "./output-schema.ts";
import { extractTemplatePaths, readOnlyTemplate } from "./templates.ts";

const COLUMN_TYPES: Record<ColumnType, JsonType> = {
  text: "string",
  integer: "integer",
  real: "number",
  boolean: "boolean",
  date: "string",
  datetime: "string",
};

const only = (type: JsonType): FoundTypes => new Set([type]);

const findRowTypes = Effect.fnUntraced(function* (entity: string, [column]: string[]) {
  if (column === undefined) {
    return only("object");
  }
  const columns = yield* getEntityColumns(entity);
  if (columns.length === 0) {
    // The entity may still have to be made.
    return "unknown";
  }
  const found = columns.find(({ name }) => name === column);
  return found ? only(COLUMN_TYPES[found.type]) : "nothing";
});

const findOutputTypes = Effect.fnUntraced(function* (
  step: AutomationStep,
  keys: string[],
  tools: StepTools,
) {
  const [field, ...rest] = keys;
  if (field === undefined) {
    return only("object");
  }
  if (step.type === "run_agent") {
    return readJsonSchema(toStructuredOutputJsonSchema(step.outputSchema)).findTypes(keys);
  }
  if (field === "skipped") {
    return only("boolean");
  }
  switch (step.type) {
    case "call_tool":
      return field === "text"
        ? only("string")
        : readJsonSchema(tools.get(step.key)?.output ?? {}).findTypes(rest);
    case "send_notification":
      return only("integer");
    case "start_task":
      return only("string");
    case "use_website":
      return only(field === "isFound" ? "boolean" : "string");
    case "webhook":
      return field === "status" ? only("integer") : "unknown";
    default:
      return field === "row" ? yield* findRowTypes(step.entity, rest) : only("boolean");
  }
});

const TRIGGER_TYPES: Record<string, FoundTypes> = {
  rowId: only("integer"),
  external: "unknown",
  source: only("object"),
};

/** The path must exist, apart from the columns of rows and what tools answer. */
const findReferenceTypes = Effect.fnUntraced(function* (
  path: string,
  { trigger, forEach, steps }: AutomationDefinition,
  tools: StepTools,
) {
  const [root, name = "", ...rest] = path.split(".").filter(Boolean);
  if (root === "steps") {
    const step = steps.find(({ key }) => key === name);
    return step ? yield* findOutputTypes(step, rest, tools) : "nothing";
  }
  const source = root === "each" ? forEach : trigger;
  if (name === "row" && source && "entity" in source) {
    return yield* findRowTypes(source.entity, rest);
  }
  return rest.length > 0 ? "unknown" : (TRIGGER_TYPES[name] ?? only("string"));
});

/** JSON Schema allows it, but most servers ignore it silently, so it is most likely a typing error. */
const findUnknownField = (
  input: Record<string, unknown>,
  { properties, additionalProperties, ...rest }: Record<string, unknown>,
) =>
  isObject(properties) &&
  additionalProperties === undefined &&
  !["$ref", "allOf", "anyOf", "oneOf", "patternProperties"].some((key) => Object.hasOwn(rest, key))
    ? Object.keys(input).find((key) => !Object.hasOwn(properties, key))
    : undefined;

/** Refuses input that can never be right. Whether it is right shows only when the step runs. */
export const validateToolInput = Effect.fnUntraced(function* (
  step: CallToolStep,
  definition: AutomationDefinition,
  tools: StepTools,
) {
  const refuse = (problem: string) =>
    Effect.fail(new InvalidAutomation(`Step "${step.key}" cannot call "${step.tool}": ${problem}`));
  const schemas = tools.get(step.key);
  if (!schemas) {
    return yield* refuse("no connected server with this id offers it");
  }

  const readText = Effect.fnUntraced(function* (text: string) {
    const found = new Map<string, FoundTypes>();
    for (const path of extractTemplatePaths(text)) {
      const types = yield* findReferenceTypes(path, definition, tools);
      if (types === "nothing") {
        return yield* refuse(`there is no {{${path}}}`);
      }
      found.set(path, types);
    }
    if (found.size === 0) {
      return text;
    }
    const whole = readOnlyTemplate(text);
    const types = whole === null ? only("string") : (found.get(whole) ?? "unknown");
    return new LaterValue(text, typeof types === "string" ? null : types);
  });

  const read = (value: unknown): Effect.Effect<unknown, InvalidAutomation, Db> => {
    if (typeof value === "string") {
      return readText(value);
    }
    if (Array.isArray(value)) {
      return Effect.forEach(value, read);
    }
    return isObject(value)
      ? Effect.all(
          Object.fromEntries(Object.entries(value).map(([key, item]) => [key, read(item)])),
        )
      : Effect.succeed(value);
  };

  const refusal = schemas.checkInput?.(step.input) ?? null;
  if (refusal !== null) {
    return yield* refuse(refusal);
  }
  const unknown = findUnknownField(step.input, schemas.input);
  if (unknown !== undefined) {
    return yield* refuse(`input.${unknown} does not exist`);
  }
  const problem = readJsonSchema(schemas.input).findProblem(yield* read(step.input), "input");
  if (problem !== null) {
    return yield* refuse(problem);
  }
});
