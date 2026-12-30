import { createProvider, isProviderName } from "@clanki/providers";
import * as Effect from "effect/Effect";

import type { ModelChoice } from "@clanki/contracts/providers/model";

import { getConfig } from "#/config/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { AiNotConfigured, ProviderNotFound } from "./errors.ts";
import { loadAiSettings } from "./settings.ts";

export const requireProviderName = (name: string) =>
  isProviderName(name) ? Effect.succeed(name) : Effect.fail(new ProviderNotFound(name));

export const requireModelChoice = ({ provider, model }: ModelChoice) =>
  Effect.map(requireProviderName(provider), (name) => ({ provider: name, model }));

export const getModelForNewThread = Effect.flatMap(loadAiSettings, ({ chat }) =>
  chat ? Effect.succeed(chat) : Effect.fail(new AiNotConfigured()),
);

export const getProvider = Effect.fnUntraced(function* (name: string) {
  const provider = yield* requireProviderName(name);
  const { dataDir, clankiHome, claudeConfigDir } = getConfig();
  return createProvider(provider, {
    dataDirectory: dataDir,
    clankiHome,
    claudeConfigDirectory: claudeConfigDir,
    onError: (error) => captureUnexpectedError(error, { source: "ai_provider", provider }),
  });
});
