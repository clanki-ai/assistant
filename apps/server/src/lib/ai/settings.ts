import type { ProviderName } from "@clanki/providers";
import * as Effect from "effect/Effect";

import type { ModelChoice } from "@clanki/contracts/api/schemas";
import { loadSettings, updateSettings } from "#/config/settings.ts";

export type AiPurpose = ModelChoice["purpose"];

/** The provider then uses its own default. */
export const NO_MODELS = { chat: null, automation: null };

export const loadAiSettings = Effect.map(loadSettings, ({ ai }) => ai);

export const chooseAiProvider = (provider: ProviderName) =>
  updateSettings((settings) => ({
    ...settings,
    ai: { ...settings.ai, defaultProvider: provider },
  }));

export const chooseAiModel = (provider: ProviderName, { purpose, model }: ModelChoice) =>
  updateSettings(({ ai, ...settings }) => {
    const current = ai.providers[provider];
    const models = { ...(current?.models ?? NO_MODELS), [purpose]: model };
    const providers = { ...ai.providers, [provider]: { ...current, models } };
    return { ...settings, ai: { ...ai, providers } };
  });
