import type { ProviderName } from "@clanki/providers";
import * as Effect from "effect/Effect";

import type { AiPurpose } from "@clanki/contracts/api/schemas";
import { loadSettings, updateSettings } from "#/config/settings.ts";

export const loadAiSettings = Effect.map(loadSettings, ({ ai }) => ai);

export const chooseModel = (
  purpose: AiPurpose,
  choice: { provider: ProviderName; model: string | null },
) => updateSettings(({ ai, ...settings }) => ({ ...settings, ai: { ...ai, [purpose]: choice } }));
