import * as Effect from "effect/Effect";

import { requireProviderName } from "#/lib/ai/service.ts";
import type { ChatMessage } from "@clanki/contracts/chats/types";
import { AppError } from "@clanki/contracts/errors";
import type { ModelChoice } from "@clanki/contracts/providers/model";

import { announceHistory } from "./announce.ts";
import { type ChatRow, findChatRow, saveModelChoice } from "./store.ts";
import { alone } from "./turns.ts";

class TaskKeepsProvider extends AppError {
  readonly _tag = "TaskKeepsProvider";

  constructor() {
    super("A background task cannot move to another AI", "task_keeps_provider", 409);
  }
}

/** From the next message of the user on. */
export const changeChatModel = Effect.fnUntraced(function* (
  chatId: string,
  userId: string,
  choice: ModelChoice,
) {
  yield* requireProviderName(choice.provider);
  const change = Effect.gen(function* () {
    const chat = yield* findChatRow(chatId, userId);
    if (chat.parentId !== null && choice.provider !== chat.provider) {
      return yield* Effect.fail(new TaskKeepsProvider());
    }
    yield* saveModelChoice(chatId, choice);
    yield* announceHistory(chat);
  });
  // An answer that starts takes the choice that it read.
  yield* alone(chatId, change);
});

/**
 * With another provider, the conversation there is always a new one. An older one would miss what was
 * said in between.
 */
export function applyChoice(chat: ChatRow, history: readonly ChatMessage[]): ChatRow {
  if (chat.nextProvider === null) {
    return chat;
  }
  const chosen: ChatRow = {
    ...chat,
    provider: chat.nextProvider,
    model: chat.nextModel,
    nextProvider: null,
    nextModel: null,
  };
  return chosen.provider === chat.provider || history.length === 0
    ? chosen
    : {
        ...chosen,
        sessionId: crypto.randomUUID(),
        isSaved: false,
        needsHandover: true,
        notesHash: null,
      };
}
