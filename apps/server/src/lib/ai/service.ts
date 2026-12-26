import { type AiProvider, isProviderName, type ProviderName } from "@clanki/providers";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { AiNotConfigured, ProviderNotFound } from "./errors.ts";
import { getModelOption, getProvider } from "./index.ts";
import { type AiPurpose, loadAiSettings } from "./settings.ts";

/** The AI vendors and the user's choices among them, for code in Effect. */
export class AiProviders extends Context.Service<
  AiProviders,
  {
    /** The one that the user chose. */
    readonly chosen: Effect.Effect<ProviderName, AiNotConfigured>;
    /** By a name from the database, which this version may not know. */
    readonly get: (name: string) => Effect.Effect<AiProvider, ProviderNotFound>;
    /** The model that the user chose, in the form that `openSession()` and `generate()` take. */
    readonly modelOption: (name: string, purpose: AiPurpose) => Effect.Effect<{ model?: string }>;
  }
>()("@clanki/server/ai/AiProviders") {
  static readonly layer = Layer.succeed(this, {
    chosen: Effect.promise(() => loadAiSettings()).pipe(
      Effect.flatMap(({ provider }) =>
        provider ? Effect.succeed(provider) : Effect.fail(new AiNotConfigured()),
      ),
    ),
    get: (name) =>
      isProviderName(name)
        ? Effect.sync(() => getProvider(name))
        : Effect.fail(new ProviderNotFound(name)),
    modelOption: (name, purpose) =>
      Effect.promise(async () => (isProviderName(name) ? getModelOption(name, purpose) : {})),
  });
}
