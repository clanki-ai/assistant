import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { checkAnswerApi } from "@clanki/contracts/api/endpoints";

import { checkAnswer } from "#/lib/ai/check.ts";
import { untilStopped } from "#/lib/ai/requests.ts";

export const checkAnswerRoute = defineRoute(checkAnswerApi, {
  POST: ({ params }) =>
    Effect.map(untilStopped(checkAnswer(params.provider)), (problem) => ({ problem })),
});
