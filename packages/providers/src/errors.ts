export type AiErrorCode =
  /** The user has to sign in to the vendor, again or for the first time. */
  | "sign-in-required"
  /** The vendor's program is missing or too old on this machine. */
  | "unavailable"
  /** The agent stepped outside what the app allows it. */
  | "containment"
  /** The vendor no longer has the session, so its conversation cannot continue. */
  | "session-lost"
  /** The session is still working on the previous message. */
  | "busy"
  /** An approval for a call that is not waiting for one. */
  | "approval-refused"
  | "failed";

export class AiError extends Error {
  override readonly name = "AiError";
  readonly code: AiErrorCode;

  constructor(code: AiErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

/** The message is for the user, so the text of an unexpected error is only in `cause`, for the log. */
export function toAiError(error: unknown): AiError {
  if (error instanceof AiError) {
    return error;
  }
  return new AiError("failed", "Something went wrong with the AI provider on the server.", {
    cause: error,
  });
}

export function foreignToolError(vendor: string, tool: string): AiError {
  return new AiError(
    "containment",
    `${vendor} used a tool that this app did not give it (${tool}), so the answer was stopped.`,
  );
}
