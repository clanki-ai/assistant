import { AppError } from "@clanki/contracts/errors";

export class AutomationError extends AppError {
  constructor(message: string, code: string, status: number) {
    super(message, code, status);
    this.name = "AutomationError";
  }
}
