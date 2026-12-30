import * as Effect from "effect/Effect";

import { isForUser } from "@clanki/contracts/chats/silence";
import { AppError } from "@clanki/contracts/errors";

import { type TurnChat, Turns } from "./turns.ts";

class SilenceRefused extends AppError {
  readonly _tag = "SilenceRefused";

  constructor() {
    super(
      "You cannot stay silent now: the user wrote something, or you asked, offered or started something in this answer. Write your answer.",
      "silence_refused",
      409,
    );
  }
}

export const staySilent = Effect.fnUntraced(function* ({ id }: TurnChat) {
  const { running } = yield* Turns;
  const turn = running.get(id);
  if (!turn || turn.mustAnswer || turn.answer.parts.some(isForUser)) {
    return yield* Effect.fail(new SilenceRefused());
  }
  return "The user sees nothing of this answer. End it now, without any text.";
});
