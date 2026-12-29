import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatQuestionApi } from "@clanki/contracts/api/endpoints";

import { answerQuestion } from "#/lib/chats/index.ts";

export const chatQuestionRoute = defineRoute(chatQuestionApi, {
  POST: ({ userId, params, readBody }) =>
    Effect.gen(function* () {
      const reply = yield* readBody();
      yield* answerQuestion(params.chatId, userId, params.questionId, reply);
      return { answered: true };
    }),
});
