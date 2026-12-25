export class AppError extends Error {
  readonly code: string;
  readonly status: number;

  constructor(message: string, code: string, status: number) {
    super(message);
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
