import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";
import {
  type chooseModelSchema,
  modelsSchema,
  providerInfoSchema,
  signInStepSchema,
} from "@clanki/contracts/api/schemas";

const PATH = "/api/ai-provider";
const nothing = z.unknown();
const post = (body?: unknown) => ({ method: "POST", body: JSON.stringify(body ?? {}) });

export const aiProvidersQueryOptions = queryOptions({
  queryKey: ["ai-providers"],
  queryFn: () => apiRequest(PATH, z.array(providerInfoSchema)),
});

export const aiModelsQueryOptions = (provider: string) =>
  queryOptions({
    queryKey: ["ai-models", provider],
    queryFn: () => apiRequest(`${PATH}/${provider}/models`, modelsSchema),
    staleTime: 10 * 60_000,
    retry: false,
  });

export const chooseProvider = (provider: string) =>
  apiRequest(PATH, nothing, { method: "PATCH", body: JSON.stringify({ provider }) });

export const chooseModel = (provider: string, choice: z.infer<typeof chooseModelSchema>) =>
  apiRequest(`${PATH}/${provider}/models`, nothing, {
    method: "PATCH",
    body: JSON.stringify(choice),
  });

export const startSignIn = (provider: string) =>
  apiRequest(`${PATH}/${provider}/sign-in`, signInStepSchema, post());

/** Answers when the sign-in is over, which can take minutes. */
export const waitForSignIn = (provider: string, signal: AbortSignal) =>
  apiRequest(`${PATH}/${provider}/sign-in`, nothing, { signal });

export const cancelSignIn = (provider: string) =>
  apiRequest(`${PATH}/${provider}/sign-in`, nothing, { method: "DELETE" });

export const submitSignInCode = (provider: string, code: string) =>
  apiRequest(`${PATH}/${provider}/sign-in-code`, nothing, post({ code }));

export const signOut = (provider: string) =>
  apiRequest(`${PATH}/${provider}/sign-out`, nothing, post());
