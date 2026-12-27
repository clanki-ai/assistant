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

export type ReportError = (error: unknown, context?: Record<string, unknown>) => void;

export const AI_NOT_CONFIGURED = "ai_not_configured";

export class AiPermanentError extends Error {}
