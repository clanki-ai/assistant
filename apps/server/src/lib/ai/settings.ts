import { topics } from "@clanki/contracts/topics";
import { announce } from "@clanki/db/changes";
import type { ProviderName } from "@clanki/providers";
import * as Effect from "effect/Effect";

import { loadSettings, updateSettings } from "#/config/settings.ts";

export const loadAiSettings = Effect.map(loadSettings, ({ ai }) => ai);

export const chooseModelForNewChats = (chat: { provider: ProviderName; model: string | null }) =>
  updateSettings(({ ai, ...settings }) => ({ ...settings, ai: { ...ai, chat } })).pipe(
    Effect.tap(() => Effect.sync(() => announce([topics.aiSettings]))),
  );
