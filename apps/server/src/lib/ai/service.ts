import { createProvider, isProviderName } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { getConfig } from "#/config/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { AiNotConfigured, ProviderNotFound } from "./errors.ts";
import { type AiPurpose, loadAiSettings } from "./settings.ts";

/** Of a name from a request or the database, which this version may not know. */
export const requireProviderName = (name: string) =>
  isProviderName(name) ? Effect.succeed(name) : Effect.fail(new ProviderNotFound(name));

/** The one that the user chose. */
export const chosenProvider = Effect.flatMap(loadAiSettings, ({ provider }) =>
  provider ? Effect.succeed(provider) : Effect.fail(new AiNotConfigured()),
);

export const getProvider = Effect.fnUntraced(function* (name: string) {
  const provider = yield* requireProviderName(name);
  const { dataDir, clankiHome } = getConfig();
  return createProvider(provider, {
    dataDirectory: dataDir,
    clankiHome,
    onError: (error) => captureUnexpectedError(error, { source: "ai_provider", provider }),
  });
});

/** The model that the user chose, in the form that `openSession()` and `generate()` take. */
export const modelOption = (name: string, purpose: AiPurpose) =>
  Effect.map(loadAiSettings, ({ models }) => {
    const model = models[name]?.[purpose];
    return model ? { model } : {};
  });
