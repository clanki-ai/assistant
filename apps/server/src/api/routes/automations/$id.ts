import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { automationApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { requirePositiveIntParam } from "#/lib/api/params.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { attempt } from "@clanki/contracts/effect";
import {
  deleteAutomation,
  requireAutomation,
  updateAutomation,
} from "@clanki/engine/automations/registry";

const requireId = (raw: string) => attempt(() => requirePositiveIntParam(raw, "automation id"));

export const automationRoute = defineRoute(automationApi, {
  GET: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requireId(params.id);
        return apiSuccess(yield* requireAutomation(id, userId));
      }),
    ),
  PATCH: async ({ request, params, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requireId(params.id);
        const body = yield* attempt(() => readBody());
        return apiSuccess(yield* updateAutomation(id, userId, body));
      }),
    ),
  DELETE: async ({ request, params }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const id = yield* requireId(params.id);
        yield* deleteAutomation(id, userId);
        return apiSuccess({ deleted: true });
      }),
    ),
});
