import { queryOptions } from "@tanstack/react-query";
import type { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";
import {
  aiProvidersApi,
  modelsApi,
  signInApi,
  signInCodeApi,
  signOutApi,
} from "@clanki/contracts/api/endpoints";
import type { chooseModelSchema } from "@clanki/contracts/api/schemas";

export const aiProvidersQueryOptions = queryOptions({
  queryKey: ["ai-providers"],
  queryFn: () => apiRequest(aiProvidersApi, "GET"),
});

export const aiModelsQueryOptions = (provider: string) =>
  queryOptions({
    queryKey: ["ai-models", provider],
    queryFn: () => apiRequest(modelsApi, "GET", { params: { provider } }),
    staleTime: 10 * 60_000,
    retry: false,
  });

export const chooseProvider = (provider: string) =>
  apiRequest(aiProvidersApi, "PATCH", { body: { provider } });

export const chooseModel = (provider: string, choice: z.infer<typeof chooseModelSchema>) =>
  apiRequest(modelsApi, "PATCH", { params: { provider }, body: choice });

export const startSignIn = (provider: string) =>
  apiRequest(signInApi, "POST", { params: { provider } });

/** Answers when the sign-in is over, which can take minutes. */
export const waitForSignIn = (provider: string, signal: AbortSignal) =>
  apiRequest(signInApi, "GET", { params: { provider }, signal });

export const cancelSignIn = (provider: string) =>
  apiRequest(signInApi, "DELETE", { params: { provider } });

export const submitSignInCode = (provider: string, code: string) =>
  apiRequest(signInCodeApi, "POST", { params: { provider }, body: { code } });

export const signOut = (provider: string) =>
  apiRequest(signOutApi, "POST", { params: { provider } });
