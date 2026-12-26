export class AppError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.status = status;
    this.name = "AppError";
  }
}

export function isAppError(error: unknown): error is AppError {
  return error instanceof AppError;
}

/** Receives errors that are not passed on to a caller. The server decides where they go. */
export type ReportError = (error: unknown, context?: Record<string, unknown>) => void;

/** Code of the `AppError` for AI features without a provider. */
export const AI_NOT_CONFIGURED = "ai_not_configured";

/** An error of an AI provider that trying again does not fix. */
export class AiPermanentError extends Error {}
