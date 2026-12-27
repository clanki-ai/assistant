import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";

import { recordOf } from "./schema.ts";

export const jsonRecordSchema = recordOf(Schema.Unknown);

/** Not for a schema that takes null itself. */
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

/** Names each field that is wrong. */
export function describeIssues(issue: SchemaIssue.Issue): string {
  const { issues } = SchemaIssue.makeFormatterStandardSchemaV1()(issue);
  return issues
    .map(({ path = [], message }) =>
      path.length === 0 ? message : `${path.map(String).join(".")}: ${message}`,
    )
    .join("; ");
}
