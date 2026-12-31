import * as Data from "effect/Data";

/** For something that only a newer server can do. The app of a phone can be updated first. */
export const UPDATE_SERVER = "Update Clanki on the computer that runs it first.";

/** The only error that trying again can fix. */
export class Unreachable extends Data.TaggedError("Unreachable")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

export class Refused extends Data.TaggedError("Refused")<{
  readonly code: string;
  readonly message: string;
}> {}

export class Unreadable extends Data.TaggedError("Unreadable")<{ readonly message: string }> {
  constructor() {
    super({
      message: "This app cannot read the answer from Clanki. Check that both are up to date.",
    });
  }
}

export class SessionEnded extends Data.TaggedError("SessionEnded")<{ readonly message: string }> {
  constructor() {
    super({ message: "This device has no access to Clanki any more." });
  }
}

export class Unexpected extends Data.TaggedError("Unexpected")<{ readonly message: string }> {
  constructor() {
    super({ message: "Something went wrong in Clanki." });
  }
}

export type ClientError = Unreachable | Refused | Unreadable | SessionEnded | Unexpected;

/** Null when the alert of the other error says the same already. */
export const withoutRepeat = (error: ClientError | null, shown: ClientError | null) =>
  error?.message === shown?.message ? null : error;

export function isClientError(error: unknown): error is ClientError {
  return (
    error instanceof Unreachable ||
    error instanceof Refused ||
    error instanceof Unreadable ||
    error instanceof SessionEnded ||
    error instanceof Unexpected
  );
}
