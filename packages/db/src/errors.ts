import { DrizzleQueryError } from "drizzle-orm/errors";

export function withoutStatementValues(text: string): string {
  return text.replace(/(Failed query: .*?)\nparams: .*/s, "$1");
}

/**
 * Drizzle puts the values of a failed statement in its error, and they can be mail or chats. Call
 * this before an error is stored, logged or reported. It changes the error itself.
 */
export function removeStatementValues(thing: unknown, seen = new Set<unknown>()): void {
  if (typeof thing !== "object" || thing === null || seen.has(thing)) {
    return;
  }
  seen.add(thing);

  if (!(thing instanceof Error)) {
    for (const part of Object.values(thing)) {
      removeStatementValues(part, seen);
    }
    return;
  }

  const { message, stack } = thing;
  const cleaned = withoutStatementValues(message);
  if (cleaned !== message) {
    thing.message = cleaned;
    if (stack !== undefined) {
      thing.stack = withoutStatementValues(stack.replace(message, () => cleaned));
    }
  }
  if (thing instanceof DrizzleQueryError) {
    thing.params = [];
  }
  removeStatementValues(thing.cause, seen);
  if (thing instanceof AggregateError) {
    removeStatementValues(thing.errors, seen);
  }
}
