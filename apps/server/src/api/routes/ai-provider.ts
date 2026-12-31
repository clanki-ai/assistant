import { PROVIDER_NAMES } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { defineRoute } from "#/api/route.ts";
import { aiProvidersApi } from "@clanki/contracts/api/endpoints";

import { untilStopped } from "#/lib/ai/requests.ts";
import { getInstallInfo } from "#/lib/ai/install.ts";
import { getProvider } from "#/lib/ai/service.ts";
import { getSignInStep } from "#/lib/ai/sign-in.ts";
import type { ProviderInfo } from "@clanki/contracts/api/schemas";

/** Those come last, because the others take one step less. */
const needsInstall = ({ status }: ProviderInfo) =>
  status.state === "unavailable" && status.setup === "install";

export const aiProvidersRoute = defineRoute(aiProvidersApi, {
  GET: () =>
    Effect.gen(function* () {
      const describe = Effect.fnUntraced(function* (name: (typeof PROVIDER_NAMES)[number]) {
        const provider = yield* getProvider(name);
        const info: ProviderInfo = {
          name,
          displayName: provider.displayName,
          status: yield* untilStopped(provider.status),
          sharesSignIn: provider.sharesSignIn,
          fileTypes: provider.fileTypes,
          signInMethods: provider.signInMethods,
          signIn: yield* getSignInStep(name),
          install: yield* getInstallInfo(name),
        };
        return info;
      });
      const providers = yield* Effect.forEach(PROVIDER_NAMES, describe, {
        concurrency: "unbounded",
      });
      return providers.toSorted((a, b) => Number(needsInstall(a)) - Number(needsInstall(b)));
    }),
});
