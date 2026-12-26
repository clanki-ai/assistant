import * as Data from "effect/Data";

// Every way in which a request can fail. The message is for the user, and goes into an `ErrorAlert`.

/** The server did not answer, or the connection was lost. The only error that trying again can fix. */
export class Unreachable extends Data.TaggedError("Unreachable")<{
  readonly message: string;
  readonly cause?: unknown;
}> {}

/** The server refused, and says why. `code` is of the server, such as `chat_not_found`. */
export class Refused extends Data.TaggedError("Refused")<{
  readonly code: string;
  readonly message: string;
}> {}

/** The answer does not match its schema, or is not of the API, such as the error page of a proxy. */
export class Unreadable extends Data.TaggedError("Unreadable")<{ readonly message: string }> {
  constructor() {
    super({ message: "The server gave an answer that Clanki cannot read." });
  }
}

/** This device has no session, or no longer. The app then asks to sign in. */
export class SessionEnded extends Data.TaggedError("SessionEnded")<{ readonly message: string }> {
  constructor() {
    super({ message: "This device has no access to Clanki any more." });
  }
}

/** A mistake in our own code, which `reportError` of the platform got. */
export class Unexpected extends Data.TaggedError("Unexpected")<{ readonly message: string }> {
  constructor() {
    super({ message: "Something went wrong in Clanki." });
  }
}

export type ClientError = Unreachable | Refused | Unreadable | SessionEnded | Unexpected;

export function isClientError(error: unknown): error is ClientError {
  return (
    error instanceof Unreachable ||
    error instanceof Refused ||
    error instanceof Unreadable ||
    error instanceof SessionEnded ||
    error instanceof Unexpected
  );
}
