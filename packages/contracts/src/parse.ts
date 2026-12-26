import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { recordOf } from "./schema.ts";

export const jsonRecordSchema = recordOf(Schema.Unknown);

/** Null when the value does not match. Not for a schema that takes null itself. */
export function parseOrNull<T>(schema: Schema.Decoder<T>, value: unknown): T | null {
  return Option.getOrNull(Schema.decodeUnknownOption(schema)(value));
}

export function parseUnknown<T>(schema: Schema.Decoder<T>, value: unknown, message: string): T {
  const result = Schema.decodeUnknownOption(schema)(value);
  if (Option.isNone(result)) {
    throw new Error(message);
  }
  return result.value;
}

export function parseJsonRecord(value: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return {};
  }
  return parseOrNull(jsonRecordSchema, parsed) ?? {};
}
