import { AppError } from "@clanki/contracts/errors";
import type { ProviderSetup } from "@clanki/contracts/providers/status";

export class SignInRequired extends AppError {
  readonly _tag = "SignInRequired";

  constructor(message: string, options?: ErrorOptions) {
    super(message, "sign-in-required", 502, options);
  }
}

export class ProviderUnavailable extends AppError {
  readonly _tag = "ProviderUnavailable";
  /** What Clanki can do about it, when the owner asks. */
  readonly setup: ProviderSetup | undefined;

  constructor(
    message: string,
    { setup, ...options }: ErrorOptions & { setup?: ProviderSetup } = {},
  ) {
    super(message, "unavailable", 502, options);
    this.setup = setup;
  }
}

export class ContainmentBroken extends AppError {
  readonly _tag = "ContainmentBroken";

  constructor(message: string) {
    super(message, "containment", 502);
  }
}

export class SessionLost extends AppError {
  readonly _tag = "SessionLost";

  constructor(message: string) {
    super(message, "session-lost", 409);
  }
}

export class SessionBusy extends AppError {
  readonly _tag = "SessionBusy";

  constructor() {
    super("The assistant is still working on the previous message.", "busy", 409);
  }
}

export class CallNotWaiting extends AppError {
  readonly _tag = "CallNotWaiting";

  constructor() {
    super("This call is not waiting for approval.", "approval-refused", 409);
  }
}

export class QuestionNotOpen extends AppError {
  readonly _tag = "QuestionNotOpen";

  constructor() {
    super("This question is not waiting for an answer.", "question_not_open", 409);
  }
}

export class AnswerRefused extends AppError {
  readonly _tag = "AnswerRefused";

  constructor() {
    super("The answer does not fit the question.", "answer_refused", 400);
  }
}

/** The message is for the user. The vendor's own text goes only in `cause`, for the log. */
export class ProviderFailed extends AppError {
  readonly _tag = "ProviderFailed";

  constructor(message: string, options?: ErrorOptions) {
    super(message, "failed", 502, options);
  }
}

/** The apps show the time, because only they know the time zone of the user. */
export class LimitReached extends AppError {
  readonly _tag = "LimitReached";
  readonly resetsAt: Date | undefined;

  constructor(vendor: string, resetsAt?: Date) {
    super(`Your ${vendor} plan reached its usage limit.`, "limit-reached", 429);
    this.resetsAt = resetsAt;
  }
}

export class StepLimitReached extends AppError {
  readonly _tag = "StepLimitReached";

  constructor(vendor: string) {
    super(
      `${vendor} stopped before it was done, because this took too many steps.`,
      "step-limit-reached",
      502,
    );
  }
}

export class OutcomeNotSaved extends AppError {
  readonly _tag = "OutcomeNotSaved";

  constructor() {
    super("The outcome of a tool call could not be saved in time.", "failed", 500);
  }
}

export type AiError =
  | SignInRequired
  | ProviderUnavailable
  | ContainmentBroken
  | SessionLost
  | SessionBusy
  | CallNotWaiting
  | ProviderFailed
  | LimitReached
  | StepLimitReached
  | OutcomeNotSaved;

export class TurnEnded extends AppError {
  readonly _tag = "TurnEnded";

  constructor(options: ErrorOptions) {
    super("This turn was aborted.", "turn_ended", 409, options);
  }
}

/** The message goes to the model. */
export class CallRefused extends AppError {
  readonly _tag = "CallRefused";

  constructor(message: string) {
    super(message, "call_refused", 409);
  }
}

/** The user said no, which is no failure. The message goes to the model. */
export class CallDeclined extends AppError {
  readonly _tag = "CallDeclined";

  constructor() {
    super(
      "The user said no to this call, so it was not done. This is their decision and not a failure: do not try it again, change it or reach the same another way.",
      "call_declined",
      409,
    );
  }
}

/** The message goes to the model. */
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
