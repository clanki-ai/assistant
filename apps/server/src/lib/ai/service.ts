import {
  createProvider,
  isProviderName,
  PROVIDER_NAMES,
  type ProviderName,
} from "@clanki/providers";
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

export const getProvider = Effect.fnUntraced(function* (name: string) {
  const provider = yield* requireProviderName(name);
  const { dataDir, clankiHome } = getConfig();
  return createProvider(provider, {
    dataDirectory: dataDir,
    clankiHome,
    onError: (error) => captureUnexpectedError(error, { source: "ai_provider", provider }),
  });
});

/**
 * The first AI that is signed in, with the model that its vendor advises for the plan of the owner.
 * Not saved, so that it follows what is signed in until the owner chooses.
 */
const findDefaultModel = Effect.gen(function* () {
  const checkStatus = Effect.fnUntraced(function* (name: ProviderName) {
    const { status } = yield* getProvider(name);
    return { name, state: (yield* status).state };
  });
  const found = yield* Effect.forEach(PROVIDER_NAMES, checkStatus, { concurrency: "unbounded" });
  const usable =
    found.find(({ state }) => state === "ready") ??
    // Such as a slow one, which can still answer. When it is signed out, its answer says so.
    found.find(({ state }) => state === "unknown");
  return usable ? { provider: usable.name, model: null } : null;
});

/** What the owner chose, or else the default. Null when no AI is signed in. */
export const findModelForNewThread = Effect.flatMap(loadAiSettings, ({ chat }) =>
  chat ? Effect.succeed(chat) : findDefaultModel,
);

export const getModelForNewThread = Effect.flatMap(findModelForNewThread, (choice) =>
  choice ? Effect.succeed(choice) : Effect.fail(new AiNotConfigured()),
);
