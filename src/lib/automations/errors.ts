import { AppError } from "#/lib/errors.ts";

export class AutomationError extends AppError {
  constructor(message: string, code: string, status: number) {
    super(message, code, status);
    this.name = "AutomationError";
  }
}

export function isAutomationError(error: unknown): error is AutomationError {
  return error instanceof AutomationError;
}
