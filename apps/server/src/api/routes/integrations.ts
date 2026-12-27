import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { integrationsApi } from "@clanki/contracts/api/endpoints";

import { runAuthenticatedApiEffect } from "#/lib/api/effect.ts";
import { apiSuccess } from "#/lib/api/response.ts";
import { listIntegrations, requireIntegration } from "@clanki/integrations/integrations";
import { connectMailbox } from "@clanki/integrations/mail/mail-sync";

const MAX_BODY_BYTES = 10_000;

const untilAborted = (signal: AbortSignal) =>
  Effect.callback<never>((resume) => {
    const interrupt = () => resume(Effect.interrupt);
    if (signal.aborted) {
      interrupt();
      return;
    }
    signal.addEventListener("abort", interrupt);
    return Effect.sync(() => signal.removeEventListener("abort", interrupt));
  });

export const integrationsRoute = defineRoute(integrationsApi, {
  GET: async ({ request }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.map(listIntegrations(userId), (integrations) => apiSuccess(integrations)),
    ),
  /** Stops trying when the sender leaves, because nobody learns then that it is connected. */
  POST: async ({ request, readBody }) =>
    runAuthenticatedApiEffect(request, (userId) =>
      Effect.gen(function* () {
        const input = yield* readBody(MAX_BODY_BYTES);
        const id = yield* Effect.raceFirst(
          connectMailbox(userId, input),
          untilAborted(request.signal),
        );
        return apiSuccess(yield* requireIntegration(id, userId), 201);
      }),
    ),
});
