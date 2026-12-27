import { createProvider, isProviderName } from "@clanki/providers";
import * as Effect from "effect/Effect";

import type { AiPurpose } from "@clanki/contracts/api/schemas";
import type { ModelChoice } from "@clanki/contracts/providers/model";

import { getConfig } from "#/config/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { AiNotConfigured, ProviderNotFound } from "./errors.ts";
import { loadAiSettings } from "./settings.ts";

export const requireProviderName = (name: string) =>
  isProviderName(name) ? Effect.succeed(name) : Effect.fail(new ProviderNotFound(name));

export const requireModelChoice = ({ provider, model }: ModelChoice) =>
  Effect.map(requireProviderName(provider), (name) => ({ provider: name, model }));

export const getChosenModel = (purpose: AiPurpose) =>
  Effect.flatMap(loadAiSettings, ({ [purpose]: choice }) =>
    choice ? Effect.succeed(choice) : Effect.fail(new AiNotConfigured(purpose)),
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
