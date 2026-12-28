import * as Data from "effect/Data";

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

/** The one that is older, and has to be updated. */
export type OlderSide = "server" | "app";

const HOW_TO_UPDATE: Record<OlderSide, string> = {
  server: "Clanki on your computer is older than this app. Update it there, and try again.",
  app: "This app is older than Clanki on your computer. Update this app, and try again.",
};

/** Through a relay, an app and a server with another encrypted channel cannot say anything at all. */
export class OtherVersion extends Data.TaggedError("OtherVersion")<{
  readonly older: OlderSide;
  readonly message: string;
}> {
  constructor(older: OlderSide) {
    super({ older, message: HOW_TO_UPDATE[older] });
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

export type ClientError =
  | Unreachable
  | Refused
  | Unreadable
  | OtherVersion
  | SessionEnded
  | Unexpected;

export function isClientError(error: unknown): error is ClientError {
  return (
    error instanceof Unreachable ||
    error instanceof Refused ||
    error instanceof Unreadable ||
    error instanceof OtherVersion ||
    error instanceof SessionEnded ||
    error instanceof Unexpected
  );
}
