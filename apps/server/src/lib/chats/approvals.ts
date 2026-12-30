import * as Effect from "effect/Effect";

import type { ServerTool } from "#/lib/agent-tools/define.ts";
import type { ToolCallDecision } from "@clanki/contracts/chats/types";
import { AppError } from "@clanki/contracts/errors";

import { getRequests } from "./activity.ts";
import { findChatRow } from "./store.ts";
import { type Turn, Turns } from "./turns.ts";

class ApprovalRefused extends AppError {
  readonly _tag = "ApprovalRefused";

  constructor(options?: ErrorOptions) {
    super("This is not waiting for your approval any more.", "approval_refused", 409, options);
  }
}

class AlwaysRefused extends AppError {
  readonly _tag = "AlwaysRefused";

  constructor() {
    super("Clanki always asks for this.", "always_refused", 400);
  }
}

export const decideToolCall = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  callId: string,
  decision: ToolCallDecision,
) {
  const { running } = yield* Turns;
  yield* findChatRow(chatId, userId);
  const turn = running.get(chatId) ?? (yield* Effect.fail(new ApprovalRefused()));
  const allowAlways = findCallTool(turn, callId)?.allowAlways;
  if (decision === "always" && !allowAlways) {
    return yield* Effect.fail(new AlwaysRefused());
  }
  yield* turn.session
    .decide(callId, decision !== "deny")
    .pipe(
      Effect.catchTag("CallNotWaiting", (error) =>
        Effect.fail(new ApprovalRefused({ cause: error })),
      ),
    );
  if (decision === "always" && allowAlways) {
    yield* allowAlways;
    yield* approveAllowedCalls;
  }
});

function findCallTool({ answer: { parts }, tools }: Turn, callId: string): ServerTool | undefined {
  const call = parts.find((part) => part.type === "tool-call" && part.id === callId);
  return call?.type === "tool-call" ? tools.get(call.name) : undefined;
}

/** The other calls, in any chat, that wait for what the user now always allows. */
const approveAllowedCalls = Effect.gen(function* () {
  const { running } = yield* Turns;
  for (const turn of running.values()) {
    for (const { id, state } of getRequests(turn)) {
      const needsApproval = findCallTool(turn, id)?.needsApproval;
      if (state === "waiting" && Effect.isEffect(needsApproval) && !(yield* needsApproval)) {
        // The user can have decided on it, or stopped it, meanwhile.
        yield* turn.session
          .decide(id, true)
          .pipe(Effect.catchTag("CallNotWaiting", () => Effect.void));
      }
    }
  }
});
