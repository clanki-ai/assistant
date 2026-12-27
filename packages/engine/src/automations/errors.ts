import { AppError } from "@clanki/contracts/errors";

export class InvalidAutomation extends AppError {
  readonly _tag = "InvalidAutomation";

  constructor(message: string) {
    super(message, "validation_error", 400);
  }
}

export class StepFailed extends Error {
  readonly _tag = "StepFailed";
}
