import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import {
  aiProvidersApi,
  aiSettingsApi,
  checkAnswerApi,
  installApi,
  modelsApi,
  signInApi,
  signInCodeApi,
  signOutApi,
  usageLimitsApi,
} from "@clanki/contracts/api/endpoints";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";
import type { ModelChoice } from "@clanki/contracts/providers/model";

import { defineQuery, invalidate, optimistic, preload, reload, show, update } from "../cache.ts";
import { allowTime, keepAsking, request } from "../request.ts";

const START_TIME = "1 minute";

/** Asking starts the program of every provider, so not each time that a chat opens. */
export const providersQuery = defineQuery(() => ({
  load: request(aiProvidersApi, "GET").pipe(allowTime(START_TIME)),
  staleAfter: "10 minutes",
  refreshOnReturn: false,
}));

export const modelsQuery = defineQuery((provider: string) => ({
  load: request(modelsApi, "GET", { params: { provider } }).pipe(allowTime(START_TIME)),
  staleAfter: "10 minutes",
}));

/** Every program that uses the plan changes them, and asking starts one of the vendor. */
export const limitsQuery = defineQuery((provider: string) => ({
  load: Effect.all({
    limits: request(usageLimitsApi, "GET", { params: { provider } }).pipe(allowTime(START_TIME)),
    loadedAt: Clock.currentTimeMillis,
  }),
  staleAfter: "1 minute",
}));

export const aiSettingsQuery = defineQuery(() => ({ load: request(aiSettingsApi, "GET") }));

export const findModelId = (
  { model }: ModelChoice,
  available: typeof modelsApi.endpoints.GET.data.Type | undefined,
) => model ?? available?.find(({ isDefault }) => isDefault)?.id;

export const getOfferedProviders = (
  providers: readonly ProviderInfo[],
  choice: ModelChoice | null,
  /** For a background task, which stays with the provider that it started with. */
  { isProviderFixed }: { isProviderFixed: boolean },
) =>
  providers.filter(
    ({ name, status }) =>
      name === choice?.provider || (!isProviderFixed && status.state === "ready"),
  );

/** Also the model for new threads, which is of an AI that is signed in until the owner chooses. */
export const checkProviders = Effect.andThen(
  invalidate(providersQuery()),
  invalidate(aiSettingsQuery()),
);
export const checkLimits = (provider: string) => invalidate(limitsQuery(provider));
export const chooseModelForNewChats = (chat: ModelChoice) =>
  optimistic(
    aiSettingsQuery(),
    (settings) => ({ ...settings, chat }),
    request(aiSettingsApi, "PATCH", { body: { chat } }),
  );

export const startSignIn = ({ provider, method }: { provider: string; method: string | null }) =>
  request(signInApi, "POST", { params: { provider }, body: { method } }).pipe(
    allowTime(START_TIME),
    // For a screen that opens again meanwhile.
    Effect.tap((signIn) =>
      update(providersQuery(), (providers) =>
        providers.map((current) => (current.name === provider ? { ...current, signIn } : current)),
      ),
    ),
  );

const waitForEndOfInstall = (provider: string) =>
  request(installApi, "GET", { params: { provider } }).pipe(allowTime("16 minutes"), keepAsking);

export const followInstall = (provider: string) =>
  waitForEndOfInstall(provider).pipe(
    Effect.tapError(() => checkProviders),
    Effect.andThen(checkProviders),
  );

/** Goes on with the sign-in, unless an earlier one still counts. Then the result is null. */
export const setUpProvider = (provider: string) =>
  Effect.gen(function* () {
    yield* request(installApi, "POST", { params: { provider } });
    yield* update(providersQuery(), (providers) =>
      providers.map((current) =>
        current.name === provider ? { ...current, install: { state: "running" } } : current,
      ),
    );
    yield* waitForEndOfInstall(provider);
    const providers = yield* request(aiProvidersApi, "GET").pipe(allowTime(START_TIME));
    const installed = providers.find(({ name }) => name === provider);
    const signIn =
      installed?.status.state === "signed-out"
        ? yield* startSignIn({ provider, method: null })
        : null;
    // Only now, so that the button to sign in does not show for a moment.
    yield* show(
      providersQuery(),
      providers.map((current) => (current.name === provider ? { ...current, signIn } : current)),
    );
    yield* invalidate(aiSettingsQuery());
    return signIn;
  }).pipe(Effect.tapError(() => checkProviders));

export const cancelInstall = (provider: string) =>
  request(installApi, "DELETE", { params: { provider } }).pipe(Effect.andThen(checkProviders));

const waitForEndOfSignIn = (provider: string) =>
  request(signInApi, "GET", { params: { provider } }).pipe(allowTime("11 minutes"));

export const waitForSignIn = (provider: string) =>
  waitForEndOfSignIn(provider).pipe(
    Effect.tapError(() => checkProviders),
    Effect.andThen(checkProviders),
  );

export const keepWaitingForSignIn = (provider: string) =>
  waitForEndOfSignIn(provider).pipe(
    keepAsking,
    Effect.tapError(() => checkProviders),
    Effect.andThen(checkProviders),
  );

export const cancelSignIn = (provider: string) =>
  request(signInApi, "DELETE", { params: { provider } }).pipe(Effect.andThen(checkProviders));

export const submitSignInCode = ({ provider, code }: { provider: string; code: string }) =>
  request(signInCodeApi, "POST", { params: { provider }, body: { code } });

export const signOutOfProvider = (provider: string) =>
  request(signOutApi, "POST", { params: { provider } }).pipe(
    allowTime(START_TIME),
    Effect.andThen(checkProviders),
  );

/** For what goes on with the new state of the AI. */
export const loadProvidersAgain = Effect.gen(function* () {
  yield* invalidate(aiSettingsQuery());
  return yield* reload(providersQuery());
});

/**
 * Checks that the AI really answers. Then it is the one for new threads, also when Clanki would have
 * taken another. Gives why it did not answer, or null.
 */
export const connectAi = Effect.fnUntraced(function* (provider: string) {
  const { problem } = yield* request(checkAnswerApi, "POST", { params: { provider } }).pipe(
    allowTime(START_TIME),
  );
  if (problem === null) {
    const { chat } = yield* preload(aiSettingsQuery());
    if (chat?.provider !== provider) {
      yield* chooseModelForNewChats({ provider, model: null });
    }
  }
  return problem;
});
