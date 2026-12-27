import type { UsageLimit } from "@clanki/contracts/providers/limits";
import * as Effect from "effect/Effect";
import { z } from "zod";

import { ProviderUnavailable, SignInRequired } from "../errors.ts";

const LIMIT = "10 seconds";

const tokenSchema = z.object({ accessToken: z.string().min(1) });

/** The vendor sends 64-bit numbers as text. */
const timeSchema = z.coerce
  .number()
  .positive()
  .transform((time) => new Date(time));
const usageSchema = z.object({
  billingCycleStart: timeSchema.optional(),
  billingCycleEnd: timeSchema.optional(),
  planUsage: z
    .object({
      autoPercentUsed: z.number().optional(),
      apiPercentUsed: z.number().optional(),
    })
    .optional(),
});

const post = Effect.fnUntraced(function* (
  url: string,
  token: string,
  headers: Record<string, string> = {},
) {
  const response = yield* Effect.tryPromise({
    try: (signal) =>
      fetch(url, {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
          ...headers,
        },
        body: "{}",
        signal,
      }),
    catch: (cause) => new ProviderUnavailable("Grok could not be reached.", { cause }),
  });
  if (response.status === 401) {
    return yield* Effect.fail(new SignInRequired("Grok refused the sign-in."));
  }
  if (!response.ok) {
    return yield* Effect.fail(
      new ProviderUnavailable("Grok did not give the limits.", {
        cause: new Error(`Grok answered ${response.status}`),
      }),
    );
  }
  return yield* Effect.promise((): Promise<unknown> => response.json());
});

/**
 * The SDK has nothing for this, so it asks what the vendor's own dashboard asks. That takes a token,
 * which the SDK trades the key for in the same way.
 */
export const readGrokLimits = Effect.fn("readGrokLimits")(
  function* ({ apiKey, backendUrl }: { apiKey: string; backendUrl: string }) {
    const backend = backendUrl.replace(/\/$/, "");
    const { accessToken } = tokenSchema.parse(
      yield* post(`${backend}/auth/exchange_user_api_key`, apiKey),
    );
    const usage = usageSchema.parse(
      yield* post(`${backend}/aiserver.v1.DashboardService/GetCurrentPeriodUsage`, accessToken, {
        "connect-protocol-version": "1",
        "x-cursor-client-type": "cli",
      }),
    );
    const { billingCycleStart: startedAt, billingCycleEnd: resetsAt, planUsage } = usage;
    const toLimit = (id: string, name: string, used: number | undefined): UsageLimit[] =>
      used === undefined
        ? []
        : [
            {
              id,
              name,
              usedPercent: Math.min(100, Math.max(0, used)),
              ...(startedAt && { startedAt }),
              ...(resetsAt && { resetsAt }),
            },
          ];
    return [
      ...toLimit("cursor-models", "Cursor Models", planUsage?.autoPercentUsed),
      ...toLimit("other-models", "Other Models", planUsage?.apiPercentUsed),
    ];
  },
  Effect.timeoutOrElse({
    duration: LIMIT,
    orElse: () => Effect.fail(new ProviderUnavailable("Grok did not give the limits in time.")),
  }),
);
