import {
  type AiProvider,
  createProvider,
  isProviderName,
  type ProviderName,
} from "@clanki/providers";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { getConfig } from "#/config/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import type { Db } from "@clanki/db/service";

import { AiNotConfigured, ProviderNotFound } from "./errors.ts";
import { type AiPurpose, loadAiSettings } from "./settings.ts";

/** Of a name from a request or the database, which this version may not know. */
export const requireProviderName = (name: string) =>
  isProviderName(name) ? Effect.succeed(name) : Effect.fail(new ProviderNotFound(name));

/** The AI vendors and the user's choices among them. */
export class AiProviders extends Context.Service<
  AiProviders,
  {
    /** The one that the user chose. */
    readonly chosen: Effect.Effect<ProviderName, AiNotConfigured>;
    readonly get: (name: string) => Effect.Effect<AiProvider, ProviderNotFound>;
    /** The model that the user chose, in the form that `openSession()` and `generate()` take. */
    readonly modelOption: (name: string, purpose: AiPurpose) => Effect.Effect<{ model?: string }>;
  }
>()("@clanki/server/ai/AiProviders") {
  static readonly layer = Layer.effect(
    this,
    Effect.map(Effect.context<Db>(), (db) => {
      const settings = Effect.provideContext(loadAiSettings, db);
      return {
        chosen: Effect.flatMap(settings, ({ provider }) =>
          provider ? Effect.succeed(provider) : Effect.fail(new AiNotConfigured()),
        ),
        get: Effect.fnUntraced(function* (name: string) {
          const provider = yield* requireProviderName(name);
          const { dataDir, clankiHome } = getConfig();
          return createProvider(provider, {
            dataDirectory: dataDir,
            clankiHome,
            onError: (error) => captureUnexpectedError(error, { source: "ai_provider", provider }),
          });
        }),
        modelOption: (name: string, purpose: AiPurpose) =>
          Effect.map(settings, ({ models }) => {
            const model = models[name]?.[purpose];
            return model ? { model } : {};
          }),
      };
    }),
  );
}
