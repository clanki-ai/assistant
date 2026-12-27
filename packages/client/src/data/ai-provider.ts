import * as Effect from "effect/Effect";

import {
  aiProvidersApi,
  modelsApi,
  signInApi,
  signInCodeApi,
  signOutApi,
} from "@clanki/contracts/api/endpoints";
import type { ModelChoice, ProviderInfo } from "@clanki/contracts/api/schemas";

import { defineQuery, invalidate, optimistic, reload, update } from "../cache.ts";
import { allowTime, request } from "../request.ts";

/** The programs of the providers can be slow to start. */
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

/** The model of the user, or else the default one. Without `available`, only what the user chose. */
export const getChosenModel = (
  { models }: ProviderInfo,
  purpose: ModelChoice["purpose"],
  available: typeof modelsApi.endpoints.GET.data.Type | undefined,
) => models[purpose] ?? available?.find(({ isDefault }) => isDefault)?.id;

export const checkProviders = invalidate(providersQuery());
export const reloadProviders = reload(providersQuery());
export const reloadModels = (provider: string) => reload(modelsQuery(provider));

export const chooseProvider = (provider: string) =>
  request(aiProvidersApi, "PATCH", { body: { provider } }).pipe(Effect.andThen(checkProviders));

export const chooseModel = ({ provider, ...choice }: ModelChoice & { provider: string }) =>
  optimistic(
    providersQuery(),
    (providers) =>
      providers.map((current) =>
        current.name === provider
          ? { ...current, models: { ...current.models, [choice.purpose]: choice.model } }
          : current,
      ),
    request(modelsApi, "PATCH", { params: { provider }, body: choice }),
  );

export const startSignIn = (provider: string) =>
  request(signInApi, "POST", { params: { provider } }).pipe(
    // For a screen that opens again meanwhile.
    Effect.tap((signIn) =>
      update(providersQuery(), (providers) =>
        providers.map((current) => (current.name === provider ? { ...current, signIn } : current)),
      ),
    ),
  );

/** Answers when the sign-in is over, which can take minutes. */
export const waitForSignIn = (provider: string) =>
  request(signInApi, "GET", { params: { provider } }).pipe(
    Effect.tapError(() => checkProviders),
    Effect.andThen(checkProviders),
  );

export const cancelSignIn = (provider: string) =>
  request(signInApi, "DELETE", { params: { provider } }).pipe(Effect.andThen(checkProviders));

export const submitSignInCode = ({ provider, code }: { provider: string; code: string }) =>
  request(signInCodeApi, "POST", { params: { provider }, body: { code } });

export const signOutOfProvider = (provider: string) =>
  request(signOutApi, "POST", { params: { provider } }).pipe(Effect.andThen(checkProviders));
