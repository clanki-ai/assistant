import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { chatQuestionApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { answerQuestion } from "#/lib/chats/turns.ts";

export const chatQuestionRoute = defineRoute(chatQuestionApi, {
  POST: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const reply = yield* readBody();
        yield* answerQuestion(params.chatId, userId, params.questionId, reply);
        return apiSuccess({ answered: true });
      }),
    ),
});
