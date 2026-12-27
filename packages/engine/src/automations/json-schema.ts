import { isDeepStrictEqual } from "node:util";

import { isObject } from "effect/Predicate";

export type JsonType = "null" | "boolean" | "integer" | "number" | "string" | "array" | "object";

/** Stands for a value that is known only when the automation runs. */
export class LaterValue {
  readonly source: string;
  /** Null when nothing tells. */
  readonly types: ReadonlySet<JsonType> | null;

  constructor(source: string, types: ReadonlySet<JsonType> | null) {
    this.source = source;
    this.types = types;
  }
}

const TYPES: Record<string, JsonType> = {
  null: "null",
  boolean: "boolean",
  integer: "integer",
  number: "number",
  string: "string",
  array: "array",
  object: "object",
};

function typeOfValue(value: unknown): JsonType | undefined {
  if (value === null) {
    return "null";
  }
  if (Array.isArray(value)) {
    return "array";
  }
  return Number.isInteger(value) ? "integer" : TYPES[typeof value];
}

function readTypes({ type }: Record<string, unknown>): JsonType[] | null {
  const names: unknown[] = Array.isArray(type) ? type : [type];
  const types = names.flatMap((name) => (typeof name === "string" ? (TYPES[name] ?? []) : []));
  return types.length > 0 ? types : null;
}

function accepts(allowed: readonly JsonType[], value: unknown): boolean {
  if (value instanceof LaterValue) {
    // Some numbers are whole.
    const canBe = allowed.includes("integer") ? [...allowed, "number"] : allowed;
    return (
      !value.types ||
      [...value.types].some(
        (type) => canBe.includes(type) || (type === "integer" && canBe.includes("number")),
      )
    );
  }
  const type = typeOfValue(value);
  return (
    type !== undefined &&
    (allowed.includes(type) || (type === "integer" && allowed.includes("number")))
  );
}

function describeValue(value: unknown): string {
  if (!(value instanceof LaterValue)) {
    return typeOfValue(value) ?? typeof value;
  }
  return `${value.source}, which is ${[...(value.types ?? [])].join(" or ")}`;
}

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const own = (record: unknown, key: string): unknown =>
  isObject(record) && Object.hasOwn(record, key) ? record[key] : undefined;

/** The schema comes from others, and can refer to itself without an end. */
const MAX_VISITS = 20_000;
const MAX_DEPTH = 100;

/**
 * Reads the parts of JSON Schema that say which fields there are and of what type. It ignores the
 * rest, such as `pattern`, and never compiles or runs anything that the schema holds.
 */
export function readJsonSchema(root: Record<string, unknown>) {
  let visits = 0;
  const isTooMuch = (depth: number) => {
    visits += 1;
    return depth > MAX_DEPTH || visits > MAX_VISITS;
  };

  /** Undefined for a reference to something else than a part of the same schema. */
  const follow = (reference: string): unknown => {
    const [start, ...keys] = reference.split("/");
    let found: unknown = start === "#" ? root : undefined;
    for (const key of keys) {
      found = Array.isArray(found)
        ? found[Number(key)]
        : own(found, key.replaceAll("~1", "/").replaceAll("~0", "~"));
    }
    return found;
  };

  function findInObject(
    value: Record<string, unknown>,
    schema: Record<string, unknown>,
    path: string,
    depth: number,
  ): string | null {
    const missing = listOf(schema.required).find(
      (key) => typeof key === "string" && !Object.hasOwn(value, key),
    );
    if (typeof missing === "string") {
      return `${path}.${missing} is missing`;
    }
    for (const [key, item] of Object.entries(value)) {
      const property = own(schema.properties, key);
      const isOther = property === undefined && !isObject(schema.patternProperties);
      const problem = findProblem(
        item,
        isOther ? schema.additionalProperties : property,
        `${path}.${key}`,
        depth + 1,
      );
      if (problem !== null) {
        return problem;
      }
    }
    return null;
  }

  /** Text about the first thing that does not match, or null. */
  function findProblem(
    value: unknown,
    schema: unknown,
    path: string,
    depth: number,
  ): string | null {
    if (schema === false) {
      return `${path} does not exist`;
    }
    if (!isObject(schema) || isTooMuch(depth)) {
      return null;
    }

    const types = readTypes(schema);
    if (types && !accepts(types, value)) {
      return `${path} must be ${types.join(" or ")}, not ${describeValue(value)}`;
    }
    if (!(value instanceof LaterValue)) {
      const choices = Object.hasOwn(schema, "const") ? [schema.const] : schema.enum;
      if (Array.isArray(choices) && !choices.some((choice) => isDeepStrictEqual(choice, value))) {
        return `${path} must be one of ${JSON.stringify(choices)}`;
      }
    }

    const parts = [
      ...(typeof schema.$ref === "string" ? [follow(schema.$ref)] : []),
      ...listOf(schema.allOf),
    ];
    for (const part of parts) {
      const problem = findProblem(value, part, path, depth + 1);
      if (problem !== null) {
        return problem;
      }
    }
    for (const forms of [listOf(schema.anyOf), listOf(schema.oneOf)]) {
      const problems = forms.map((form) => findProblem(value, form, path, depth + 1));
      if (problems.length > 0 && !problems.includes(null)) {
        // Often the other form is only `null`, which nobody meant.
        const meant = problems.filter((_, index) => own(forms[index], "type") !== "null");
        return meant.length === 1 && meant[0] ? meant[0] : `${path} has none of the allowed forms`;
      }
    }

    if (Array.isArray(value) && isObject(schema.items) && schema.prefixItems === undefined) {
      for (const [index, item] of value.entries()) {
        const problem = findProblem(item, schema.items, `${path}.${index}`, depth + 1);
        if (problem !== null) {
          return problem;
        }
      }
    }
    return isObject(value) && !(value instanceof LaterValue)
      ? findInObject(value, schema, path, depth)
      : null;
  }

  function findTypes(schema: unknown, keys: readonly string[], depth: number): FoundTypes {
    if (schema === false) {
      return "nothing";
    }
    if (!isObject(schema) || isTooMuch(depth)) {
      return "unknown";
    }
    const parts = [
      ...(typeof schema.$ref === "string" ? [follow(schema.$ref)] : []),
      ...listOf(schema.allOf),
      ...listOf(schema.anyOf),
      ...listOf(schema.oneOf),
    ].map((part) => findTypes(part, keys, depth + 1));

    const [key, ...rest] = keys;
    if (key === undefined) {
      const types = readTypes(schema);
      const choices = Object.hasOwn(schema, "const") ? [schema.const] : listOf(schema.enum);
      if (types || choices.length > 0) {
        return new Set(types ?? choices.flatMap((choice) => typeOfValue(choice) ?? []));
      }
      return parts.length > 0 ? join(parts) : "unknown";
    }

    const property = own(schema.properties, key);
    if (property !== undefined) {
      return findTypes(property, rest, depth + 1);
    }
    const found = parts.length > 0 ? join(parts) : "nothing";
    if (found !== "nothing") {
      return found;
    }
    const types = readTypes(schema);
    if (/^\d+$/.test(key) && (types?.includes("array") ?? schema.items !== undefined)) {
      return findTypes(schema.items, rest, depth + 1);
    }
    if (types && !types.includes("object")) {
      return "nothing";
    }
    if (schema.additionalProperties !== undefined) {
      return findTypes(schema.additionalProperties, rest, depth + 1);
    }
    const isOpen =
      parts.length === 0 && (!isObject(schema.properties) || isObject(schema.patternProperties));
    return isOpen ? "unknown" : "nothing";
  }

  return {
    findProblem: (value: unknown, path: string) => {
      visits = 0;
      return findProblem(value, root, path, 0);
    },
    /**
     * What can be at a place in a value. A field that the schema does not name counts as `nothing`,
     * although JSON Schema allows it, because it is most likely a typing error.
     */
    findTypes: (keys: readonly string[]) => {
      visits = 0;
      return findTypes(root, keys, 0);
    },
  };
}

export type FoundTypes = ReadonlySet<JsonType> | "unknown" | "nothing";

function join(found: FoundTypes[]): FoundTypes {
  if (found.includes("unknown")) {
    return "unknown";
  }
  const types = found.flatMap((one) => (typeof one === "string" ? [] : [...one]));
  return types.length > 0 ? new Set(types) : "nothing";
}
