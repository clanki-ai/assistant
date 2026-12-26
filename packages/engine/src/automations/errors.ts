import { AppError } from "@clanki/contracts/errors";

/** The definition of an automation contradicts itself. */
export class InvalidAutomation extends AppError {
  readonly _tag = "InvalidAutomation";

  constructor(message: string) {
    super(message, "validation_error", 400);
  }
}

/** A step of a run did not work. Trying again can help. */
export class StepFailed extends Error {
  readonly _tag = "StepFailed";
}
