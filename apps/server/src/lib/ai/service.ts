import { createProvider, isProviderName } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { getConfig } from "#/config/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { AiNotConfigured, ProviderNotFound } from "./errors.ts";
import { type AiPurpose, loadAiSettings } from "./settings.ts";

export const requireProviderName = (name: string) =>
  isProviderName(name) ? Effect.succeed(name) : Effect.fail(new ProviderNotFound(name));

export const chosenProvider = Effect.flatMap(loadAiSettings, ({ defaultProvider }) =>
  defaultProvider ? Effect.succeed(defaultProvider) : Effect.fail(new AiNotConfigured()),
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

export const modelOption = (name: string, purpose: AiPurpose) =>
  Effect.map(loadAiSettings, ({ providers }) => {
    const model = providers[name]?.models[purpose];
    return model ? { model } : {};
  });
