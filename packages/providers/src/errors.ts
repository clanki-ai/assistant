import { AppError } from "@clanki/contracts/errors";

/** Tells our errors from those of a vendor. Fail with one of the classes below. */
abstract class ProviderError extends AppError {}

/** The user has to sign in to the vendor, again or for the first time. */
export class SignInRequired extends ProviderError {
  readonly _tag = "SignInRequired";

  constructor(message: string, options?: ErrorOptions) {
    super(message, "sign-in-required", 502, options);
  }
}

/** The vendor's program is missing or too old on this machine. */
export class ProviderUnavailable extends ProviderError {
  readonly _tag = "ProviderUnavailable";

  constructor(message: string, options?: ErrorOptions) {
    super(message, "unavailable", 502, options);
  }
}

/** The agent stepped outside what the app allows it. */
export class ContainmentBroken extends ProviderError {
  readonly _tag = "ContainmentBroken";

  constructor(message: string) {
    super(message, "containment", 502);
  }
}

/** The vendor no longer has the session, so its conversation cannot continue. */
export class SessionLost extends ProviderError {
  readonly _tag = "SessionLost";

  constructor(message: string) {
    super(message, "session-lost", 409);
  }
}

/** The session is still working on the previous message. */
export class SessionBusy extends ProviderError {
  readonly _tag = "SessionBusy";

  constructor() {
    super("The assistant is still working on the previous message.", "busy", 409);
  }
}

/** An approval for a call that is not waiting for one. */
export class CallNotWaiting extends ProviderError {
  readonly _tag = "CallNotWaiting";

  constructor() {
    super("This call is not waiting for approval.", "approval-refused", 409);
  }
}

/**
 * Another failure that we can explain, such as a usage limit. The message is for the user, and the
 * vendor's own text is only in `cause`, for the log. What we cannot explain is a defect.
 */
export class ProviderFailed extends ProviderError {
  readonly _tag = "ProviderFailed";

  constructor(message: string, options?: ErrorOptions) {
    super(message, "failed", 502, options);
  }
}

/** A tool ran, but the store did not answer in time. */
export class OutcomeNotSaved extends ProviderError {
  readonly _tag = "OutcomeNotSaved";

  constructor() {
    super("The outcome of a tool call could not be saved in time.", "failed", 500);
  }
}

/** What can go wrong with an AI vendor. Tell them apart by `_tag`. */
export type AiError =
  | SignInRequired
  | ProviderUnavailable
  | ContainmentBroken
  | SessionLost
  | SessionBusy
  | CallNotWaiting
  | ProviderFailed
  | OutcomeNotSaved;

const isAiError = (error: unknown): error is AiError => error instanceof ProviderError;

export function toAiError(error: unknown): AiError {
  return isAiError(error)
    ? error
    : new ProviderFailed("Something went wrong with the AI provider on the server.", {
        cause: error,
      });
}

/** The turn is over, so nothing of it may go on. */
export class TurnEnded extends AppError {
  readonly _tag = "TurnEnded";

  constructor(options: ErrorOptions) {
    super("This turn was aborted.", "turn_ended", 409, options);
  }
}

/** A call that must not run. The message tells the model why. */
export class CallRefused extends AppError {
  readonly _tag = "CallRefused";

  constructor(message: string) {
    super(message, "call_refused", 409);
  }
}

/** A tool that could not do its work. The message tells the model why. */
export class ToolFailed extends AppError {
  readonly _tag = "ToolFailed";

  constructor(message: string, options?: ErrorOptions) {
    super(message, "tool_failed", 500, options);
  }
}

export function foreignToolError(vendor: string, tool: string): ContainmentBroken {
  return new ContainmentBroken(
    `${vendor} used a tool that this app did not give it (${tool}), so the answer was stopped.`,
  );
}
