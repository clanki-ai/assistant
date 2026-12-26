import { DrizzleQueryError } from "drizzle-orm/errors";

/** Cuts the values off the message of a failed statement, also where another message quotes it. */
export function withoutStatementValues(text: string): string {
  return text.replace(/(Failed query: .*?)\nparams: .*/s, "$1");
}

/**
 * Drizzle puts the values of a failed statement in its error, and they can be mail or chats. Call
 * this before an error is stored, logged or reported. It changes the error itself, so whoever gets
 * it later does not see the values either, and it follows causes, lists and plain details.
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
    // The stack starts with the message. The rest of it says where the statement was.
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
