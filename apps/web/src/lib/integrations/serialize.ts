export {
  jsonRecordSchema,
  parseJsonRecord,
  parseUnknown,
  parseUnknownOrNull,
} from "#/lib/zod/json.ts";

export function stringifyJson(value: unknown): string {
  return JSON.stringify(value);
}
